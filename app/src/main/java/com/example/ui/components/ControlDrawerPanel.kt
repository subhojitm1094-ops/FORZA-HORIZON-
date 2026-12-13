package com.example.ui.components

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.DeleteOutline
import androidx.compose.material.icons.rounded.FolderOpen
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.material.icons.rounded.WarningAmber
import com.example.R
import com.example.model.AntiAliasingMode
import com.example.model.AssetModes
import com.example.model.AssetSlot
import com.example.model.AssetSlotStatus
import com.example.model.AssetStatusMap
import com.example.model.AtmospherePreset
import com.example.model.ControlDrawerTab
import com.example.model.DriverSeatOffset
import com.example.model.GraphicsConfig
import com.example.model.ImportedAssetInfo
import com.example.model.PerformancePreset
import com.example.ui.theme.CrimsonBrake
import com.example.ui.theme.MidnightForestBg
import com.example.ui.theme.NeonAmber
import com.example.ui.theme.NeonCyan
import com.example.ui.theme.PineEmerald
import com.example.ui.theme.SlateBorder
import com.example.ui.theme.SlateElevated
import com.example.ui.theme.SlateGlassSurface
import com.example.ui.theme.TextMuted
import com.example.ui.theme.TextPrimary
import com.example.ui.theme.TextSecondary

