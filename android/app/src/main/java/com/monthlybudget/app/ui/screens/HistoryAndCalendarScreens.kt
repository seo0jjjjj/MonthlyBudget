package com.monthlybudget.app.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CalendarMonth
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.monthlybudget.app.data.local.TransactionCategory
import com.monthlybudget.app.data.local.TransactionEntity
import com.monthlybudget.app.data.local.TransactionType
import com.monthlybudget.app.ui.LedgerUiState
import com.monthlybudget.app.ui.components.TransactionRow
import com.monthlybudget.app.ui.theme.ClearBalanceColors
import java.text.NumberFormat
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.util.Locale

@Composable
fun HistoryScreen(
    uiState: LedgerUiState,
    onTransactionClick: (TransactionEntity) -> Unit,
    modifier: Modifier = Modifier
) {
    val nf = NumberFormat.getNumberInstance(Locale.KOREA)
    var selectedCat by remember { mutableStateOf<TransactionCategory?>(null) }

    val filtered = remember(uiState.selectedMonthTransactions, selectedCat) {
        if (selectedCat == null) {
            uiState.selectedMonthTransactions
        } else {
            uiState.selectedMonthTransactions.filter {
                TransactionCategory.fromNameOrDefault(it.category) == selectedCat
            }
        }
    }
    val filteredExpenseSum = filtered
        .filter { it.type == TransactionType.EXPENSE.name }
        .sumOf { it.amount }

    val zone = ZoneId.systemDefault()
    val groupedByDate = remember(filtered) {
        filtered.groupBy {
            Instant.ofEpochMilli(it.timestampMillis).atZone(zone).toLocalDate()
        }
    }

    LazyColumn(
        modifier = modifier
            .fillMaxSize()
            .background(ClearBalanceColors.Surface),
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            Surface(
                shape = RoundedCornerShape(16.dp),
                color = ClearBalanceColors.SurfaceContainerLowest,
                border = BorderStroke(1.dp, ClearBalanceColors.SurfaceContainer)
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(16.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column {
                        Text(
                            text = "${uiState.selectedYearMonth.monthValue}월 총 지출 건",
                            fontSize = 12.sp,
                            color = ClearBalanceColors.OnSurfaceVariant
                        )
                        Text(
                            text = "총 ${filtered.size}건",
                            fontSize = 20.sp,
                            fontWeight = FontWeight.Bold,
                            color = ClearBalanceColors.OnSurface
                        )
                    }
                    Column(horizontalAlignment = Alignment.End) {
                        Text(
                            text = "합계",
                            fontSize = 12.sp,
                            color = ClearBalanceColors.Outline
                        )
                        Text(
                            text = "${nf.format(filteredExpenseSum)}원",
                            fontSize = 20.sp,
                            fontWeight = FontWeight.Bold,
                            color = ClearBalanceColors.Secondary
                        )
                    }
                }
            }
        }

        item {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                FilterChipButton(
                    label = "전체",
                    selected = selectedCat == null,
                    onClick = { selectedCat = null }
                )
                TransactionCategory.expenseCategories.forEach { cat ->
                    FilterChipButton(
                        label = cat.displayName,
                        selected = selectedCat == cat,
                        onClick = {
                            selectedCat = if (selectedCat == cat) null else cat
                        }
                    )
                }
            }
        }

        groupedByDate.forEach { (date, items) ->
            item(key = date.toString()) {
                val dayExpense = items
                    .filter { it.type == TransactionType.EXPENSE.name }
                    .sumOf { it.amount }
                Surface(
                    shape = RoundedCornerShape(16.dp),
                    color = ClearBalanceColors.SurfaceContainerLowest,
                    border = BorderStroke(1.dp, ClearBalanceColors.SurfaceContainer)
                ) {
                    Column(modifier = Modifier.padding(14.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Text(
                                text = "${date.monthValue}월 ${date.dayOfMonth}일",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold,
                                color = ClearBalanceColors.OnSurface
                            )
                            Text(
                                text = "총 ${nf.format(dayExpense)}원",
                                fontSize = 11.sp,
                                color = ClearBalanceColors.Outline
                            )
                        }
                        Spacer(modifier = Modifier.height(6.dp))
                        HorizontalDivider(color = ClearBalanceColors.SurfaceContainer)
                        items.forEachIndexed { idx, tx ->
                            TransactionRow(
                                transaction = tx,
                                onClick = { onTransactionClick(tx) },
                                useSecondaryAmountColor = true
                            )
                            if (idx < items.lastIndex) {
                                HorizontalDivider(color = ClearBalanceColors.SurfaceContainer)
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun FilterChipButton(
    label: String,
    selected: Boolean,
    onClick: () -> Unit
) {
    Surface(
        onClick = onClick,
        shape = RoundedCornerShape(999.dp),
        color = if (selected) ClearBalanceColors.Primary else ClearBalanceColors.SurfaceContainerLowest,
        border = if (selected) null else BorderStroke(1.dp, ClearBalanceColors.SurfaceContainer)
    ) {
        Text(
            text = label,
            fontSize = 12.sp,
            fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
            color = if (selected) Color.White else ClearBalanceColors.OnSurfaceVariant,
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp)
        )
    }
}

@Composable
fun CalendarScreen(
    uiState: LedgerUiState,
    onTransactionClick: (TransactionEntity) -> Unit,
    modifier: Modifier = Modifier
) {
    val nf = NumberFormat.getNumberInstance(Locale.KOREA)
    val ym = uiState.selectedYearMonth
    val zone = ZoneId.systemDefault()
    var selectedDay by remember(ym) {
        mutableIntStateOf(
            if (ym == java.time.YearMonth.now()) LocalDate.now().dayOfMonth else 1
        )
    }

    val byDay = remember(uiState.selectedMonthTransactions) {
        uiState.selectedMonthTransactions.groupBy {
            Instant.ofEpochMilli(it.timestampMillis).atZone(zone).dayOfMonth
        }
    }
    val expenseDaysCount = byDay.count { (_, list) ->
        list.any { it.type == TransactionType.EXPENSE.name }
    }

    val firstDayOfWeekOffset = ym.atDay(1).dayOfWeek.value % 7 // Sun=0..Sat=6
    val totalDays = ym.lengthOfMonth()

    LazyColumn(
        modifier = modifier
            .fillMaxSize()
            .background(ClearBalanceColors.Surface),
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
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
                                imageVector = Icons.Outlined.CalendarMonth,
                                contentDescription = null,
                                tint = ClearBalanceColors.Primary,
                                modifier = Modifier.size(20.dp)
                            )
                            Text(
                                text = "${ym.year}년 ${ym.monthValue}월 지출 달력",
                                fontSize = 16.sp,
                                fontWeight = FontWeight.Bold,
                                color = ClearBalanceColors.OnSurface
                            )
                        }
                        Surface(
                            shape = RoundedCornerShape(999.dp),
                            color = ClearBalanceColors.PrimaryFixed.copy(alpha = 0.4f)
                        ) {
                            Text(
                                text = "지출 ${expenseDaysCount}일 기록",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold,
                                color = ClearBalanceColors.Primary,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 3.dp)
                            )
                        }
                    }

                    Spacer(modifier = Modifier.height(12.dp))
                    Row(modifier = Modifier.fillMaxWidth()) {
                        listOf("일", "월", "화", "수", "목", "금", "토").forEachIndexed { i, dayName ->
                            Text(
                                text = dayName,
                                modifier = Modifier.weight(1f),
                                textAlign = TextAlign.Center,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = if (i == 0) ClearBalanceColors.Secondary else ClearBalanceColors.Outline
                            )
                        }
                    }
                    Spacer(modifier = Modifier.height(6.dp))

                    val cells = firstDayOfWeekOffset + totalDays
                    val rows = (cells + 6) / 7
                    for (r in 0 until rows) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(4.dp)
                        ) {
                            for (c in 0 until 7) {
                                val cellIndex = r * 7 + c
                                val dayNum = cellIndex - firstDayOfWeekOffset + 1
                                if (dayNum in 1..totalDays) {
                                    val dayExpense = byDay[dayNum].orEmpty()
                                        .filter { it.type == TransactionType.EXPENSE.name }
                                        .sumOf { it.amount }
                                    val isSel = dayNum == selectedDay
                                    Surface(
                                        modifier = Modifier
                                            .weight(1f)
                                            .height(48.dp)
                                            .clickable { selectedDay = dayNum },
                                        shape = RoundedCornerShape(12.dp),
                                        color = if (isSel) ClearBalanceColors.Primary else Color.Transparent
                                    ) {
                                        Column(
                                            modifier = Modifier.padding(vertical = 4.dp),
                                            horizontalAlignment = Alignment.CenterHorizontally,
                                            verticalArrangement = Arrangement.SpaceBetween
                                        ) {
                                            Text(
                                                text = "$dayNum",
                                                fontSize = 11.sp,
                                                fontWeight = if (isSel) FontWeight.Bold else FontWeight.Normal,
                                                color = if (isSel) Color.White else ClearBalanceColors.OnSurface
                                            )
                                            if (dayExpense > 0L) {
                                                Text(
                                                    text = "-${formatCompactAmount(dayExpense)}",
                                                    fontSize = 9.sp,
                                                    fontWeight = FontWeight.Bold,
                                                    color = if (isSel) Color.White else ClearBalanceColors.Secondary,
                                                    maxLines = 1
                                                )
                                                Box(
                                                    modifier = Modifier
                                                        .size(5.dp)
                                                        .background(
                                                            if (isSel) Color.White else ClearBalanceColors.Secondary,
                                                            CircleShape
                                                        )
                                                )
                                            } else {
                                                Spacer(modifier = Modifier.height(10.dp))
                                            }
                                        }
                                    }
                                } else {
                                    Box(modifier = Modifier.weight(1f).height(48.dp))
                                }
                            }
                        }
                    }
                }
            }
        }

        item {
            val dayItems = byDay[selectedDay].orEmpty()
            val daySum = dayItems.filter { it.type == TransactionType.EXPENSE.name }.sumOf { it.amount }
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
                        Column {
                            Text(
                                text = "${ym.monthValue}월 ${selectedDay}일",
                                fontSize = 16.sp,
                                fontWeight = FontWeight.Bold,
                                color = ClearBalanceColors.OnSurface
                            )
                            Text(
                                text = "선택한 일자의 소비 내역",
                                fontSize = 12.sp,
                                color = ClearBalanceColors.Outline
                            )
                        }
                        Text(
                            text = "-${nf.format(daySum)}원",
                            fontSize = 16.sp,
                            fontWeight = FontWeight.Bold,
                            color = ClearBalanceColors.Secondary
                        )
                    }
                    Spacer(modifier = Modifier.height(8.dp))
                    HorizontalDivider(color = ClearBalanceColors.SurfaceContainer)
                    if (dayItems.isEmpty()) {
                        Text(
                            text = "해당 날짜에는 지출 내역이 없습니다.",
                            fontSize = 12.sp,
                            color = ClearBalanceColors.Outline,
                            modifier = Modifier.padding(vertical = 16.dp)
                        )
                    } else {
                        dayItems.forEachIndexed { idx, tx ->
                            TransactionRow(
                                transaction = tx,
                                onClick = { onTransactionClick(tx) },
                                useSecondaryAmountColor = true
                            )
                            if (idx < dayItems.lastIndex) {
                                HorizontalDivider(color = ClearBalanceColors.SurfaceContainer)
                            }
                        }
                    }
                }
            }
        }
    }
}

private fun formatCompactAmount(amt: Long): String {
    return if (amt >= 10_000L) {
        val man = amt / 10_000.0
        if (man % 1.0 == 0.0) "${man.toInt()}만" else String.format(Locale.KOREA, "%.1f만", man)
    } else {
        val cheon = amt / 1_000.0
        if (cheon % 1.0 == 0.0) "${cheon.toInt()}천" else String.format(Locale.KOREA, "%.1f천", cheon)
    }
}
