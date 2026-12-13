package com.example.viewmodel

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import androidx.lifecycle.ViewModel
import com.example.engine.HorizonWebBridge
import com.example.engine.LocalAssetInterceptor
import com.example.model.AntiAliasingMode
import com.example.model.AssetModes
import com.example.model.AssetSlot
import com.example.model.AtmospherePreset
import com.example.model.ControlDrawerTab
import com.example.model.DriverSeatOffset
import com.example.model.GraphicsConfig
import com.example.model.ImportedAssetInfo
import com.example.model.LoadingState
import com.example.model.PerformancePreset
import com.example.model.TelemetryState
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update

class HorizonViewModel : ViewModel() {

  private val _loadingState = MutableStateFlow(LoadingState())
  val loadingState: StateFlow<LoadingState> = _loadingState.asStateFlow()

  private val _telemetry = MutableStateFlow(TelemetryState())
  val telemetry: StateFlow<TelemetryState> = _telemetry.asStateFlow()

  private val _graphicsConfig = MutableStateFlow(GraphicsConfig())
  val graphicsConfig: StateFlow<GraphicsConfig> = _graphicsConfig.asStateFlow()

  private val _importedAssets = MutableStateFlow<Map<AssetSlot, ImportedAssetInfo>>(emptyMap())
  val importedAssets: StateFlow<Map<AssetSlot, ImportedAssetInfo>> = _importedAssets.asStateFlow()

  private val _driverSeatOffset = MutableStateFlow(DriverSeatOffset())
  val driverSeatOffset: StateFlow<DriverSeatOffset> = _driverSeatOffset.asStateFlow()

  private val _isFullscreen = MutableStateFlow(true)
  val isFullscreen: StateFlow<Boolean> = _isFullscreen.asStateFlow()

  private val _isControlPanelOpen = MutableStateFlow(false)
  val isControlPanelOpen: StateFlow<Boolean> = _isControlPanelOpen.asStateFlow()

  private val _activeDrawerTab = MutableStateFlow(ControlDrawerTab.RENDERING)
  val activeDrawerTab: StateFlow<ControlDrawerTab> = _activeDrawerTab.asStateFlow()

  private val _webViewRecoveryGen = MutableStateFlow(0)
  val webViewRecoveryGen: StateFlow<Int> = _webViewRecoveryGen.asStateFlow()

  private val _safeModeProcedural = MutableStateFlow(false)
  val safeModeProcedural: StateFlow<Boolean> = _safeModeProcedural.asStateFlow()

  private val _isAssetWarningDismissed = MutableStateFlow(false)
  val isAssetWarningDismissed: StateFlow<Boolean> = _isAssetWarningDismissed.asStateFlow()

  // Live touch input state
  private var throttleValue = 0f
  private var brakeValue = 0f
  private var steerLeftPressed = false
  private var steerRightPressed = false
  private var handbrakePressed = false
  private var nitroPressed = false

  val bridge = HorizonWebBridge(
    onProgressUpdate = { incoming ->
      _loadingState.value = incoming
      if (!incoming.isLoading) {
        if (incoming.assetWarnings.isNotEmpty()) {
          _isAssetWarningDismissed.value = false
        }
        pushGraphicsConfigToEngine()
      }
    },
    onTelemetryUpdate = { incoming ->
      _telemetry.value = incoming
    },
    onError = { errMsg ->
      _loadingState.update {
        it.copy(isLoading = true, errorMessage = errMsg, detail = errMsg)
      }
    },
  )

  private var assetInterceptor: LocalAssetInterceptor? = null

  fun getOrCreateInterceptor(context: Context): LocalAssetInterceptor {
    return assetInterceptor ?: LocalAssetInterceptor(
      context = context.applicationContext,
      onRenderProcessCrashed = {
        _safeModeProcedural.value = true
        _loadingState.value = LoadingState(
          isLoading = true,
          percent = 12,
          stage = "RECOVERING",
          detail = "Low-memory GPU recovery — launching optimized Horizon Forest...",
          errorMessage = null,
        )
        _webViewRecoveryGen.update { it + 1 }
      },
    ).also {
      assetInterceptor = it
    }
  }

  fun skipRemoteLoadingAndPlayNow() {
    bridge.skipRemoteLoading()
  }

  fun dismissAssetWarning() {
    _isAssetWarningDismissed.value = true
  }

  fun openAssetsDrawer() {
    _activeDrawerTab.value = ControlDrawerTab.ASSETS
    _isControlPanelOpen.value = true
  }

  fun toggleFullscreen() {
    _isFullscreen.update { !it }
  }

  fun setControlPanelOpen(open: Boolean) {
    _isControlPanelOpen.value = open
  }

  fun selectDrawerTab(tab: ControlDrawerTab) {
    _activeDrawerTab.value = tab
  }

  // --- Driving Controls ---

  fun setSteerLeft(pressed: Boolean) {
    steerLeftPressed = pressed
    dispatchControls()
  }

  fun setSteerRight(pressed: Boolean) {
    steerRightPressed = pressed
    dispatchControls()
  }

  fun setThrottle(pressed: Boolean) {
    throttleValue = if (pressed) 1f else 0f
    dispatchControls()
  }

