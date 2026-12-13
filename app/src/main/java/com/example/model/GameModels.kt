package com.example.model

import android.net.Uri

enum class AssetSlot(
  val endpointKey: String,
  val defaultFilename: String,
  val mimeFilters: Array<String>,
) {
  MAP("map", "forest.dirt.map.with.road.glb", arrayOf("model/gltf-binary", "application/octet-stream", "*/*")),
  CAR("car", "car.glb", arrayOf("model/gltf-binary", "application/octet-stream", "*/*")),
  DRIVER("driver", "3d.Model.with.rigged.glb", arrayOf("model/gltf-binary", "application/octet-stream", "*/*")),
  SKY("sky", "sky.hdr / .jpg / .png", arrayOf("image/*", "application/octet-stream", "*/*")),
}

data class ImportedAssetInfo(
  val uri: Uri,
  val displayName: String,
  val sizeBytes: Long,
  val mimeType: String,
) {
  fun formattedSize(): String {
    if (sizeBytes <= 0L) return "Stream Ready"
    val mb = sizeBytes / (1024.0 * 1024.0)
    return if (mb >= 1.0) String.format("%.1f MB", mb) else String.format("%.0f KB", sizeBytes / 1024.0)
  }
}

data class AssetModes(
  val map: String = "procedural",
  val car: String = "procedural",
  val driver: String = "procedural",
  val sky: String = "procedural",
)

data class AssetSlotStatus(
  val mode: String = "procedural",
  val message: String = "",
  val error: String? = null,
)

data class AssetStatusMap(
  val map: AssetSlotStatus = AssetSlotStatus(),
  val car: AssetSlotStatus = AssetSlotStatus(),
  val driver: AssetSlotStatus = AssetSlotStatus(),
  val sky: AssetSlotStatus = AssetSlotStatus(),
) {
  fun forSlot(slot: AssetSlot): AssetSlotStatus = when (slot) {
    AssetSlot.MAP -> map
    AssetSlot.CAR -> car
    AssetSlot.DRIVER -> driver
    AssetSlot.SKY -> sky
  }
}

data class LoadingState(
  val isLoading: Boolean = true,
  val percent: Int = 2,
  val stage: String = "BOOT",
  val detail: String = "Initializing WebGL2 & Three.js Pipeline...",
  val errorMessage: String? = null,
  val assetModes: AssetModes = AssetModes(),
  val assetStatuses: AssetStatusMap = AssetStatusMap(),
  val assetWarnings: List<String> = emptyList(),
)

data class TelemetryState(
  val speedKmh: Int = 0,
  val rpm: Int = 950,
  val gear: Int = 1,
  val nitro: Float = 1.0f,
  val surface: String = "ASPHALT",
  val fps: Int = 60,
  val cameraMode: String = "CHASE",
  val headlightsOn: Boolean = true,
  val isNitroActive: Boolean = false,
  val isDrifting: Boolean = false,
  val driftAngleDeg: Int = 0,
  val antigravityEnabled: Boolean = false,
  val qualityPreset: String = "BAL",
) {
  val gearLabel: String
    get() = when {
      gear < 0 -> "R"
      gear == 0 -> "N"
      else -> gear.toString()
    }
}

enum class AtmospherePreset(val id: String, val label: String) {
  NEON_DUSK("NEON_DUSK", "Neon Dusk"),
  GOLDEN_DAWN("GOLDEN_DAWN", "Golden Dawn"),
  MIDNIGHT_OVERDRIVE("MIDNIGHT_OVERDRIVE", "Midnight"),
}

enum class AntiAliasingMode(val id: String, val label: String) {
  FXAA("FXAA", "FXAA"),
  SMAA("SMAA", "SMAA"),
  OFF("OFF", "OFF"),
}

enum class PerformancePreset(val id: String, val label: String) {
  PERFORMANCE("PERFORMANCE", "Max FPS (1.0x)"),
  BALANCED("BALANCED", "Balanced (1.25x)"),
  ULTRA("ULTRA", "High (1.5x)"),
}

data class GraphicsConfig(
  val performancePreset: PerformancePreset = PerformancePreset.BALANCED,
  val bloomEnabled: Boolean = true,
  val aaMode: AntiAliasingMode = AntiAliasingMode.FXAA,
  val fogEnabled: Boolean = true,
  val clearcoatEnabled: Boolean = true,
  val shadowsEnabled: Boolean = true,
  val atmosphere: AtmospherePreset = AtmospherePreset.NEON_DUSK,
)

data class DriverSeatOffset(
  val x: Float = 0f,
  val y: Float = 0f,
  val z: Float = 0f,
)

enum class ControlDrawerTab {
  RENDERING,
  ASSETS,
  COCKPIT,
}
