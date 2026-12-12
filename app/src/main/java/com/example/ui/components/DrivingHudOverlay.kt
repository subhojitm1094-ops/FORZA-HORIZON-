package com.example.ui.components

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.waitForUpOrCancellation
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.rounded.Bolt
import androidx.compose.material.icons.rounded.Cameraswitch
import androidx.compose.material.icons.rounded.Fullscreen
import androidx.compose.material.icons.rounded.FullscreenExit
import androidx.compose.material.icons.rounded.Highlight
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.RocketLaunch
import androidx.compose.material.icons.rounded.Tune
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.example.R
import com.example.model.TelemetryState
import com.example.ui.theme.CrimsonBrake
import com.example.ui.theme.MidnightForestBg
import com.example.ui.theme.NeonAmber
import com.example.ui.theme.NeonCyan
import com.example.ui.theme.PineEmerald
import com.example.ui.theme.SlateBorder
import com.example.ui.theme.SlateGlassSurface
import com.example.ui.theme.TextMuted
import com.example.ui.theme.TextPrimary
import com.example.ui.theme.TextSecondary

@Composable
fun DrivingHudOverlay(
  telemetry: TelemetryState,
  isFullscreen: Boolean,
  onSteerLeft: (Boolean) -> Unit,
  onSteerRight: (Boolean) -> Unit,
  onThrottle: (Boolean) -> Unit,
  onBrake: (Boolean) -> Unit,
  onHandbrake: (Boolean) -> Unit,
  onNitro: (Boolean) -> Unit,
  onCycleCamera: () -> Unit,
  onToggleHeadlights: () -> Unit,
  onToggleAntigravity: () -> Unit,
  onResetVehicle: () -> Unit,
  onOpenControlPanel: () -> Unit,
  onToggleFullscreen: () -> Unit,
  modifier: Modifier = Modifier,
) {
  val isOrbitShowroom = telemetry.cameraMode == "ORBIT"

  Box(
    modifier = modifier
      .fillMaxSize()
      .safeDrawingPadding()
      .navigationBarsPadding()
      .padding(horizontal = 14.dp, vertical = 10.dp),
  ) {
    // TOP BAR: Compact Telemetry Pill (Left) + Action Dock (Right)
    Row(
      modifier = Modifier
        .fillMaxWidth()
        .align(Alignment.TopCenter),
      horizontalArrangement = Arrangement.SpaceBetween,
      verticalAlignment = Alignment.CenterVertically,
    ) {
      // Telemetry & Surface Status Pill
      Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
        modifier = Modifier
          .clip(RoundedCornerShape(12.dp))
          .background(SlateGlassSurface.copy(alpha = 0.82f))
          .border(1.dp, SlateBorder, RoundedCornerShape(12.dp))
          .padding(horizontal = 12.dp, vertical = 8.dp),
      ) {
        Text(
          text = "${telemetry.fps} FPS",
          style = MaterialTheme.typography.labelLarge,
          color = if (telemetry.fps >= 45) PineEmerald else NeonAmber,
        )
        Box(
          modifier = Modifier
            .clip(RoundedCornerShape(6.dp))
            .background(NeonCyan.copy(alpha = 0.16f))
            .border(1.dp, NeonCyan.copy(alpha = 0.45f), RoundedCornerShape(6.dp))
            .padding(horizontal = 6.dp, vertical = 2.dp),
        ) {
          Text(
            text = telemetry.qualityPreset,
            style = MaterialTheme.typography.labelSmall,
            color = NeonCyan,
          )
        }
        Box(
          modifier = Modifier
            .size(4.dp)
            .clip(CircleShape)
            .background(TextMuted),
        )
        Text(
          text = telemetry.surface,
          style = MaterialTheme.typography.labelMedium,
          color = when (telemetry.surface) {
            "ASPHALT" -> NeonCyan
            "DIRT" -> NeonAmber
            else -> PineEmerald
          },
        )
        Box(
          modifier = Modifier
            .size(4.dp)
            .clip(CircleShape)
            .background(TextMuted),
        )
        Text(
          text = "CAM: ${telemetry.cameraMode}",
          style = MaterialTheme.typography.labelMedium,
          color = TextSecondary,
        )
      }

      // Top-Right Compact Utility Dock (min 48dp touch targets)
      Row(
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalAlignment = Alignment.CenterVertically,
      ) {
        HudActionButton(
          icon = Icons.Rounded.Cameraswitch,
          contentDescription = stringResource(id = R.string.hud_camera_cycle),
          isActive = isOrbitShowroom,
          onClick = onCycleCamera,
          testTag = "hud_camera_button",
        )
        HudActionButton(
          icon = Icons.Rounded.RocketLaunch,
          contentDescription = stringResource(id = R.string.hud_antigravity),
          isActive = telemetry.antigravityEnabled,
          activeColor = Color(0xFFC84BFF),
          onClick = onToggleAntigravity,
          testTag = "hud_antigravity_button",
        )
        HudActionButton(
          icon = Icons.Rounded.Highlight,
          contentDescription = stringResource(id = R.string.hud_headlights),
          isActive = telemetry.headlightsOn,
          onClick = onToggleHeadlights,
          testTag = "hud_headlights_button",
        )
        HudActionButton(
          icon = Icons.Rounded.Refresh,
          contentDescription = stringResource(id = R.string.hud_reset_car),
          isActive = false,
          onClick = onResetVehicle,
          testTag = "hud_reset_button",
        )
        HudActionButton(
          icon = Icons.Rounded.Tune,
          contentDescription = stringResource(id = R.string.hud_graphics_panel),
          isActive = false,
          onClick = onOpenControlPanel,
          testTag = "hud_graphics_assets_button",
        )
        HudActionButton(
          icon = if (isFullscreen) Icons.Rounded.FullscreenExit else Icons.Rounded.Fullscreen,
          contentDescription = stringResource(
            id = if (isFullscreen) R.string.hud_fullscreen_exit else R.string.hud_fullscreen_enter,
          ),
          isActive = isFullscreen,
          onClick = onToggleFullscreen,
          testTag = "hud_fullscreen_button",
        )
      }
    }

    // BOTTOM CLUSTER: Left Steering Paddles | Center Speedo/Tach | Right Pedals
    if (!isOrbitShowroom) {
      // Left Steering Controls
      Row(
        modifier = Modifier.align(Alignment.BottomStart),
        horizontalArrangement = Arrangement.spacedBy(10.dp),
        verticalAlignment = Alignment.Bottom,
      ) {
        HoldTouchPad(
          width = 72.dp,
          height = 68.dp,
          accentColor = NeonCyan,
          onPressedChanged = onSteerLeft,
          testTag = "control_steer_left",
        ) {
          Icon(
            imageVector = Icons.AutoMirrored.Rounded.KeyboardArrowLeft,
            contentDescription = stringResource(id = R.string.controls_steer_left),
            tint = TextPrimary,
            modifier = Modifier.size(38.dp),
          )
        }
        HoldTouchPad(
          width = 72.dp,
          height = 68.dp,
          accentColor = NeonCyan,
          onPressedChanged = onSteerRight,
          testTag = "control_steer_right",
        ) {
          Icon(
            imageVector = Icons.AutoMirrored.Rounded.KeyboardArrowRight,
            contentDescription = stringResource(id = R.string.controls_steer_right),
            tint = TextPrimary,
            modifier = Modifier.size(38.dp),
          )
        }
      }

      // Center Tachometer, Drift/Antigravity Status & Speedometer Cluster
      Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(6.dp),
        modifier = Modifier.align(Alignment.BottomCenter),
      ) {
        if (telemetry.isDrifting || telemetry.antigravityEnabled) {
          Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            if (telemetry.antigravityEnabled) {
              Box(
                modifier = Modifier
                  .clip(RoundedCornerShape(8.dp))
                  .background(Color(0x38C84BFF))
                  .border(1.dp, Color(0xFFC84BFF), RoundedCornerShape(8.dp))
                  .padding(horizontal = 10.dp, vertical = 3.dp),
              ) {
                Text(
                  text = stringResource(id = R.string.hud_antigravity_active),
                  style = MaterialTheme.typography.labelSmall,
                  color = Color(0xFFE9A8FF),
                )
              }
            }
            if (telemetry.isDrifting) {
              Box(
                modifier = Modifier
                  .clip(RoundedCornerShape(8.dp))
                  .background(NeonAmber.copy(alpha = 0.28f))
                  .border(1.dp, NeonAmber, RoundedCornerShape(8.dp))
                  .padding(horizontal = 10.dp, vertical = 3.dp),
              ) {
                Text(
                  text = "${stringResource(id = R.string.hud_neon_drift)} ${telemetry.driftAngleDeg}°",
                  style = MaterialTheme.typography.labelSmall,
                  color = NeonAmber,
                )
              }
            }
          }
        }
        SpeedometerCluster(telemetry = telemetry)
      }

      // Right Pedal & Overdrive Cluster
      Row(
        modifier = Modifier.align(Alignment.BottomEnd),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.Bottom,
      ) {
        Column(
          verticalArrangement = Arrangement.spacedBy(8.dp),
          horizontalAlignment = Alignment.CenterHorizontally,
        ) {
          HoldTouchPad(
            width = 58.dp,
            height = 48.dp,
            accentColor = NeonAmber,
            onPressedChanged = onNitro,
            testTag = "control_nitro",
          ) {
            Icon(
              imageVector = Icons.Rounded.Bolt,
              contentDescription = stringResource(id = R.string.controls_nitro),
              tint = if (telemetry.isNitroActive) NeonAmber else NeonCyan,
              modifier = Modifier.size(24.dp),
            )
          }
          HoldTouchPad(
            width = 58.dp,
            height = 54.dp,
            accentColor = CrimsonBrake,
            onPressedChanged = onHandbrake,
            testTag = "control_handbrake",
          ) {
            Text(
              text = "DRIFT",
              style = MaterialTheme.typography.labelSmall,
              color = TextPrimary,
            )
          }
        }

        HoldTouchPad(
          width = 64.dp,
          height = 76.dp,
          accentColor = CrimsonBrake,
          onPressedChanged = onBrake,
          testTag = "control_brake",
        ) {
          Text(
            text = "BRAKE",
            style = MaterialTheme.typography.labelMedium,
            color = CrimsonBrake,
          )
        }

        HoldTouchPad(
          width = 72.dp,
          height = 104.dp,
          accentColor = NeonCyan,
          onPressedChanged = onThrottle,
          testTag = "control_throttle",
        ) {
          Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Text(
              text = "GAS",
              style = MaterialTheme.typography.labelLarge,
              color = NeonCyan,
            )
            Text(
              text = "DRIVE",
              style = MaterialTheme.typography.labelSmall,
              color = TextSecondary,
            )
          }
        }
      }
    } else {
      // Orbit Showroom hint chip
      Box(
        modifier = Modifier
          .align(Alignment.BottomCenter)
          .clip(RoundedCornerShape(12.dp))
          .background(SlateGlassSurface.copy(alpha = 0.85f))
          .border(1.dp, NeonCyan.copy(alpha = 0.5f), RoundedCornerShape(12.dp))
          .padding(horizontal = 16.dp, vertical = 8.dp),
      ) {
        Text(
          text = "ORBIT SHOWROOM — DRAG TO INSPECT CLEARCOAT, GLASS & RIGGED DRIVER",
          style = MaterialTheme.typography.labelMedium,
          color = NeonCyan,
        )
      }
    }
  }
}

