package com.example

import android.content.pm.ActivityInfo
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.WarningAmber
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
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
import com.example.ui.theme.CrimsonBrake
import com.example.ui.theme.HorizonForestTheme
import com.example.ui.theme.MidnightForestBg
import com.example.ui.theme.NeonAmber
import com.example.ui.theme.NeonCyan
import com.example.ui.theme.SlateGlassSurface
import com.example.ui.theme.TextPrimary
import com.example.ui.theme.TextSecondary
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
  val isAssetWarningDismissed by viewModel.isAssetWarningDismissed.collectAsStateWithLifecycle()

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

      // Non-blocking fallback notice if any V1.0.0 GLB failed to load
      AnimatedVisibility(
        visible = !loadingState.isLoading && !isPortrait && !isControlPanelOpen &&
          loadingState.assetWarnings.isNotEmpty() && !isAssetWarningDismissed,
        enter = fadeIn(),
        exit = fadeOut(),
        modifier = Modifier
          .align(Alignment.TopCenter)
          .safeDrawingPadding()
          .padding(top = 64.dp, start = 16.dp, end = 16.dp),
      ) {
        AssetFallbackBanner(
          warnings = loadingState.assetWarnings,
          onOpenDetails = viewModel::openAssetsDrawer,
          onDismiss = viewModel::dismissAssetWarning,
        )
      }

      // Collapsible Unreal Rendering, Custom 3D Assets, & Cockpit Calibration Drawer
      ControlDrawerPanel(
        isOpen = isControlPanelOpen && !isPortrait,
        activeTab = activeDrawerTab,
        graphicsConfig = graphicsConfig,
        importedAssets = importedAssets,
        activeModes = loadingState.assetModes,
        assetStatuses = loadingState.assetStatuses,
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
        onClearCacheAndReload = { viewModel.clearGlbCacheAndReload(context) },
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

@Composable
private fun AssetFallbackBanner(
  warnings: List<String>,
  onOpenDetails: () -> Unit,
  onDismiss: () -> Unit,
) {
  Row(
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.spacedBy(8.dp),
    modifier = Modifier
      .widthIn(max = 540.dp)
      .clip(RoundedCornerShape(12.dp))
      .background(SlateGlassSurface.copy(alpha = 0.94f))
      .border(1.dp, CrimsonBrake.copy(alpha = 0.72f), RoundedCornerShape(12.dp))
      .padding(start = 12.dp, end = 4.dp, top = 4.dp, bottom = 4.dp)
      .testTag("asset_fallback_banner"),
  ) {
    Icon(
      imageVector = Icons.Rounded.WarningAmber,
      contentDescription = null,
      tint = NeonAmber,
      modifier = Modifier.size(20.dp),
    )
    Column(modifier = Modifier.weight(1f)) {
      Text(
        text = if (warnings.size == 1) {
          "1 MODEL FAILED — PROCEDURAL FALLBACK"
        } else {
          "${warnings.size} MODELS FAILED — PROCEDURAL FALLBACK"
        },
        style = MaterialTheme.typography.labelMedium,
        color = NeonAmber,
        maxLines = 1,
        overflow = TextOverflow.Ellipsis,
      )
      Text(
        text = warnings.firstOrNull().orEmpty(),
        style = MaterialTheme.typography.labelSmall,
        color = TextSecondary,
        maxLines = 1,
        overflow = TextOverflow.Ellipsis,
      )
    }
    TextButton(
      onClick = onOpenDetails,
      modifier = Modifier.testTag("asset_fallback_details_button"),
    ) {
      Text(
        text = stringResource(id = R.string.asset_warning_details),
        style = MaterialTheme.typography.labelMedium,
        color = NeonCyan,
      )
    }
    IconButton(
      onClick = onDismiss,
      modifier = Modifier
        .size(48.dp)
        .testTag("asset_fallback_dismiss_button"),
    ) {
      Icon(
        imageVector = Icons.Rounded.Close,
        contentDescription = stringResource(id = R.string.asset_warning_dismiss),
        tint = TextPrimary,
      )
    }
  }
}