  fun setBrake(pressed: Boolean) {
    brakeValue = if (pressed) 1f else 0f
    dispatchControls()
  }

  fun setHandbrake(pressed: Boolean) {
    handbrakePressed = pressed
    dispatchControls()
  }

  fun setNitro(pressed: Boolean) {
    nitroPressed = pressed
    dispatchControls()
  }

  private fun dispatchControls() {
    val steer = (if (steerLeftPressed) 1f else 0f) + (if (steerRightPressed) -1f else 0f)
    bridge.sendControls(
      throttle = throttleValue,
      brake = brakeValue,
      steer = steer,
      handbrake = handbrakePressed,
      nitro = nitroPressed,
    )
  }

  fun cycleCamera() = bridge.cycleCamera()
  fun toggleHeadlights() = bridge.toggleHeadlights()
  fun toggleAntigravity() = bridge.toggleAntigravity()
  fun resetVehicle() = bridge.resetVehicle()

  // --- Graphics & Unreal Pipeline Controls ---

  fun setPerformancePreset(preset: PerformancePreset) {
    _graphicsConfig.update { current ->
      when (preset) {
        PerformancePreset.PERFORMANCE -> current.copy(
          performancePreset = preset,
          bloomEnabled = false,
          aaMode = AntiAliasingMode.OFF,
        )
        PerformancePreset.BALANCED -> current.copy(
          performancePreset = preset,
          bloomEnabled = true,
          aaMode = AntiAliasingMode.FXAA,
        )
        PerformancePreset.ULTRA -> current.copy(
          performancePreset = preset,
          bloomEnabled = true,
          aaMode = AntiAliasingMode.FXAA,
        )
      }
    }
    pushGraphicsConfigToEngine()
  }

  fun toggleBloom(enabled: Boolean) {
    _graphicsConfig.update { it.copy(bloomEnabled = enabled) }
    pushGraphicsConfigToEngine()
  }

  fun setAAMode(mode: AntiAliasingMode) {
    _graphicsConfig.update { it.copy(aaMode = mode) }
    pushGraphicsConfigToEngine()
  }

  fun toggleFog(enabled: Boolean) {
    _graphicsConfig.update { it.copy(fogEnabled = enabled) }
    pushGraphicsConfigToEngine()
  }

  fun toggleClearcoat(enabled: Boolean) {
    _graphicsConfig.update { it.copy(clearcoatEnabled = enabled) }
    pushGraphicsConfigToEngine()
  }

  fun toggleShadows(enabled: Boolean) {
    _graphicsConfig.update { it.copy(shadowsEnabled = enabled) }
    pushGraphicsConfigToEngine()
  }

  fun setAtmosphere(preset: AtmospherePreset) {
    _graphicsConfig.update { it.copy(atmosphere = preset) }
    pushGraphicsConfigToEngine()
  }

  private fun pushGraphicsConfigToEngine() {
    bridge.applyGraphicsConfig(_graphicsConfig.value)
  }

  // --- Driver Cockpit Calibration ---

  fun updateDriverSeatOffset(x: Float = _driverSeatOffset.value.x, y: Float = _driverSeatOffset.value.y, z: Float = _driverSeatOffset.value.z) {
    val next = DriverSeatOffset(x, y, z)
    _driverSeatOffset.value = next
    bridge.setDriverSeatOffset(next)
  }

  // --- Custom GLB / HDRI Asset Import ---

  fun importCustomAsset(context: Context, slot: AssetSlot, uri: Uri) {
    val resolver = context.contentResolver
    var displayName = slot.defaultFilename
    var sizeBytes = -1L

    resolver.query(uri, null, null, null, null)?.use { cursor ->
      val nameIndex = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
      val sizeIndex = cursor.getColumnIndex(OpenableColumns.SIZE)
      if (cursor.moveToFirst()) {
        if (nameIndex >= 0) displayName = cursor.getString(nameIndex) ?: displayName
        if (sizeIndex >= 0) sizeBytes = cursor.getLong(sizeIndex)
      }
    }

    val mimeType = resolver.getType(uri) ?: "application/octet-stream"
    val info = ImportedAssetInfo(uri = uri, displayName = displayName, sizeBytes = sizeBytes, mimeType = mimeType)

    _importedAssets.update { current -> current + (slot to info) }
    getOrCreateInterceptor(context).setUserAsset(slot, info)
  }

  fun clearCustomAsset(context: Context, slot: AssetSlot) {
    _importedAssets.update { current -> current - slot }
    getOrCreateInterceptor(context).setUserAsset(slot, null)
  }

  fun reloadSceneWithCurrentAssets() {
    _safeModeProcedural.value = false
    _isAssetWarningDismissed.value = false
    _isControlPanelOpen.value = false
    _loadingState.value = LoadingState(
      isLoading = true,
      percent = 4,
      stage = "RELOADING",
      detail = "Streaming GitHub Release V1.0.0 3D asset pipeline...",
      errorMessage = null,
    )
    bridge.reloadSceneAssets()
  }

  fun clearGlbCacheAndReload(context: Context) {
    getOrCreateInterceptor(context).clearGlbCache()
    reloadSceneWithCurrentAssets()
  }
}