@Composable
private fun HudActionButton(
  icon: ImageVector,
  contentDescription: String,
  isActive: Boolean,
  onClick: () -> Unit,
  testTag: String,
  activeColor: Color = NeonCyan,
) {
  IconButton(
    onClick = onClick,
    modifier = Modifier
      .size(48.dp)
      .clip(RoundedCornerShape(12.dp))
      .background(
        if (isActive) activeColor.copy(alpha = 0.24f) else SlateGlassSurface.copy(alpha = 0.82f),
      )
      .border(
        width = 1.dp,
        color = if (isActive) activeColor else SlateBorder,
        shape = RoundedCornerShape(12.dp),
      )
      .testTag(testTag),
  ) {
    Icon(
      imageVector = icon,
      contentDescription = contentDescription,
      tint = if (isActive) activeColor else TextPrimary,
      modifier = Modifier.size(22.dp),
    )
  }
}

@Composable
private fun HoldTouchPad(
  width: Dp,
  height: Dp,
  accentColor: Color,
  onPressedChanged: (Boolean) -> Unit,
  testTag: String,
  content: @Composable () -> Unit,
) {
  var pressed by remember { mutableStateOf(false) }

  Box(
    contentAlignment = Alignment.Center,
    modifier = Modifier
      .width(width)
      .height(height)
      .clip(RoundedCornerShape(14.dp))
      .background(
        if (pressed) accentColor.copy(alpha = 0.34f) else SlateGlassSurface.copy(alpha = 0.78f),
      )
      .border(
        width = if (pressed) 2.dp else 1.dp,
        color = if (pressed) accentColor else SlateBorder,
        shape = RoundedCornerShape(14.dp),
      )
      .pointerInput(Unit) {
        awaitEachGesture {
          awaitFirstDown(requireUnconsumed = false)
          pressed = true
          onPressedChanged(true)
          waitForUpOrCancellation()
          pressed = false
          onPressedChanged(false)
        }
      }
      .testTag(testTag),
  ) {
    content()
  }
}

