package com.example.ui.components

import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.ScreenRotation
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.example.R
import com.example.ui.theme.MidnightForestBg
import com.example.ui.theme.NeonAmber
import com.example.ui.theme.NeonCyan
import com.example.ui.theme.SlateBorder
import com.example.ui.theme.SlateGlassSurface
import com.example.ui.theme.TextPrimary
import com.example.ui.theme.TextSecondary

@Composable
fun RotateToLandscapeOverlay(
  onForceLandscape: () -> Unit,
  modifier: Modifier = Modifier,
) {
  val infinite = rememberInfiniteTransition(label = "rotate_phone")
  val rotation by infinite.animateFloat(
    initialValue = 0f,
    targetValue = -90f,
    animationSpec = infiniteRepeatable(
      animation = tween(durationMillis = 1500, easing = FastOutSlowInEasing),
      repeatMode = RepeatMode.Reverse,
    ),
    label = "phone_tilt",
  )

  Box(
    modifier = modifier
      .fillMaxSize()
      .background(
        Brush.radialGradient(
          colors = listOf(SlateGlassSurface, MidnightForestBg),
        ),
      )
      .safeDrawingPadding()
      .padding(24.dp)
      .testTag("rotate_landscape_overlay"),
    contentAlignment = Alignment.Center,
  ) {
    Column(
      horizontalAlignment = Alignment.CenterHorizontally,
      verticalArrangement = Arrangement.Center,
      modifier = Modifier
        .widthIn(max = 360.dp)
        .clip(RoundedCornerShape(20.dp))
        .background(SlateGlassSurface.copy(alpha = 0.92f))
        .border(1.dp, SlateBorder, RoundedCornerShape(20.dp))
        .padding(horizontal = 28.dp, vertical = 32.dp),
    ) {
      Box(
        modifier = Modifier
          .size(80.dp)
          .clip(RoundedCornerShape(20.dp))
          .background(NeonCyan.copy(alpha = 0.12f))
          .border(1.dp, NeonCyan.copy(alpha = 0.5f), RoundedCornerShape(20.dp)),
        contentAlignment = Alignment.Center,
      ) {
        Icon(
          imageVector = Icons.Rounded.ScreenRotation,
          contentDescription = stringResource(id = R.string.rotate_title),
          tint = NeonCyan,
          modifier = Modifier
            .size(44.dp)
            .rotate(rotation),
        )
      }

      Spacer(modifier = Modifier.height(20.dp))

      Text(
        text = stringResource(id = R.string.game_title),
        style = MaterialTheme.typography.labelLarge,
        color = NeonAmber,
      )

      Spacer(modifier = Modifier.height(6.dp))

      Text(
        text = stringResource(id = R.string.rotate_title),
        style = MaterialTheme.typography.headlineMedium,
        color = TextPrimary,
        textAlign = TextAlign.Center,
      )

      Spacer(modifier = Modifier.height(10.dp))

      Text(
        text = stringResource(id = R.string.rotate_subtitle),
        style = MaterialTheme.typography.bodyMedium,
        color = TextSecondary,
        textAlign = TextAlign.Center,
      )

      Spacer(modifier = Modifier.height(24.dp))

      Button(
        onClick = onForceLandscape,
        colors = ButtonDefaults.buttonColors(
          containerColor = NeonCyan,
          contentColor = MidnightForestBg,
        ),
        shape = RoundedCornerShape(12.dp),
        modifier = Modifier
          .height(50.dp)
          .testTag("force_landscape_button"),
      ) {
        Text(
          text = stringResource(id = R.string.rotate_force_landscape).uppercase(),
          style = MaterialTheme.typography.labelLarge,
        )
      }
    }
  }
}
