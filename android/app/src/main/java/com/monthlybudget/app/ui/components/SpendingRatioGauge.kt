package com.monthlybudget.app.ui.components

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.monthlybudget.app.ui.theme.ClearBalanceColors
import java.text.NumberFormat
import java.util.Locale
import kotlin.math.roundToInt

@Composable
fun SpendingRatioGauge(
    totalExpense: Long,
    totalIncome: Long,
    modifier: Modifier = Modifier
) {
    val hasIncome = totalIncome > 0L
    val rawRatioPercent = if (hasIncome) {
        ((totalExpense.toDouble() / totalIncome.toDouble()) * 100.0).roundToInt()
    } else {
        0
    }
    val isOverBudget = hasIncome && totalExpense >= totalIncome
    val targetSweep = when {
        !hasIncome -> 0f
        isOverBudget -> 360f
        else -> ((totalExpense.toFloat() / totalIncome.toFloat()).coerceIn(0f, 1f)) * 360f
    }

    val animatedSweep by animateFloatAsState(
        targetValue = targetSweep,
        animationSpec = tween(durationMillis = 600),
        label = "donutSweep"
    )

    val arcColor = when {
        !hasIncome -> ClearBalanceColors.TrackSlate
        isOverBudget -> ClearBalanceColors.Secondary
        else -> ClearBalanceColors.Primary
    }

    val formattedExpense = NumberFormat.getNumberInstance(Locale.KOREA).format(totalExpense)

    Box(
        modifier = modifier.size(192.dp),
        contentAlignment = Alignment.Center
    ) {
        Canvas(modifier = Modifier.size(184.dp)) {
            val strokeWidth = 14.dp.toPx()
            drawArc(
                color = ClearBalanceColors.TrackSlate,
                startAngle = -90f,
                sweepAngle = 360f,
                useCenter = false,
                style = Stroke(width = strokeWidth, cap = StrokeCap.Round)
            )

            if (hasIncome && animatedSweep > 0f) {
                drawArc(
                    color = arcColor,
                    startAngle = -90f,
                    sweepAngle = animatedSweep,
                    useCenter = false,
                    style = Stroke(
                        width = strokeWidth,
                        cap = if (isOverBudget) StrokeCap.Butt else StrokeCap.Round
                    )
                )
            }
        }

        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center
        ) {
            Text(
                text = "총 지출 금액",
                fontSize = 12.sp,
                color = ClearBalanceColors.OnSurfaceVariant
            )
            Spacer(modifier = Modifier.height(2.dp))
            Text(
                text = buildAnnotatedString {
                    withStyle(
                        SpanStyle(
                            fontSize = 23.sp,
                            fontWeight = FontWeight.Bold,
                            color = if (isOverBudget) ClearBalanceColors.Secondary else ClearBalanceColors.OnSurface
                        )
                    ) {
                        append(formattedExpense)
                    }
                    withStyle(
                        SpanStyle(
                            fontSize = 14.sp,
                            fontWeight = FontWeight.Normal,
                            color = if (isOverBudget) ClearBalanceColors.Secondary else ClearBalanceColors.OnSurface
                        )
                    ) {
                        append("원")
                    }
                }
            )

            if (hasIncome) {
                Spacer(modifier = Modifier.height(6.dp))
                Surface(
                    shape = RoundedCornerShape(999.dp),
                    color = if (isOverBudget) ClearBalanceColors.Rose50 else ClearBalanceColors.Emerald50,
                    border = BorderStroke(
                        1.dp,
                        if (isOverBudget) ClearBalanceColors.Secondary.copy(alpha = 0.25f) else ClearBalanceColors.Emerald100
                    )
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 3.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(
                            imageVector = if (isOverBudget) Icons.Outlined.WarningAmber else Icons.Outlined.CheckCircle,
                            contentDescription = null,
                            tint = if (isOverBudget) ClearBalanceColors.Secondary else ClearBalanceColors.Primary,
                            modifier = Modifier.size(13.dp)
                        )
                        Spacer(modifier = Modifier.width(4.dp))
                        Text(
                            text = if (isOverBudget) "수입 대비 $rawRatioPercent%" else "안정적인 소비 중",
                            fontSize = 11.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = if (isOverBudget) ClearBalanceColors.Secondary else ClearBalanceColors.Primary
                        )
                    }
                }
            }
        }
    }
}