@Composable
private fun SpeedometerCluster(
  telemetry: TelemetryState,
  modifier: Modifier = Modifier,
) {
  val rpmFraction = ((telemetry.rpm - 800f) / 7700f).coerceIn(0f, 1f)

  Column(
    horizontalAlignment = Alignment.CenterHorizontally,
    modifier = modifier
      .clip(RoundedCornerShape(18.dp))
      .background(SlateGlassSurface.copy(alpha = 0.84f))
      .border(1.dp, SlateBorder, RoundedCornerShape(18.dp))
      .padding(horizontal = 18.dp, vertical = 8.dp),
  ) {
    Box(
      contentAlignment = Alignment.Center,
      modifier = Modifier
        .width(148.dp)
        .height(74.dp),
    ) {
      // Custom Canvas RPM Tachometer Arc
      Canvas(modifier = Modifier.fillMaxSize()) {
        val stroke = 7.dp.toPx()
        val arcSize = Size(size.width - stroke, (size.width - stroke))
        val topLeft = Offset(stroke / 2f, stroke / 2f)

        // Background track
        drawArc(
          color = Color(0xFF1A2D3D),
          startAngle = 180f,
          sweepAngle = 180f,
          useCenter = false,
          topLeft = topLeft,
          size = arcSize,
          style = Stroke(width = stroke, cap = StrokeCap.Round),
        )

        // Active RPM glow sweep
        drawArc(
          brush = Brush.horizontalGradient(
            colors = listOf(NeonCyan, NeonAmber, CrimsonBrake),
          ),
          startAngle = 180f,
          sweepAngle = 180f * rpmFraction,
          useCenter = false,
          topLeft = topLeft,
          size = arcSize,
          style = Stroke(width = stroke, cap = StrokeCap.Round),
        )
      }

      Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        modifier = Modifier.padding(top = 18.dp),
      ) {
        Row(
          verticalAlignment = Alignment.Bottom,
          horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
          Text(
            text = telemetry.speedKmh.toString(),
            style = MaterialTheme.typography.displaySmall,
            color = TextPrimary,
          )
          Box(
            modifier = Modifier
              .clip(RoundedCornerShape(6.dp))
              .background(if (telemetry.gear < 0) CrimsonBrake else NeonCyan)
              .padding(horizontal = 6.dp, vertical = 2.dp),
          ) {
            Text(
              text = telemetry.gearLabel,
              style = MaterialTheme.typography.labelLarge,
              color = MidnightForestBg,
            )
          }
        }
        Text(
          text = "KM/H",
          style = MaterialTheme.typography.labelSmall,
          color = TextSecondary,
        )
      }
    }

    Spacer(modifier = Modifier.height(4.dp))

    // Neon Overdrive Boost Bar
    Row(
      verticalAlignment = Alignment.CenterVertically,
      horizontalArrangement = Arrangement.spacedBy(6.dp),
      modifier = Modifier.width(136.dp),
    ) {
      Text(
        text = "N2O",
        style = MaterialTheme.typography.labelSmall,
        color = if (telemetry.isNitroActive) NeonAmber else NeonCyan,
      )
      Box(
        modifier = Modifier
          .weight(1f)
          .height(5.dp)
          .clip(RoundedCornerShape(999.dp))
          .background(Color(0xFF0A141D)),
      ) {
        Box(
          modifier = Modifier
            .fillMaxWidth(telemetry.nitro)
            .height(5.dp)
            .clip(RoundedCornerShape(999.dp))
            .background(
              if (telemetry.isNitroActive) NeonAmber else NeonCyan,
            ),
        )
      }
    }
  }
}
