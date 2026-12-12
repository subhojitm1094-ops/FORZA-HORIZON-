package com.example.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable

private val HorizonDarkColorScheme = darkColorScheme(
  primary = NeonCyan,
  onPrimary = MidnightForestBg,
  primaryContainer = SlateElevated,
  onPrimaryContainer = NeonCyan,
  secondary = NeonAmber,
  onSecondary = MidnightForestBg,
  secondaryContainer = ColorTokens.AmberSurface,
  onSecondaryContainer = NeonGold,
  tertiary = PineEmerald,
  onTertiary = MidnightForestBg,
  background = MidnightForestBg,
  onBackground = TextPrimary,
  surface = SlateGlassSurface,
  onSurface = TextPrimary,
  surfaceVariant = SlateElevated,
  onSurfaceVariant = TextSecondary,
  outline = SlateBorder,
  error = CrimsonBrake,
  onError = TextPrimary,
)

private object ColorTokens {
  val AmberSurface = androidx.compose.ui.graphics.Color(0xFF2B180E)
}

@Composable
fun HorizonForestTheme(
  content: @Composable () -> Unit,
) {
  MaterialTheme(
    colorScheme = HorizonDarkColorScheme,
    typography = HorizonTypography,
    content = content,
  )
}
