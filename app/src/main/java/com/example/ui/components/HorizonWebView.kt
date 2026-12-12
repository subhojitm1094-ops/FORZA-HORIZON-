package com.example.ui.components

import android.annotation.SuppressLint
import android.graphics.Color
import android.util.Log
import android.view.View
import android.view.ViewGroup
import android.webkit.ConsoleMessage
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import android.webkit.WebView
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.viewinterop.AndroidView
import com.example.engine.HorizonWebBridge
import com.example.engine.LocalAssetInterceptor

@SuppressLint("SetJavaScriptEnabled")
@Composable
fun HorizonWebView(
  interceptor: LocalAssetInterceptor,
  bridge: HorizonWebBridge,
  recoveryGeneration: Int,
  safeModeProcedural: Boolean,
  modifier: Modifier = Modifier,
) {
  val context = LocalContext.current

  key(recoveryGeneration) {
    val entryUrl = remember(safeModeProcedural) {
      if (safeModeProcedural) {
        "${LocalAssetInterceptor.ENTRY_URL}?safeMode=1"
      } else {
        LocalAssetInterceptor.ENTRY_URL
      }
    }

    val webView = remember(context, recoveryGeneration) {
      WebView(context).apply {
        layoutParams = ViewGroup.LayoutParams(
          ViewGroup.LayoutParams.MATCH_PARENT,
          ViewGroup.LayoutParams.MATCH_PARENT,
        )
        setBackgroundColor(Color.parseColor("#060D14"))
        setLayerType(View.LAYER_TYPE_HARDWARE, null)
        isFocusable = true
        isFocusableInTouchMode = true

        settings.apply {
          javaScriptEnabled = true
          domStorageEnabled = true
          mediaPlaybackRequiresUserGesture = false
          allowFileAccess = false
          allowContentAccess = false
          mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
          cacheMode = WebSettings.LOAD_DEFAULT
          useWideViewPort = true
          loadWithOverviewMode = true
          setSupportZoom(false)
          builtInZoomControls = false
          displayZoomControls = false
        }

        webViewClient = interceptor
        webChromeClient = object : WebChromeClient() {
          override fun onConsoleMessage(consoleMessage: ConsoleMessage?): Boolean {
            if (consoleMessage != null) {
              val msg = "${consoleMessage.message()} (${consoleMessage.sourceId()}:${consoleMessage.lineNumber()})"
              when (consoleMessage.messageLevel()) {
                ConsoleMessage.MessageLevel.ERROR -> Log.e("HorizonWebView", msg)
                ConsoleMessage.MessageLevel.WARNING -> Log.w("HorizonWebView", msg)
                else -> Log.d("HorizonWebView", msg)
              }
            }
            return true
          }
        }

        addJavascriptInterface(bridge, "AndroidBridge")
        bridge.attachWebView(this)
        loadUrl(entryUrl)
      }
    }

    DisposableEffect(webView) {
      onDispose {
        bridge.attachWebView(null)
        webView.stopLoading()
        webView.removeJavascriptInterface("AndroidBridge")
        webView.destroy()
      }
    }

    AndroidView(
      factory = { webView },
      modifier = modifier,
    )
  }
}
