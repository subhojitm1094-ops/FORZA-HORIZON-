package com.example

import android.content.pm.ActivityInfo
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.example.model.AssetSlot
import com.example.ui.components.ControlDrawerPanel
import com.example.ui.components.DrivingHudOverlay
import com.example.ui.components.HorizonWebView
import com.example.ui.components.LoadingScreenOverlay
import com.example.ui.components.RotateToLandscapeOverlay
import com.example.ui.theme.HorizonForestTheme
import com.example.ui.theme.MidnightForestBg
import com.example.viewmodel.HorizonViewModel

class MainActivity : ComponentActivity() {

  private val viewModel: HorizonViewModel by viewModels()

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    enableEdgeToEdge()

    setContent {
      HorizonForestTheme {
        val isFullscreen by viewModel.isFullscreen.collectAsStateWithLifecycle()

        LaunchedEffect(isFullscreen) {
          applyImmersiveFullscreen(isFullscreen)
        }

        HorizonForestApp(
          viewModel = viewModel,
          onForceLandscape = {
            requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
          },
        )
      }
    }
  }

  private fun applyImmersiveFullscreen(fullscreen: Boolean) {
    val controller = WindowCompat.getInsetsController(window, window.decorView)
    controller.systemBarsBehavior =
      WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
    if (fullscreen) {
      controller.hide(WindowInsetsCompat.Type.systemBars())
    } else {
      controller.show(WindowInsetsCompat.Type.systemBars())
    }
  }
}

@Composable
fun HorizonForestApp(
  viewModel: HorizonViewModel,
  onForceLandscape: () -> Unit,
) {
  val context = LocalContext.current
  val loadingState by viewModel.loadingState.collectAsStateWithLifecycle()
  val telemetry by viewModel.telemetry.collectAsStateWithLifecycle()
  val graphicsConfig by viewModel.graphicsConfig.collectAsStateWithLifecycle()
  val importedAssets by viewModel.importedAssets.collectAsStateWithLifecycle()
  val driverSeatOffset by viewModel.driverSeatOffset.collectAsStateWithLifecycle()
  val isFullscreen by viewModel.isFullscreen.collectAsStateWithLifecycle()
  val isControlPanelOpen by viewModel.isControlPanelOpen.collectAsStateWithLifecycle()
  val activeDrawerTab by viewModel.activeDrawerTab.collectAsStateWithLifecycle()
  val webViewRecoveryGen by viewModel.webViewRecoveryGen.collectAsStateWithLifecycle()
  val safeModeProcedural by viewModel.safeModeProcedural.collectAsStateWithLifecycle()

  val interceptor = remember(context) { viewModel.getOrCreateInterceptor(context) }
  var pendingSlot by remember { mutableStateOf<AssetSlot?>(null) }

  // Zero-permission Storage Access Framework file picker for custom 100MB+ GLB / HDR assets
  val filePickerLauncher = rememberLauncherForActivityResult(
    contract = ActivityResultContracts.OpenDocument(),
  ) { uri ->
    val slot = pendingSlot
    if (uri != null && slot != null) {
      viewModel.importCustomAsset(context, slot, uri)
    }
    pendingSlot = null
  }

  BoxWithConstraints(
    modifier = Modifier
      .fillMaxSize()
      .background(MidnightForestBg),
  ) {
    val isPortrait = maxHeight > maxWidth

    // Persistent Full-Bleed Three.js WebGL2 Canvas
    Box(modifier = Modifier.fillMaxSize()) {
      HorizonWebView(
        interceptor = interceptor,
        bridge = viewModel.bridge,
        recoveryGeneration = webViewRecoveryGen,
        safeModeProcedural = safeModeProcedural,
        modifier = Modifier.fillMaxSize(),
      )

      // Landscape Driving HUD (active when ready and in landscape)
      if (!loadingState.isLoading && !isPortrait) {
        DrivingHudOverlay(
          telemetry = telemetry,
          isFullscreen = isFullscreen,
          onSteerLeft = viewModel::setSteerLeft,
          onSteerRight = viewModel::setSteerRight,
          onThrottle = viewModel::setThrottle,
          onBrake = viewModel::setBrake,
          onHandbrake = viewModel::setHandbrake,
          onNitro = viewModel::setNitro,
          onCycleCamera = viewModel::cycleCamera,
          onToggleHeadlights = viewModel::toggleHeadlights,
          onToggleAntigravity = viewModel::toggleAntigravity,
          onResetVehicle = viewModel::resetVehicle,
          onOpenControlPanel = { viewModel.setControlPanelOpen(true) },
          onToggleFullscreen = viewModel::toggleFullscreen,
        )
      }

      // Collapsible Unreal Rendering, Custom 3D Assets, & Cockpit Calibration Drawer
      ControlDrawerPanel(
        isOpen = isControlPanelOpen && !isPortrait,
        activeTab = activeDrawerTab,
        graphicsConfig = graphicsConfig,
        importedAssets = importedAssets,
        activeModes = loadingState.assetModes,
        driverSeatOffset = driverSeatOffset,
        onSelectTab = viewModel::selectDrawerTab,
        onClose = { viewModel.setControlPanelOpen(false) },
        onSelectPerformancePreset = viewModel::setPerformancePreset,
        onToggleBloom = viewModel::toggleBloom,
        onSelectAAMode = viewModel::setAAMode,
        onToggleFog = viewModel::toggleFog,
        onToggleClearcoat = viewModel::toggleClearcoat,
        onToggleShadows = viewModel::toggleShadows,
        onSelectAtmosphere = viewModel::setAtmosphere,
        onPickAsset = { slot ->
          pendingSlot = slot
          filePickerLauncher.launch(slot.mimeFilters)
        },
        onClearAsset = { slot ->
          viewModel.clearCustomAsset(context, slot)
        },
        onReloadScene = viewModel::reloadSceneWithCurrentAssets,
        onUpdateSeatOffset = viewModel::updateDriverSeatOffset,
      )

      // AAA Splash & GLTF/GPU Progress Overlay
      LoadingScreenOverlay(
        loadingState = loadingState,
        onRetry = viewModel::reloadSceneWithCurrentAssets,
        onSkipRemote = viewModel::skipRemoteLoadingAndPlayNow,
      )

      // Enforce Mobile Landscape Orientation with clean Portrait Overlay
      if (isPortrait) {
        RotateToLandscapeOverlay(
          onForceLandscape = onForceLandscape,
        )
      }
    }
  }
}
