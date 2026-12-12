package com.example.engine

import android.content.Context
import android.util.Log
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import com.example.model.AssetSlot
import com.example.model.ImportedAssetInfo
import java.io.BufferedOutputStream
import java.io.ByteArrayInputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.FilterInputStream
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLDecoder
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap

/**
 * Serves local Three.js engine modules from `assets/game/`, bundled GLB/HDRI files from `assets/assets/`,
 * user-selected local files via Android ContentResolver, AND streams the remote GitHub Release GLB models
 * natively with redirect resolution, Range-probe fallback, CORS headers, Content-Length progress reporting,
 * buffered disk caching, and WebView render-process crash recovery.
 */
class LocalAssetInterceptor(
  private val context: Context,
  private val onRenderProcessCrashed: ((Boolean) -> Unit)? = null,
) : WebViewClient() {

  companion object {
    private const val TAG = "HorizonAssetStream"
    const val VIRTUAL_HOST = "appassets.androidplatform.net"
    const val ENTRY_URL = "https://$VIRTUAL_HOST/game/index.html"

    private const val ALLOWED_REMOTE_PREFIX =
      "https://github.com/subhojitm1094-ops/FORZA-HORIZON-/releases/download/"
    private const val CONNECT_TIMEOUT_MS = 15_000
    private const val READ_TIMEOUT_MS = 60_000
    private const val CACHE_BUFFER_BYTES = 65_536
  }

  private val userAssets = ConcurrentHashMap<String, ImportedAssetInfo>()
  private val cacheDir: File by lazy {
    File(context.cacheDir, "horizon_glb_cache").apply { mkdirs() }
  }

  fun setUserAsset(slot: AssetSlot, info: ImportedAssetInfo?) {
    if (info == null) {
      userAssets.remove(slot.endpointKey)
    } else {
      userAssets[slot.endpointKey] = info
    }
  }

  override fun onRenderProcessGone(view: WebView?, detail: RenderProcessGoneDetail?): Boolean {
    val didCrash = detail?.didCrash() ?: true
    Log.e(TAG, "WebView renderer process gone (didCrash=$didCrash). Triggering safe recovery.")
    onRenderProcessCrashed?.invoke(didCrash)
    return true // Handled cleanly — prevents full Android app process termination
  }

  override fun onReceivedError(
    view: WebView?,
    request: WebResourceRequest?,
    error: WebResourceError?,
  ) {
    if (request?.isForMainFrame == true) {
      Log.e(TAG, "Main frame WebView error: ${error?.description}")
    }
  }

  override fun shouldInterceptRequest(
    view: WebView?,
    request: WebResourceRequest?,
  ): WebResourceResponse? {
    val uri = request?.url ?: return null
    val urlStr = uri.toString()
    val method = request.method ?: "GET"

    if (urlStr.startsWith(ALLOWED_REMOTE_PREFIX)) {
      return serveRemoteReleaseStream(urlStr, method)
    }

    if (uri.host != VIRTUAL_HOST) return null

    val rawPath = uri.path ?: return notFoundResponse()
    val decodedPath = URLDecoder.decode(rawPath, "UTF-8").removePrefix("/")
    val isHead = method.equals("HEAD", ignoreCase = true)

    return when {
      decodedPath.startsWith("user-assets/") -> {
        val key = decodedPath.removePrefix("user-assets/").substringBefore("/")
        serveUserImportedStream(key, isHead)
      }
      decodedPath.startsWith("game/") -> {
        serveBundledAsset(decodedPath, isHead)
      }
      decodedPath.startsWith("assets/") -> {
        serveBundledAsset(decodedPath, isHead)
          ?: serveBundledAsset(decodedPath.removePrefix("assets/"), isHead)
          ?: notFoundResponse()
      }
      else -> notFoundResponse()
    }
  }

  private fun serveRemoteReleaseStream(urlStr: String, method: String): WebResourceResponse {
    val corsHeaders = mutableMapOf(
      "Access-Control-Allow-Origin" to "*",
      "Access-Control-Allow-Methods" to "GET, HEAD, OPTIONS",
      "Access-Control-Allow-Headers" to "*",
      "Access-Control-Expose-Headers" to "Content-Length, Content-Type, X-Horizon-Source",
    )

    if (method.equals("OPTIONS", ignoreCase = true)) {
      return WebResourceResponse(
        "text/plain",
        "UTF-8",
        204,
        "No Content",
        corsHeaders,
        ByteArrayInputStream(ByteArray(0)),
      )
    }

    val isHead = method.equals("HEAD", ignoreCase = true)
    val mime = guessMimeType(urlStr)
    val cachedFile = File(cacheDir, "${sha256(urlStr)}.glb")

    // Fast path: serve from local disk cache if complete file already downloaded
    if (cachedFile.exists() && cachedFile.length() > 1024L) {
      corsHeaders["Content-Length"] = cachedFile.length().toString()
      corsHeaders["X-Horizon-Source"] = "disk-cache"
      return if (isHead) {
        WebResourceResponse(mime, null, 200, "OK", corsHeaders, ByteArrayInputStream(ByteArray(0)))
      } else {
        WebResourceResponse(mime, null, 200, "OK", corsHeaders, FileInputStream(cachedFile))
      }
    }

    // For HEAD probes, GitHub Release SAS URLs occasionally reject HEAD (403/405);
    // fall back to a 1-byte Range GET probe to verify reachability and read exact total size.
    if (isHead) {
      return probeRemoteSize(urlStr, mime, corsHeaders)
    }

    return try {
      val conn = openFollowedConnection(urlStr, "GET")
      val code = conn.responseCode
      if (code !in 200..299) {
        conn.disconnect()
        return offlineResponse(code, corsHeaders)
      }

      val contentLength = conn.contentLengthLong
      if (contentLength > 0L) {
        corsHeaders["Content-Length"] = contentLength.toString()
      }
      corsHeaders["X-Horizon-Source"] = "github-release"

      val stream = CachingDisconnectStream(
        upstream = conn.inputStream,
        connection = conn,
        tempFile = File(cacheDir, "${sha256(urlStr)}.tmp"),
        finalFile = cachedFile,
        expectedLength = contentLength,
      )
      WebResourceResponse(mime, null, 200, "OK", corsHeaders, stream)
    } catch (e: Exception) {
      Log.w(TAG, "Remote stream failed for $urlStr: ${e.message}")
      offlineResponse(503, corsHeaders)
    }
  }

  private fun probeRemoteSize(
    urlStr: String,
    mime: String,
    corsHeaders: MutableMap<String, String>,
  ): WebResourceResponse {
    // Attempt 1: standard HEAD
    try {
      val headConn = openFollowedConnection(urlStr, "HEAD")
      val code = headConn.responseCode
      val len = headConn.contentLengthLong
      headConn.disconnect()
      if (code in 200..299) {
        if (len > 0L) corsHeaders["Content-Length"] = len.toString()
        corsHeaders["X-Horizon-Source"] = "github-release"
        return WebResourceResponse(mime, null, 200, "OK", corsHeaders, ByteArrayInputStream(ByteArray(0)))
      }
    } catch (_: Exception) {
      // Fall through to 1-byte Range GET probe
    }

    // Attempt 2: GET with Range: bytes=0-0 (universally supported by GitHub Release CDN / Azure Blob SAS)
    return try {
      val rangeConn = openFollowedConnection(urlStr, "GET", extraHeaders = mapOf("Range" to "bytes=0-0"))
      val code = rangeConn.responseCode
      val contentRange = rangeConn.getHeaderField("Content-Range")
      val fallbackLen = rangeConn.contentLengthLong
      rangeConn.disconnect()

      if (code in 200..299) {
        val totalBytes = parseTotalBytesFromContentRange(contentRange) ?: fallbackLen
        if (totalBytes > 0L) corsHeaders["Content-Length"] = totalBytes.toString()
        corsHeaders["X-Horizon-Source"] = "github-release"
        WebResourceResponse(mime, null, 200, "OK", corsHeaders, ByteArrayInputStream(ByteArray(0)))
      } else {
        offlineResponse(code, corsHeaders)
      }
    } catch (e: Exception) {
      Log.w(TAG, "Remote probe offline for $urlStr: ${e.message}")
      offlineResponse(503, corsHeaders)
    }
  }

  private fun parseTotalBytesFromContentRange(header: String?): Long? {
    if (header.isNullOrBlank()) return null
    val slashIdx = header.lastIndexOf('/')
    if (slashIdx < 0 || slashIdx + 1 >= header.length) return null
    return header.substring(slashIdx + 1).trim().toLongOrNull()
  }

  private fun offlineResponse(code: Int, headers: Map<String, String>): WebResourceResponse {
    val safeCode = if (code in 400..599) code else 503
    return WebResourceResponse(
      "text/plain",
      "UTF-8",
      safeCode,
      "Remote Unavailable",
      headers,
      ByteArrayInputStream(ByteArray(0)),
    )
  }

  private fun openFollowedConnection(
    initialUrl: String,
    method: String,
    extraHeaders: Map<String, String> = emptyMap(),
  ): HttpURLConnection {
    var currentUrl = initialUrl
    var redirects = 0
    while (redirects < 8) {
      val conn = (URL(currentUrl).openConnection() as HttpURLConnection).apply {
        requestMethod = method
        instanceFollowRedirects = false
        connectTimeout = CONNECT_TIMEOUT_MS
        readTimeout = READ_TIMEOUT_MS
        setRequestProperty("User-Agent", "HorizonForestAndroid/1.0")
        setRequestProperty("Accept", "*/*")
        for ((k, v) in extraHeaders) {
          setRequestProperty(k, v)
        }
      }
      val status = conn.responseCode
      if (status in listOf(301, 302, 303, 307, 308)) {
        val location = conn.getHeaderField("Location")
        conn.disconnect()
        if (location.isNullOrBlank()) throw IllegalStateException("Redirect without Location header")
        currentUrl = URL(URL(currentUrl), location).toString()
        redirects++
      } else {
        return conn
      }
    }
    throw IllegalStateException("Too many redirects while streaming GLB asset")
  }

  /**
   * Streams remote bytes straight to WebView while writing to a 64KB-buffered temp cache file;
   * atomically promotes the cache file once EOF is reached cleanly.
   */
  private class CachingDisconnectStream(
    upstream: InputStream,
    private val connection: HttpURLConnection,
    private val tempFile: File,
    private val finalFile: File,
    private val expectedLength: Long,
  ) : FilterInputStream(upstream) {
    private var fileOut: BufferedOutputStream? = try {
      BufferedOutputStream(FileOutputStream(tempFile), CACHE_BUFFER_BYTES)
    } catch (_: Exception) {
      null
    }
    private var bytesReadTotal = 0L
    private var reachedEof = false

    override fun read(): Int {
      val b = super.read()
      if (b == -1) {
        reachedEof = true
      } else {
        bytesReadTotal++
        try {
          fileOut?.write(b)
        } catch (_: Exception) {
          abortCache()
        }
      }
      return b
    }

    override fun read(b: ByteArray, off: Int, len: Int): Int {
      val n = super.read(b, off, len)
      if (n == -1) {
        reachedEof = true
      } else if (n > 0) {
        bytesReadTotal += n
        try {
          fileOut?.write(b, off, n)
        } catch (_: Exception) {
          abortCache()
        }
      }
      return n
    }

    private fun abortCache() {
      try {
        fileOut?.close()
      } catch (_: Exception) {
      }
      fileOut = null
      tempFile.delete()
    }

    override fun close() {
      try {
        super.close()
      } finally {
        connection.disconnect()
        try {
          fileOut?.flush()
          fileOut?.close()
        } catch (_: Exception) {
        }
        fileOut = null

        val complete = reachedEof && (expectedLength <= 0L || bytesReadTotal >= expectedLength)
        if (complete && tempFile.exists() && bytesReadTotal > 1024L) {
          if (finalFile.exists()) finalFile.delete()
          tempFile.renameTo(finalFile)
        } else {
          tempFile.delete()
        }
      }
    }
  }

  private fun serveUserImportedStream(key: String, isHead: Boolean): WebResourceResponse {
    val assetInfo = userAssets[key] ?: return notFoundResponse()
    val mime = resolveUserMimeType(assetInfo)
    val headers = mutableMapOf(
      "Access-Control-Allow-Origin" to "*",
      "Cache-Control" to "no-store",
    )
    if (assetInfo.sizeBytes > 0L) {
      headers["Content-Length"] = assetInfo.sizeBytes.toString()
    }

    if (isHead) {
      return WebResourceResponse(
        mime,
        null,
        200,
        "OK",
        headers,
        ByteArrayInputStream(ByteArray(0)),
      )
    }

    return try {
      val stream = context.contentResolver.openInputStream(assetInfo.uri)
        ?: return notFoundResponse()
      WebResourceResponse(mime, null, 200, "OK", headers, stream)
    } catch (_: Exception) {
      notFoundResponse()
    }
  }

  private fun serveBundledAsset(assetPath: String, isHead: Boolean): WebResourceResponse? {
    val mime = guessMimeType(assetPath)
    val headers = mutableMapOf(
      "Access-Control-Allow-Origin" to "*",
      "Cache-Control" to "no-cache",
    )

    try {
      context.assets.openFd(assetPath).use { fd ->
        if (fd.length > 0L) {
          headers["Content-Length"] = fd.length.toString()
        }
      }
    } catch (_: Exception) {
    }

    return try {
      val stream = context.assets.open(assetPath)
      if (isHead) {
        stream.close()
        WebResourceResponse(mime, "UTF-8", 200, "OK", headers, ByteArrayInputStream(ByteArray(0)))
      } else {
        val encoding = if (mime.startsWith("text/") || mime == "application/javascript") "UTF-8" else null
        WebResourceResponse(mime, encoding, 200, "OK", headers, stream)
      }
    } catch (_: Exception) {
      null
    }
  }

  private fun notFoundResponse(): WebResourceResponse {
    return WebResourceResponse(
      "text/plain",
      "UTF-8",
      404,
      "Not Found",
      mapOf("Access-Control-Allow-Origin" to "*"),
      ByteArrayInputStream(ByteArray(0)),
    )
  }

  private fun sha256(input: String): String {
    val digest = MessageDigest.getInstance("SHA-256").digest(input.toByteArray())
    return digest.joinToString("") { "%02x".format(it) }.take(24)
  }

  private fun resolveUserMimeType(info: ImportedAssetInfo): String {
    val lower = info.displayName.lowercase()
    return when {
      lower.endsWith(".glb") -> "model/gltf-binary"
      lower.endsWith(".gltf") -> "model/gltf+json"
      lower.endsWith(".hdr") -> "image/vnd.radiance"
      lower.endsWith(".exr") -> "image/x-exr"
      lower.endsWith(".png") -> "image/png"
      lower.endsWith(".jpg") || lower.endsWith(".jpeg") -> "image/jpeg"
      info.mimeType.isNotBlank() -> info.mimeType
      else -> "application/octet-stream"
    }
  }

  private fun guessMimeType(path: String): String {
    val lower = path.lowercase()
    return when {
      lower.endsWith(".html") -> "text/html"
      lower.endsWith(".js") || lower.endsWith(".mjs") -> "application/javascript"
      lower.endsWith(".css") -> "text/css"
      lower.endsWith(".json") -> "application/json"
      lower.endsWith(".wasm") -> "application/wasm"
      lower.endsWith(".glb") -> "model/gltf-binary"
      lower.endsWith(".gltf") -> "model/gltf+json"
      lower.endsWith(".hdr") -> "image/vnd.radiance"
      lower.endsWith(".exr") -> "image/x-exr"
      lower.endsWith(".png") -> "image/png"
      lower.endsWith(".jpg") || lower.endsWith(".jpeg") -> "image/jpeg"
      else -> "application/octet-stream"
    }
  }
}