@Composable
fun ControlDrawerPanel(
  isOpen: Boolean,
  activeTab: ControlDrawerTab,
  graphicsConfig: GraphicsConfig,
  importedAssets: Map<AssetSlot, ImportedAssetInfo>,
  activeModes: AssetModes,
  assetStatuses: AssetStatusMap,
  driverSeatOffset: DriverSeatOffset,
  onSelectTab: (ControlDrawerTab) -> Unit,
  onClose: () -> Unit,
  onSelectPerformancePreset: (PerformancePreset) -> Unit,
  onToggleBloom: (Boolean) -> Unit,
  onSelectAAMode: (AntiAliasingMode) -> Unit,
  onToggleFog: (Boolean) -> Unit,
  onToggleClearcoat: (Boolean) -> Unit,
  onToggleShadows: (Boolean) -> Unit,
  onSelectAtmosphere: (AtmospherePreset) -> Unit,
  onPickAsset: (AssetSlot) -> Unit,
  onClearAsset: (AssetSlot) -> Unit,
  onReloadScene: () -> Unit,
  onClearCacheAndReload: () -> Unit,
  onUpdateSeatOffset: (Float, Float, Float) -> Unit,
  modifier: Modifier = Modifier,
) {
  BackHandler(enabled = isOpen) {
    onClose()
  }

  AnimatedVisibility(
    visible = isOpen,
    enter = slideInHorizontally(initialOffsetX = { it }),
    exit = slideOutHorizontally(targetOffsetX = { it }),
    modifier = modifier.fillMaxSize(),
  ) {
    Box(
      modifier = Modifier
        .fillMaxSize()
        .background(Color(0x70000000))
        .clickable(onClick = onClose),
      contentAlignment = Alignment.CenterEnd,
    ) {
      Column(
        modifier = Modifier
          .fillMaxHeight()
          .widthIn(max = 390.dp)
          .fillMaxWidth(0.55f)
          .background(SlateGlassSurface.copy(alpha = 0.96f))
          .border(1.dp, SlateBorder)
          .clickable(enabled = false, onClick = {})
          .safeDrawingPadding()
          .padding(16.dp)
          .testTag("control_drawer_panel"),
      ) {
        // Header
        Row(
          modifier = Modifier.fillMaxWidth(),
          horizontalArrangement = Arrangement.SpaceBetween,
          verticalAlignment = Alignment.CenterVertically,
        ) {
          Column {
            Text(
              text = stringResource(id = R.string.hud_graphics_panel).uppercase(),
              style = MaterialTheme.typography.titleLarge,
              color = NeonCyan,
            )
            Text(
              text = "HORIZON FOREST ENGINE",
              style = MaterialTheme.typography.labelSmall,
              color = TextMuted,
            )
          }
          IconButton(
            onClick = onClose,
            modifier = Modifier
              .size(48.dp)
              .testTag("drawer_close_button"),
          ) {
            Icon(
              imageVector = Icons.Rounded.Close,
              contentDescription = "Close Panel",
              tint = TextPrimary,
            )
          }
        }

        Spacer(modifier = Modifier.height(10.dp))

        // Tab Bar
        Row(
          modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(10.dp))
            .background(MidnightForestBg)
            .padding(4.dp),
          horizontalArrangement = Arrangement.spacedBy(4.dp),
        ) {
          ControlDrawerTab.entries.forEach { tab ->
            val selected = tab == activeTab
            Box(
              contentAlignment = Alignment.Center,
              modifier = Modifier
                .weight(1f)
                .height(36.dp)
                .clip(RoundedCornerShape(8.dp))
                .background(if (selected) NeonCyan else Color.Transparent)
                .clickable { onSelectTab(tab) }
                .testTag("drawer_tab_${tab.name.lowercase()}"),
            ) {
              Text(
                text = tab.name,
                style = MaterialTheme.typography.labelMedium,
                color = if (selected) MidnightForestBg else TextSecondary,
              )
            }
          }
        }

        Spacer(modifier = Modifier.height(12.dp))

        // Scrollable Body
        Column(
          modifier = Modifier
            .weight(1f)
            .verticalScroll(rememberScrollState()),
          verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
          when (activeTab) {
            ControlDrawerTab.RENDERING -> {
              Text(
                text = stringResource(id = R.string.graphics_performance_preset).uppercase(),
                style = MaterialTheme.typography.labelMedium,
                color = TextSecondary,
              )
              Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
              ) {
                PerformancePreset.entries.forEach { preset ->
                  val active = graphicsConfig.performancePreset == preset
                  Box(
                    contentAlignment = Alignment.Center,
                    modifier = Modifier
                      .weight(1f)
                      .height(48.dp)
                      .clip(RoundedCornerShape(10.dp))
                      .background(if (active) PineEmerald.copy(alpha = 0.24f) else SlateElevated)
                      .border(
                        1.dp,
                        if (active) PineEmerald else SlateBorder,
                        RoundedCornerShape(10.dp),
                      )
                      .clickable { onSelectPerformancePreset(preset) }
                      .testTag("perf_preset_${preset.id.lowercase()}"),
                  ) {
                    Text(
                      text = preset.label,
                      style = MaterialTheme.typography.labelSmall,
                      color = if (active) PineEmerald else TextPrimary,
                      maxLines = 1,
                    )
                  }
                }
              }

              Text(
                text = stringResource(id = R.string.graphics_time_of_day).uppercase(),
                style = MaterialTheme.typography.labelMedium,
                color = TextSecondary,
              )
              Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
              ) {
                AtmospherePreset.entries.forEach { preset ->
                  val active = graphicsConfig.atmosphere == preset
                  Box(
                    contentAlignment = Alignment.Center,
                    modifier = Modifier
                      .weight(1f)
                      .height(40.dp)
                      .clip(RoundedCornerShape(10.dp))
                      .background(if (active) NeonAmber.copy(alpha = 0.25f) else SlateElevated)
                      .border(
                        1.dp,
                        if (active) NeonAmber else SlateBorder,
                        RoundedCornerShape(10.dp),
                      )
                      .clickable { onSelectAtmosphere(preset) }
                      .testTag("preset_${preset.id.lowercase()}"),
                  ) {
                    Text(
                      text = preset.label,
                      style = MaterialTheme.typography.labelSmall,
                      color = if (active) NeonAmber else TextPrimary,
                      maxLines = 1,
                    )
                  }
                }
              }

              GraphicsToggleRow(
                label = stringResource(id = R.string.graphics_bloom),
                checked = graphicsConfig.bloomEnabled,
                onCheckedChange = onToggleBloom,
                testTag = "toggle_bloom",
              )
              GraphicsToggleRow(
                label = stringResource(id = R.string.graphics_clearcoat),
                checked = graphicsConfig.clearcoatEnabled,
                onCheckedChange = onToggleClearcoat,
                testTag = "toggle_clearcoat",
              )
              GraphicsToggleRow(
                label = stringResource(id = R.string.graphics_fog),
                checked = graphicsConfig.fogEnabled,
                onCheckedChange = onToggleFog,
                testTag = "toggle_fog",
              )
              GraphicsToggleRow(
                label = stringResource(id = R.string.graphics_shadows),
                checked = graphicsConfig.shadowsEnabled,
                onCheckedChange = onToggleShadows,
                testTag = "toggle_shadows",
              )

              Text(
                text = stringResource(id = R.string.graphics_aa).uppercase(),
                style = MaterialTheme.typography.labelMedium,
                color = TextSecondary,
              )
              Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
              ) {
                AntiAliasingMode.entries.forEach { mode ->
                  val active = graphicsConfig.aaMode == mode
                  Box(
                    contentAlignment = Alignment.Center,
                    modifier = Modifier
                      .weight(1f)
                      .height(38.dp)
                      .clip(RoundedCornerShape(10.dp))
                      .background(if (active) NeonCyan.copy(alpha = 0.22f) else SlateElevated)
                      .border(1.dp, if (active) NeonCyan else SlateBorder, RoundedCornerShape(10.dp))
                      .clickable { onSelectAAMode(mode) }
                      .testTag("aa_mode_${mode.id.lowercase()}"),
                  ) {
                    Text(
                      text = mode.label,
                      style = MaterialTheme.typography.labelMedium,
                      color = if (active) NeonCyan else TextPrimary,
                    )
                  }
                }
              }
            }

            ControlDrawerTab.ASSETS -> {
              Text(
                text = stringResource(id = R.string.assets_panel_subtitle),
                style = MaterialTheme.typography.bodyMedium,
                color = TextSecondary,
              )

              Box(
                modifier = Modifier
                  .fillMaxWidth()
                  .clip(RoundedCornerShape(8.dp))
                  .background(MidnightForestBg)
                  .border(1.dp, NeonCyan.copy(alpha = 0.35f), RoundedCornerShape(8.dp))
                  .padding(horizontal = 10.dp, vertical = 6.dp),
              ) {
                Text(
                  text = stringResource(id = R.string.asset_release_repo),
                  style = MaterialTheme.typography.labelSmall,
                  color = NeonCyan,
                  maxLines = 1,
                  overflow = TextOverflow.Ellipsis,
                )
              }

              AssetSlotCard(
                title = stringResource(id = R.string.asset_slot_map),
                slot = AssetSlot.MAP,
                imported = importedAssets[AssetSlot.MAP],
                activeMode = activeModes.map,
                slotStatus = assetStatuses.forSlot(AssetSlot.MAP),
                onPick = { onPickAsset(AssetSlot.MAP) },
                onClear = { onClearAsset(AssetSlot.MAP) },
              )
              AssetSlotCard(
                title = stringResource(id = R.string.asset_slot_car),
                slot = AssetSlot.CAR,
                imported = importedAssets[AssetSlot.CAR],
                activeMode = activeModes.car,
                slotStatus = assetStatuses.forSlot(AssetSlot.CAR),
                onPick = { onPickAsset(AssetSlot.CAR) },
                onClear = { onClearAsset(AssetSlot.CAR) },
              )
              AssetSlotCard(
                title = stringResource(id = R.string.asset_slot_driver),
                slot = AssetSlot.DRIVER,
                imported = importedAssets[AssetSlot.DRIVER],
                activeMode = activeModes.driver,
                slotStatus = assetStatuses.forSlot(AssetSlot.DRIVER),
                onPick = { onPickAsset(AssetSlot.DRIVER) },
                onClear = { onClearAsset(AssetSlot.DRIVER) },
              )
              AssetSlotCard(
                title = stringResource(id = R.string.asset_slot_sky),
                slot = AssetSlot.SKY,
                imported = importedAssets[AssetSlot.SKY],
                activeMode = activeModes.sky,
                slotStatus = assetStatuses.forSlot(AssetSlot.SKY),
                onPick = { onPickAsset(AssetSlot.SKY) },
                onClear = { onClearAsset(AssetSlot.SKY) },
              )

              Button(
                onClick = onReloadScene,
                colors = ButtonDefaults.buttonColors(
                  containerColor = NeonCyan,
                  contentColor = MidnightForestBg,
                ),
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier
                  .fillMaxWidth()
                  .height(48.dp)
                  .testTag("reload_scene_assets_button"),
              ) {
                Icon(
                  imageVector = Icons.Rounded.Refresh,
                  contentDescription = null,
                  modifier = Modifier.size(18.dp),
                )
                Spacer(modifier = Modifier.size(8.dp))
                Text(
                  text = stringResource(id = R.string.asset_action_reload).uppercase(),
                  style = MaterialTheme.typography.labelLarge,
                )
              }

              Button(
                onClick = onClearCacheAndReload,
                colors = ButtonDefaults.buttonColors(
                  containerColor = SlateElevated,
                  contentColor = NeonAmber,
                ),
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier
                  .fillMaxWidth()
                  .height(48.dp)
                  .border(1.dp, NeonAmber.copy(alpha = 0.45f), RoundedCornerShape(12.dp))
                  .testTag("clear_glb_cache_button"),
              ) {
                Icon(
                  imageVector = Icons.Rounded.DeleteOutline,
                  contentDescription = null,
                  modifier = Modifier.size(18.dp),
                )
                Spacer(modifier = Modifier.size(8.dp))
                Text(
                  text = stringResource(id = R.string.asset_action_clear_cache).uppercase(),
                  style = MaterialTheme.typography.labelMedium,
                )
              }
            }

            ControlDrawerTab.COCKPIT -> {
              Text(
                text = "Fine-tune rigged driver seating alignment inside your custom car.glb cockpit.",
                style = MaterialTheme.typography.bodyMedium,
                color = TextSecondary,
              )
              SeatAxisSlider(
                label = "LATERAL SEAT (X)",
                value = driverSeatOffset.x,
                onValueChange = { onUpdateSeatOffset(it, driverSeatOffset.y, driverSeatOffset.z) },
              )
              SeatAxisSlider(
                label = "SEAT HEIGHT (Y)",
                value = driverSeatOffset.y,
                onValueChange = { onUpdateSeatOffset(driverSeatOffset.x, it, driverSeatOffset.z) },
              )
              SeatAxisSlider(
                label = "STEERING REACH (Z)",
                value = driverSeatOffset.z,
                onValueChange = { onUpdateSeatOffset(driverSeatOffset.x, driverSeatOffset.y, it) },
              )
              Button(
                onClick = { onUpdateSeatOffset(0f, 0f, 0f) },
                colors = ButtonDefaults.buttonColors(
                  containerColor = SlateElevated,
                  contentColor = NeonCyan,
                ),
                modifier = Modifier
                  .fillMaxWidth()
                  .height(48.dp)
                  .testTag("reset_seat_calibration_button"),
              ) {
                Text(text = "RESET SEAT ALIGNMENT", style = MaterialTheme.typography.labelLarge)
              }
            }
          }
        }
      }
    }
  }
}

