package com.example.engine

import android.content.Context
import android.net.Uri
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import com.example.model.AssetSlot
import com.example.model.ImportedAssetInfo
import java.io.ByteArrayInputStream
import java.net.URLDecoder
import java.util.concurrent.ConcurrentHashMap

/**
 * Serves local Three.js engine modules from `assets/game/`, bundled GLB/HDRI files from `assets/assets/`,
 * and user-selected 100MB+ GLB/HDR files directly from Android ContentResolver via zero-copy streams
 * with accurate Content-Length headers for GLTFLoader progress reporting.
 */
class LocalAssetInterceptor(
  private val context: Context,
) : WebViewClient() {

  companion object {
    const val VIRTUAL_HOST = "appassets.androidplatform.net"
    const val ENTRY_URL = "https://$VIRTUAL_HOST/game/index.html"
  }

  private val userAssets = ConcurrentHashMap<String, ImportedAssetInfo>()

  fun setUserAsset(slot: AssetSlot, info: ImportedAssetInfo?) {
    if (info == null) {
      userAssets.remove(slot.endpointKey)
    } else {
      userAssets[slot.endpointKey] = info
    }
  }

  override fun shouldInterceptRequest(
    view: WebView?,
    request: WebResourceRequest?,
  ): WebResourceResponse? {
    val uri = request?.url ?: return null
    if (uri.host != VIRTUAL_HOST) return null

    val rawPath = uri.path ?: return notFoundResponse()
    val decodedPath = URLDecoder.decode(rawPath, "UTF-8").removePrefix("/")
    val isHead = request.method.equals("HEAD", ignoreCase = true)

    return when {
      decodedPath.startsWith("user-assets/") -> {
        val key = decodedPath.removePrefix("user-assets/").substringBefore("/")
        serveUserImportedStream(key, isHead)
      }
      decodedPath.startsWith("game/") -> {
        serveBundledAsset(decodedPath, isHead)
      }
      decodedPath.startsWith("assets/") -> {
        // Maps /assets/car.glb -> app/src/main/assets/assets/car.glb (or root assets/car.glb)
        serveBundledAsset(decodedPath, isHead)
          ?: serveBundledAsset(decodedPath.removePrefix("assets/"), isHead)
          ?: notFoundResponse()
      }
      else -> notFoundResponse()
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

    // Probe file size when stored uncompressed in APK assets (standard for .glb)
    try {
      context.assets.openFd(assetPath).use { fd ->
        if (fd.length > 0L) {
          headers["Content-Length"] = fd.length.toString()
        }
      }
    } catch (_: Exception) {
      // Compressed text/js asset; stream length not required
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
