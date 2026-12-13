package com.example.ui.components

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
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
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.example.R
import com.example.model.LoadingState
import com.example.ui.theme.CrimsonBrake
import com.example.ui.theme.MidnightForestBg
import com.example.ui.theme.NeonAmber
import com.example.ui.theme.NeonCyan
import com.example.ui.theme.SlateBorder
import com.example.ui.theme.SlateGlassSurface
import com.example.ui.theme.TextMuted
import com.example.ui.theme.TextPrimary
import com.example.ui.theme.TextSecondary

@Composable
fun LoadingScreenOverlay(
  loadingState: LoadingState,
  onRetry: () -> Unit,
  onSkipRemote: () -> Unit,
  modifier: Modifier = Modifier,
) {
  val animatedProgress by animateFloatAsState(
    targetValue = (loadingState.percent / 100f).coerceIn(0f, 1f),
    animationSpec = tween(durationMillis = 220),
    label = "loading_progress",
  )

  AnimatedVisibility(
    visible = loadingState.isLoading,
    enter = fadeIn(animationSpec = tween(200)),
    exit = fadeOut(animationSpec = tween(420)),
    modifier = modifier.fillMaxSize(),
  ) {
    Box(
      modifier = Modifier
        .fillMaxSize()
        .background(MidnightForestBg),
    ) {
      // Unreal-style splash background artwork
      Image(
        painter = painterResource(id = R.drawable.horizon_forest_splash_1797069786871),
        contentDescription = stringResource(id = R.string.game_title),
        contentScale = ContentScale.Crop,
        modifier = Modifier.fillMaxSize(),
      )

      // Atmospheric dark gradient scrim
      Box(
        modifier = Modifier
          .fillMaxSize()
          .background(
            Brush.verticalGradient(
              colors = listOf(
                Color(0xB8060D14),
                Color(0x88060D14),
                Color(0xEE060D14),
              ),
            ),
          ),
      )

      Column(
        modifier = Modifier
          .fillMaxSize()
          .safeDrawingPadding()
          .padding(horizontal = 32.dp, vertical = 24.dp),
        verticalArrangement = Arrangement.SpaceBetween,
      ) {
        // Top Brand Lockup
        Column {
          Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
          ) {
            Box(
              modifier = Modifier
                .clip(RoundedCornerShape(4.dp))
                .background(NeonCyan.copy(alpha = 0.18f))
                .border(1.dp, NeonCyan.copy(alpha = 0.7f), RoundedCornerShape(4.dp))
                .padding(horizontal = 8.dp, vertical = 3.dp),
            ) {
              Text(
                text = "WEBGL2 • PBR • DRACO • MESHOPT",
                style = MaterialTheme.typography.labelSmall,
                color = NeonCyan,
              )
            }
          }
          Spacer(modifier = Modifier.height(8.dp))
          Text(
            text = stringResource(id = R.string.game_title),
            style = MaterialTheme.typography.displaySmall,
            color = TextPrimary,
          )
          Text(
            text = stringResource(id = R.string.game_subtitle),
            style = MaterialTheme.typography.titleLarge,
            color = NeonAmber,
          )
        }

        // Bottom Progress Console Card
        Column(
          modifier = Modifier
            .fillMaxWidth()
            .widthIn(max = 580.dp)
            .clip(RoundedCornerShape(14.dp))
            .background(SlateGlassSurface.copy(alpha = 0.90f))
            .border(1.dp, SlateBorder, RoundedCornerShape(14.dp))
            .padding(horizontal = 20.dp, vertical = 16.dp)
            .testTag("loading_progress_card"),
        ) {
          Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
          ) {
            Row(
              verticalAlignment = Alignment.CenterVertically,
              horizontalArrangement = Arrangement.spacedBy(8.dp),
              modifier = Modifier.weight(1f),
            ) {
              val isFallbackStage = loadingState.stage.equals("FALLBACK", ignoreCase = true)
              Text(
                text = loadingState.stage.uppercase(),
                style = MaterialTheme.typography.labelLarge,
                color = when {
                  loadingState.errorMessage != null -> CrimsonBrake
                  isFallbackStage -> NeonAmber
                  else -> NeonCyan
                },
              )
              Text(
                text = "•",
                style = MaterialTheme.typography.labelMedium,
                color = TextMuted,
              )
              Text(
                text = loadingState.detail.ifBlank { stringResource(id = R.string.loading_initializing) },
                style = MaterialTheme.typography.bodyMedium,
                color = if (isFallbackStage) NeonAmber else TextSecondary,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
              )
            }

            Text(
              text = "${loadingState.percent}%",
              style = MaterialTheme.typography.titleLarge,
              color = TextPrimary,
              modifier = Modifier.testTag("loading_percent_text"),
            )
          }

          Spacer(modifier = Modifier.height(10.dp))

          // Glowing Progress Track
          Box(
            modifier = Modifier
              .fillMaxWidth()
              .height(8.dp)
              .clip(RoundedCornerShape(999.dp))
              .background(Color(0xFF0A141D)),
          ) {
            Box(
              modifier = Modifier
                .fillMaxWidth(animatedProgress)
                .fillMaxHeight()
                .clip(RoundedCornerShape(999.dp))
                .background(
                  Brush.horizontalGradient(
                    colors = listOf(NeonCyan, Color(0xFF38F8D4), NeonAmber),
                  ),
                ),
            )
          }

          if (loadingState.errorMessage != null) {
            Spacer(modifier = Modifier.height(12.dp))
            Row(
              modifier = Modifier.fillMaxWidth(),
              horizontalArrangement = Arrangement.SpaceBetween,
              verticalAlignment = Alignment.CenterVertically,
            ) {
              Text(
                text = loadingState.errorMessage,
                style = MaterialTheme.typography.bodyMedium,
                color = CrimsonBrake,
                modifier = Modifier.weight(1f),
              )
              Button(
                onClick = onRetry,
                colors = ButtonDefaults.buttonColors(containerColor = NeonCyan, contentColor = MidnightForestBg),
                modifier = Modifier.testTag("loading_retry_button"),
              ) {
                Text(text = stringResource(id = R.string.asset_action_reload))
              }
            }
          } else if (loadingState.stage == "STREAMING" || loadingState.stage == "CONNECTING") {
            Spacer(modifier = Modifier.height(10.dp))
            Row(
              modifier = Modifier.fillMaxWidth(),
              horizontalArrangement = Arrangement.SpaceBetween,
              verticalAlignment = Alignment.CenterVertically,
            ) {
              Text(
                text = "Caching GitHub Release V1.0.0 GLBs locally for instant future launches",
                style = MaterialTheme.typography.labelSmall,
                color = TextMuted,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
              )
              Button(
                onClick = onSkipRemote,
                colors = ButtonDefaults.buttonColors(
                  containerColor = SlateBorder,
                  contentColor = NeonCyan,
                ),
                shape = RoundedCornerShape(8.dp),
                modifier = Modifier
                  .height(48.dp)
                  .testTag("loading_skip_button"),
              ) {
                Text(
                  text = "PLAY NOW",
                  style = MaterialTheme.typography.labelSmall,
                )
              }
            }
          }
        }
      }
    }
  }
}
