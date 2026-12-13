package com.example.engine

import android.os.Handler
import android.os.Looper
import android.webkit.JavascriptInterface
import android.webkit.WebView
import com.example.model.AssetModes
import com.example.model.AssetSlotStatus
import com.example.model.AssetStatusMap
import com.example.model.DriverSeatOffset
import com.example.model.GraphicsConfig
import com.example.model.LoadingState
import com.example.model.TelemetryState
import org.json.JSONObject

class HorizonWebBridge(
  private val onProgressUpdate: (LoadingState) -> Unit,
  private val onTelemetryUpdate: (TelemetryState) -> Unit,
  private val onError: (String) -> Unit,
) {
  private val mainHandler = Handler(Looper.getMainLooper())
  @Volatile
  private var webViewRef: WebView? = null
  @Volatile
  private var lastModes = AssetModes()
  @Volatile
  private var lastStatuses = AssetStatusMap()
  @Volatile
  private var lastWarnings: List<String> = emptyList()

  fun attachWebView(webView: WebView?) {
    webViewRef = webView
  }

  private fun parseSlotStatus(parent: JSONObject, key: String, fallbackMode: String): AssetSlotStatus {
    val slotObj = parent.optJSONObject(key) ?: return AssetSlotStatus(mode = fallbackMode)
    val errRaw = if (slotObj.isNull("error")) null else slotObj.optString("error", "").takeIf { it.isNotBlank() }
    return AssetSlotStatus(
      mode = slotObj.optString("mode", fallbackMode),
      message = slotObj.optString("message", ""),
      error = errRaw,
    )
  }

  @JavascriptInterface
  fun onLoadProgress(jsonPayload: String) {
    try {
      val obj = JSONObject(jsonPayload)
      val percent = obj.optInt("percent", 0).coerceIn(0, 100)
      val stage = obj.optString("stage", "LOADING")
      val detail = obj.optString("detail", "")

      val modesObj = obj.optJSONObject("assetModes")
      val modes = if (modesObj != null) {
        AssetModes(
          map = modesObj.optString("map", "procedural"),
          car = modesObj.optString("car", "procedural"),
          driver = modesObj.optString("driver", "procedural"),
          sky = modesObj.optString("sky", "procedural"),
        ).also { lastModes = it }
      } else {
        lastModes
      }

      val statusesObj = obj.optJSONObject("assetStatuses")
      val statuses = if (statusesObj != null) {
        AssetStatusMap(
          map = parseSlotStatus(statusesObj, "map", modes.map),
          car = parseSlotStatus(statusesObj, "car", modes.car),
          driver = parseSlotStatus(statusesObj, "driver", modes.driver),
          sky = parseSlotStatus(statusesObj, "sky", modes.sky),
        ).also { lastStatuses = it }
      } else {
        lastStatuses
      }

      val warningsArr = obj.optJSONArray("warnings")
      val warnings = if (warningsArr != null) {
        buildList {
          for (i in 0 until warningsArr.length()) {
            val item = warningsArr.optString(i, "")
            if (item.isNotBlank()) add(item)
          }
        }.also { lastWarnings = it }
      } else if (stage == "DECODERS" || stage == "CONNECTING") {
        emptyList<String>().also { lastWarnings = it }
      } else {
        lastWarnings
      }

      val isFinished = stage == "READY" && percent >= 100
      mainHandler.post {
        onProgressUpdate(
          LoadingState(
            isLoading = !isFinished,
            percent = percent,
            stage = stage,
            detail = detail,
            errorMessage = null,
            assetModes = modes,
            assetStatuses = statuses,
            assetWarnings = warnings,
          )
        )
      }
    } catch (_: Exception) {
    }
  }

  @JavascriptInterface
  fun onTelemetry(jsonPayload: String) {
    try {
      val obj = JSONObject(jsonPayload)
      val telemetry = TelemetryState(
        speedKmh = obj.optInt("speedKmh", 0),
        rpm = obj.optInt("rpm", 950),
        gear = obj.optInt("gear", 1),
        nitro = obj.optDouble("nitro", 1.0).toFloat().coerceIn(0f, 1f),
        surface = obj.optString("surface", "ASPHALT"),
        fps = obj.optInt("fps", 60),
        cameraMode = obj.optString("cameraMode", "CHASE"),
        headlightsOn = obj.optBoolean("headlightsOn", true),
        isNitroActive = obj.optBoolean("isNitroActive", false),
        isDrifting = obj.optBoolean("isDrifting", false),
        driftAngleDeg = obj.optInt("driftAngleDeg", 0),
        antigravityEnabled = obj.optBoolean("antigravityEnabled", false),
        qualityPreset = obj.optString("qualityPreset", "BAL"),
      )
      mainHandler.post { onTelemetryUpdate(telemetry) }
    } catch (_: Exception) {
    }
  }

  @JavascriptInterface
  fun onEngineError(message: String) {
    mainHandler.post { onError(message) }
  }

  fun sendControls(
    throttle: Float,
    brake: Float,
    steer: Float,
    handbrake: Boolean,
    nitro: Boolean,
  ) {
    evalJs(
      "window.HorizonEngine && window.HorizonEngine.setControls({throttle:$throttle,brake:$brake,steer:$steer,handbrake:$handbrake,nitro:$nitro});"
    )
  }

  fun cycleCamera() {
    evalJs("window.HorizonEngine && window.HorizonEngine.cycleCamera();")
  }

  fun toggleHeadlights() {
    evalJs("window.HorizonEngine && window.HorizonEngine.toggleHeadlights();")
  }

  fun toggleAntigravity() {
    evalJs("window.HorizonEngine && window.HorizonEngine.toggleAntigravity();")
  }

  fun resetVehicle() {
    evalJs("window.HorizonEngine && window.HorizonEngine.resetVehicle();")
  }

  fun applyGraphicsConfig(config: GraphicsConfig) {
    val json = JSONObject().apply {
      put("performancePreset", config.performancePreset.id)
      put("bloomEnabled", config.bloomEnabled)
      put("aaMode", config.aaMode.id)
      put("fogEnabled", config.fogEnabled)
      put("clearcoatEnabled", config.clearcoatEnabled)
      put("shadowsEnabled", config.shadowsEnabled)
      put("atmosphere", config.atmosphere.id)
    }.toString()
    evalJs("window.HorizonEngine && window.HorizonEngine.updateGraphicsConfig($json);")
  }

  fun setDriverSeatOffset(offset: DriverSeatOffset) {
    evalJs("window.HorizonEngine && window.HorizonEngine.setDriverSeatOffset(${offset.x},${offset.y},${offset.z});")
  }

  fun reloadSceneAssets() {
    evalJs("window.HorizonEngine && window.HorizonEngine.reloadAssets();")
  }

  fun skipRemoteLoading() {
    evalJs("window.HorizonEngine && window.HorizonEngine.skipRemoteLoading();")
  }

  private fun evalJs(script: String) {
    val wv = webViewRef ?: return
    mainHandler.post {
      wv.evaluateJavascript(script, null)
    }
  }
}
