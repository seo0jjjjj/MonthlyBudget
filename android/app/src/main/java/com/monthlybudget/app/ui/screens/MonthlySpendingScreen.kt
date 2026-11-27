package com.monthlybudget.app.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.TrendingDown
import androidx.compose.material.icons.automirrored.outlined.TrendingUp
import androidx.compose.material.icons.automirrored.outlined.ViewList
import androidx.compose.material.icons.outlined.BarChart
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.monthlybudget.app.data.local.TransactionCategory
import com.monthlybudget.app.data.local.TransactionEntity
import com.monthlybudget.app.ui.LedgerUiState
import com.monthlybudget.app.ui.components.TransactionRow
import com.monthlybudget.app.ui.theme.ClearBalanceColors
import java.text.NumberFormat
import java.time.YearMonth
import java.util.Locale
import kotlin.math.abs
import kotlin.math.roundToInt

@Composable
fun MonthlySpendingScreen(
    uiState: LedgerUiState,
    onSelectMonth: (YearMonth) -> Unit,
    onTransactionClick: (TransactionEntity) -> Unit,
    modifier: Modifier = Modifier
) {
    val nf = NumberFormat.getNumberInstance(Locale.KOREA)
    var showAllMonthlyTable by remember { mutableStateOf(false) }

    val maxBarExpense = (uiState.sixMonthTrend.maxOfOrNull { it.totalExpense } ?: 1L).coerceAtLeast(1L)
    val prevExpense = uiState.previousMonthExpense

    LazyColumn(
        modifier = modifier
            .fillMaxSize()
            .background(ClearBalanceColors.Surface),
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        // 1. 6-Month Expense Trend Card (matches screen_16347c3d.png top card)
        item {
            Surface(
                shape = RoundedCornerShape(16.dp),
                color = ClearBalanceColors.SurfaceContainerLowest,
                border = BorderStroke(1.dp, ClearBalanceColors.SurfaceContainer)
            ) {
                Column(modifier = Modifier.padding(16.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            Icon(
                                imageVector = Icons.Outlined.BarChart,
                                contentDescription = null,
                                tint = ClearBalanceColors.Primary,
                                modifier = Modifier.size(20.dp)
                            )
                            Text(
                                text = "월별 지출 추이",
                                fontSize = 16.sp,
                                fontWeight = FontWeight.Bold,
                                color = ClearBalanceColors.OnSurface
                            )
                        }
                        Surface(
                            onClick = { showAllMonthlyTable = !showAllMonthlyTable },
                            shape = RoundedCornerShape(999.dp),
                            color = ClearBalanceColors.PrimaryFixed.copy(alpha = 0.4f),
                            border = BorderStroke(1.dp, ClearBalanceColors.Primary.copy(alpha = 0.2f))
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(4.dp)
                            ) {
                                Icon(
                                    imageVector = Icons.AutoMirrored.Outlined.ViewList,
                                    contentDescription = null,
                                    tint = ClearBalanceColors.Primary,
                                    modifier = Modifier.size(14.dp)
                                )
                                Text(
                                    text = if (showAllMonthlyTable) "차트보기" else "전체보기",
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = ClearBalanceColors.Primary
                                )
                            }
                        }
                    }

                    Spacer(modifier = Modifier.height(16.dp))

                    // Vertical Bar Chart
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(160.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.Bottom
                    ) {
                        uiState.sixMonthTrend.forEach { point ->
                            val isSelected = point.yearMonth == uiState.selectedYearMonth
                            val ratio = (point.totalExpense.toFloat() / maxBarExpense.toFloat()).coerceIn(0.08f, 1f)
                            val manLabel = "${(point.totalExpense / 10_000L)}만"

                            Column(
                                modifier = Modifier
                                    .weight(1f)
                                    .fillMaxHeight()
                                    .clickable { onSelectMonth(point.yearMonth) },
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.Bottom
                            ) {
                                Text(
                                    text = manLabel,
                                    fontSize = 10.sp,
                                    fontWeight = if (isSelected) FontWeight.Bold else FontWeight.Normal,
                                    color = if (isSelected) ClearBalanceColors.Primary else ClearBalanceColors.Outline,
                                    maxLines = 1
                                )
                                Spacer(modifier = Modifier.height(4.dp))
                                Box(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .height(110.dp),
                                    contentAlignment = Alignment.BottomCenter
                                ) {
                                    Surface(
                                        modifier = Modifier
                                            .width(32.dp)
                                            .fillMaxHeight(ratio),
                                        shape = RoundedCornerShape(topStart = 8.dp, topEnd = 8.dp),
                                        color = if (isSelected) ClearBalanceColors.Primary else ClearBalanceColors.SurfaceContainerHigh,
                                        border = if (isSelected) BorderStroke(2.dp, ClearBalanceColors.PrimaryFixed) else null
                                    ) {}
                                }
                                Spacer(modifier = Modifier.height(6.dp))
                                Text(
                                    text = "${point.yearMonth.monthValue}월",
                                    fontSize = 11.sp,
                                    fontWeight = if (isSelected) FontWeight.Bold else FontWeight.Medium,
                                    color = if (isSelected) ClearBalanceColors.Primary else ClearBalanceColors.Outline,
                                    maxLines = 1
                                )
                            }
                        }
                    }

                    Spacer(modifier = Modifier.height(8.dp))
                    HorizontalDivider(color = ClearBalanceColors.SurfaceContainer)
                    Spacer(modifier = Modifier.height(10.dp))

                    val prevMonthName = "${uiState.selectedYearMonth.minusMonths(1).monthValue}월 대비"
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = prevMonthName,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Medium,
                            color = ClearBalanceColors.OnSurfaceVariant
                        )
                        if (prevExpense != null) {
                            val diff = prevExpense - uiState.selectedMonthExpense
                            val isSaved = diff >= 0
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(4.dp)
                            ) {
                                Icon(
                                    imageVector = if (isSaved) Icons.AutoMirrored.Outlined.TrendingDown else Icons.AutoMirrored.Outlined.TrendingUp,
                                    contentDescription = null,
                                    tint = if (isSaved) ClearBalanceColors.Primary else ClearBalanceColors.Secondary,
                                    modifier = Modifier.size(15.dp)
                                )
                                Text(
                                    text = if (isSaved) "${nf.format(diff)}원 절약" else "${nf.format(abs(diff))}원 초과 지출",
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = if (isSaved) ClearBalanceColors.Primary else ClearBalanceColors.Secondary
                                )
                            }
                        }
                    }
                }
            }
        }

        if (showAllMonthlyTable) {
            item {
                Surface(
                    shape = RoundedCornerShape(16.dp),
                    color = ClearBalanceColors.SurfaceContainerLowest,
                    border = BorderStroke(1.dp, ClearBalanceColors.SurfaceContainer)
                ) {
                    Column(
                        modifier = Modifier.padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Text(
                                text = "월별 전체 지출 내역 요약",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold,
                                color = ClearBalanceColors.OnSurface
                            )
                            Text(
                                text = "최근 6개월",
                                fontSize = 11.sp,
                                color = ClearBalanceColors.Outline
                            )
                        }
                        HorizontalDivider(color = ClearBalanceColors.SurfaceContainer)
                        uiState.sixMonthTrend.reversed().forEach { pt ->
                            val isCur = pt.yearMonth == uiState.selectedYearMonth
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .background(
                                        if (isCur) ClearBalanceColors.PrimaryFixed.copy(alpha = 0.2f) else Color.Transparent,
                                        RoundedCornerShape(8.dp)
                                    )
                                    .clickable { onSelectMonth(pt.yearMonth) }
                                    .padding(horizontal = 8.dp, vertical = 8.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                                ) {
                                    Box(
                                        modifier = Modifier
                                            .size(8.dp)
                                            .background(
                                                if (isCur) ClearBalanceColors.Primary else ClearBalanceColors.OutlineVariant,
                                                CircleShape
                                            )
                                    )
                                    Text(
                                        text = "${pt.yearMonth.year}년 ${pt.yearMonth.monthValue}월",
                                        fontSize = 12.sp,
                                        fontWeight = if (isCur) FontWeight.Bold else FontWeight.Normal,
                                        color = ClearBalanceColors.OnSurface
                                    )
                                }
                                Text(
                                    text = "${nf.format(pt.totalExpense)}원",
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = ClearBalanceColors.OnSurface
                                )
                            }
                        }
                    }
                }
            }
        }

        // 2. Category Breakdown & Mini Donut Card (matches screen_16347c3d.png bottom card)
        item {
            Surface(
                shape = RoundedCornerShape(16.dp),
                color = ClearBalanceColors.SurfaceContainerLowest,
                border = BorderStroke(1.dp, ClearBalanceColors.SurfaceContainer)
            ) {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "${uiState.selectedYearMonth.monthValue}월 주요 카테고리 점유율",
                                fontSize = 16.sp,
                                fontWeight = FontWeight.Bold,
                                color = ClearBalanceColors.OnSurface
                            )
                            Text(
                                text = "총 지출 및 카테고리 구성비",
                                fontSize = 12.sp,
                                color = ClearBalanceColors.Outline
                            )
                        }
                        Text(
                            text = "총 ${nf.format(uiState.selectedMonthExpense)}원",
                            fontSize = 16.sp,
                            fontWeight = FontWeight.Bold,
                            color = ClearBalanceColors.Secondary
                        )
                    }

                    // Mini Donut + Legend Box
                    if (uiState.categoryBreakdown.isNotEmpty()) {
                        val top = uiState.categoryBreakdown.first()
                        val topPct = (top.ratio * 100f).roundToInt()

                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = ClearBalanceColors.SurfaceContainerLow
                        ) {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(12.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(16.dp)
                            ) {
                                Box(
                                    modifier = Modifier.size(96.dp),
                                    contentAlignment = Alignment.Center
                                ) {
                                    Canvas(modifier = Modifier.size(88.dp)) {
                                        val stroke = 10.dp.toPx()
                                        drawArc(
                                            color = ClearBalanceColors.SurfaceContainerHigh,
                                            startAngle = -90f,
                                            sweepAngle = 360f,
                                            useCenter = false,
                                            style = Stroke(width = stroke, cap = StrokeCap.Round)
                                        )
                                        drawArc(
                                            color = ClearBalanceColors.Primary,
                                            startAngle = -90f,
                                            sweepAngle = top.ratio.coerceIn(0f, 1f) * 360f,
                                            useCenter = false,
                                            style = Stroke(width = stroke, cap = StrokeCap.Round)
                                        )
                                    }
                                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                        Text(
                                            text = "1위 ${top.category.displayName}",
                                            fontSize = 10.sp,
                                            color = ClearBalanceColors.Outline,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis
                                        )
                                        Text(
                                            text = "$topPct%",
                                            fontSize = 12.sp,
                                            fontWeight = FontWeight.Bold,
                                            color = ClearBalanceColors.Primary
                                        )
                                    }
                                }

                                Column(
                                    modifier = Modifier.weight(1f),
                                    verticalArrangement = Arrangement.spacedBy(5.dp)
                                ) {
                                    uiState.categoryBreakdown.take(4).forEachIndexed { idx, item ->
                                        val pct = (item.ratio * 100f).roundToInt()
                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
                                            horizontalArrangement = Arrangement.SpaceBetween,
                                            verticalAlignment = Alignment.CenterVertically
                                        ) {
                                            Row(
                                                verticalAlignment = Alignment.CenterVertically,
                                                horizontalArrangement = Arrangement.spacedBy(6.dp)
                                            ) {
                                                Box(
                                                    modifier = Modifier
                                                        .size(10.dp)
                                                        .background(legendDotColor(idx), CircleShape)
                                                )
                                                Text(
                                                    text = item.category.displayName,
                                                    fontSize = 12.sp,
                                                    color = ClearBalanceColors.OnSurface
                                                )
                                            }
                                            Text(
                                                text = "$pct%",
                                                fontSize = 12.sp,
                                                fontWeight = FontWeight.Bold,
                                                color = ClearBalanceColors.OnSurface
                                            )
                                        }
                                    }
                                }
                            }
                        }

                        // Category Progress Bars
                        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            uiState.categoryBreakdown.forEachIndexed { idx, item ->
                                val pct = (item.ratio * 100f).roundToInt()
                                Column {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween
                                    ) {
                                        Text(
                                            text = item.category.displayName,
                                            fontSize = 12.sp,
                                            fontWeight = FontWeight.SemiBold,
                                            color = ClearBalanceColors.OnSurface
                                        )
                                        Text(
                                            text = "$pct% (${nf.format(item.amount)}원)",
                                            fontSize = 12.sp,
                                            fontWeight = FontWeight.Bold,
                                            color = ClearBalanceColors.Primary
                                        )
                                    }
                                    Spacer(modifier = Modifier.height(4.dp))
                                    Box(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .height(8.dp)
                                            .clip(RoundedCornerShape(999.dp))
                                            .background(ClearBalanceColors.SurfaceContainer)
                                    ) {
                                        Box(
                                            modifier = Modifier
                                                .fillMaxWidth(item.ratio.coerceIn(0.03f, 1f))
                                                .fillMaxHeight()
                                                .clip(RoundedCornerShape(999.dp))
                                                .background(legendDotColor(idx))
                                        )
                                    }
                                }
                            }
                        }
                    } else {
                        Text(
                            text = "표시할 지출 내역이 없습니다.",
                            fontSize = 12.sp,
                            color = ClearBalanceColors.Outline
                        )
                    }
                }
            }
        }

        // 3. Monthly Transactions Card (tap to edit category & refresh both screens)
        item {
            Surface(
                shape = RoundedCornerShape(16.dp),
                color = ClearBalanceColors.SurfaceContainerLowest,
                border = BorderStroke(1.dp, ClearBalanceColors.SurfaceContainer)
            ) {
                Column(modifier = Modifier.padding(16.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = "${uiState.selectedYearMonth.monthValue}월 거래 내역",
                            fontSize = 15.sp,
                            fontWeight = FontWeight.Bold,
                            color = ClearBalanceColors.OnSurface
                        )
                        Text(
                            text = "눌러서 카테고리 수정",
                            fontSize = 11.sp,
                            color = ClearBalanceColors.Outline
                        )
                    }
                    Spacer(modifier = Modifier.height(8.dp))
                    if (uiState.selectedMonthTransactions.isEmpty()) {
                        Text(
                            text = "해당 월의 거래 내역이 없습니다.",
                            fontSize = 12.sp,
                            color = ClearBalanceColors.Outline
                        )
                    } else {
                        uiState.selectedMonthTransactions.forEachIndexed { idx, tx ->
                            TransactionRow(
                                transaction = tx,
                                onClick = { onTransactionClick(tx) },
                                useSecondaryAmountColor = true
                            )
                            if (idx < uiState.selectedMonthTransactions.lastIndex) {
                                HorizontalDivider(color = ClearBalanceColors.SurfaceContainer)
                            }
                        }
                    }
                }
            }
        }
    }
}

private fun legendDotColor(index: Int): Color {
    return when (index) {
        0 -> ClearBalanceColors.Primary
        1 -> ClearBalanceColors.PrimaryContainer
        2 -> ClearBalanceColors.Blue600
        else -> ClearBalanceColors.Slate400
    }
}