@Composable
private fun GraphicsToggleRow(
  label: String,
  checked: Boolean,
  onCheckedChange: (Boolean) -> Unit,
  testTag: String,
) {
  Row(
    modifier = Modifier
      .fillMaxWidth()
      .clip(RoundedCornerShape(10.dp))
      .background(SlateElevated)
      .padding(horizontal = 12.dp, vertical = 6.dp),
    horizontalArrangement = Arrangement.SpaceBetween,
    verticalAlignment = Alignment.CenterVertically,
  ) {
    Text(
      text = label,
      style = MaterialTheme.typography.bodyLarge,
      color = TextPrimary,
      modifier = Modifier.weight(1f),
    )
    Switch(
      checked = checked,
      onCheckedChange = onCheckedChange,
      colors = SwitchDefaults.colors(
        checkedThumbColor = MidnightForestBg,
        checkedTrackColor = NeonCyan,
        uncheckedThumbColor = TextSecondary,
        uncheckedTrackColor = MidnightForestBg,
      ),
      modifier = Modifier.testTag(testTag),
    )
  }
}

@Composable
private fun AssetSlotCard(
  title: String,
  slot: AssetSlot,
  imported: ImportedAssetInfo?,
  activeMode: String,
  slotStatus: AssetSlotStatus,
  onPick: () -> Unit,
  onClear: () -> Unit,
) {
  val hasError = !slotStatus.error.isNullOrBlank()
  val borderColor = when {
    hasError -> CrimsonBrake.copy(alpha = 0.65f)
    imported != null -> NeonCyan.copy(alpha = 0.55f)
    activeMode == "github-release" || activeMode == "cached-release" -> PineEmerald.copy(alpha = 0.45f)
    else -> SlateBorder
  }

  Column(
    modifier = Modifier
      .fillMaxWidth()
      .clip(RoundedCornerShape(12.dp))
      .background(SlateElevated)
      .border(1.dp, borderColor, RoundedCornerShape(12.dp))
      .padding(12.dp),
    verticalArrangement = Arrangement.spacedBy(6.dp),
  ) {
    Row(
      modifier = Modifier.fillMaxWidth(),
      horizontalArrangement = Arrangement.SpaceBetween,
      verticalAlignment = Alignment.CenterVertically,
    ) {
      Text(
        text = title,
        style = MaterialTheme.typography.titleMedium,
        color = TextPrimary,
        maxLines = 1,
        overflow = TextOverflow.Ellipsis,
        modifier = Modifier.weight(1f),
      )
      Box(
        modifier = Modifier
          .clip(RoundedCornerShape(6.dp))
          .background(
            when {
              hasError -> CrimsonBrake.copy(alpha = 0.22f)
              activeMode in listOf("user", "bundled", "github-release", "cached-release") ->
                PineEmerald.copy(alpha = 0.22f)
              else -> NeonAmber.copy(alpha = 0.18f)
            },
          )
          .padding(horizontal = 6.dp, vertical = 2.dp),
      ) {
        Text(
          text = if (hasError) "FALLBACK" else activeMode.uppercase(),
          style = MaterialTheme.typography.labelSmall,
          color = when {
            hasError -> CrimsonBrake
            activeMode == "procedural" -> NeonAmber
            else -> PineEmerald
          },
        )
      }
    }

    Text(
      text = imported?.let { "${it.displayName} (${it.formattedSize()})" }
        ?: if (slot == AssetSlot.SKY) "Procedural HDRI or import .hdr/.jpg" else "GitHub V1.0.0: ${slot.defaultFilename}",
      style = MaterialTheme.typography.labelSmall,
      color = TextSecondary,
      maxLines = 1,
      overflow = TextOverflow.Ellipsis,
    )

    if (hasError) {
      Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        modifier = Modifier
          .fillMaxWidth()
          .clip(RoundedCornerShape(8.dp))
          .background(CrimsonBrake.copy(alpha = 0.12f))
          .padding(horizontal = 8.dp, vertical = 5.dp),
      ) {
        Icon(
          imageVector = Icons.Rounded.WarningAmber,
          contentDescription = "Model load error",
          tint = CrimsonBrake,
          modifier = Modifier.size(15.dp),
        )
        Text(
          text = "${slotStatus.error} — procedural fallback active",
          style = MaterialTheme.typography.labelSmall,
          color = CrimsonBrake,
          maxLines = 2,
          overflow = TextOverflow.Ellipsis,
        )
      }
    } else if (slotStatus.message.isNotBlank()) {
      Text(
        text = slotStatus.message,
        style = MaterialTheme.typography.labelSmall,
        color = if (activeMode == "procedural") TextMuted else PineEmerald,
        maxLines = 2,
        overflow = TextOverflow.Ellipsis,
      )
    }

    Row(
      horizontalArrangement = Arrangement.spacedBy(8.dp),
      verticalAlignment = Alignment.CenterVertically,
    ) {
      Button(
        onClick = onPick,
        colors = ButtonDefaults.buttonColors(
          containerColor = NeonCyan.copy(alpha = 0.18f),
          contentColor = NeonCyan,
        ),
        shape = RoundedCornerShape(8.dp),
        modifier = Modifier
          .weight(1f)
          .height(48.dp)
          .testTag("pick_asset_${slot.endpointKey}"),
      ) {
        Icon(
          imageVector = Icons.Rounded.FolderOpen,
          contentDescription = null,
          modifier = Modifier.size(16.dp),
        )
        Spacer(modifier = Modifier.size(6.dp))
        Text(text = stringResource(id = R.string.asset_action_pick), style = MaterialTheme.typography.labelMedium)
      }

      if (imported != null) {
        IconButton(
          onClick = onClear,
          modifier = Modifier
            .size(48.dp)
            .clip(RoundedCornerShape(8.dp))
            .background(MidnightForestBg)
            .testTag("clear_asset_${slot.endpointKey}"),
        ) {
          Icon(
            imageVector = Icons.Rounded.DeleteOutline,
            contentDescription = stringResource(id = R.string.asset_action_clear),
            tint = TextSecondary,
          )
        }
      }
    }
  }
}

@Composable
private fun SeatAxisSlider(
  label: String,
  value: Float,
  onValueChange: (Float) -> Unit,
) {
  Column(
    modifier = Modifier
      .fillMaxWidth()
      .clip(RoundedCornerShape(10.dp))
      .background(SlateElevated)
      .padding(horizontal = 12.dp, vertical = 8.dp),
  ) {
    Row(
      modifier = Modifier.fillMaxWidth(),
      horizontalArrangement = Arrangement.SpaceBetween,
    ) {
      Text(text = label, style = MaterialTheme.typography.labelMedium, color = TextSecondary)
      Text(text = String.format("%+.2f m", value), style = MaterialTheme.typography.labelMedium, color = NeonCyan)
    }
    Slider(
      value = value,
      onValueChange = onValueChange,
      valueRange = -0.55f..0.55f,
      colors = SliderDefaults.colors(
        thumbColor = NeonCyan,
        activeTrackColor = NeonCyan,
        inactiveTrackColor = MidnightForestBg,
      ),
    )
  }
}
