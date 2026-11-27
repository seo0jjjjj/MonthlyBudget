package com.monthlybudget.app.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.outlined.AccountBalance
import androidx.compose.material.icons.outlined.ArrowDownward
import androidx.compose.material.icons.outlined.ArrowUpward
import androidx.compose.material.icons.outlined.ReceiptLong
import androidx.compose.material.icons.outlined.Tune
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.monthlybudget.app.data.local.TransactionEntity
import com.monthlybudget.app.ui.LedgerUiState
import com.monthlybudget.app.ui.components.SpendingRatioGauge
import com.monthlybudget.app.ui.components.TransactionRow
import com.monthlybudget.app.ui.theme.ClearBalanceColors
import java.text.NumberFormat
import java.util.Locale
import kotlin.math.roundToInt

@Composable
fun DashboardScreen(
    uiState: LedgerUiState,
    pendingTransactions: List<TransactionEntity>,
    notificationAccessEnabled: Boolean,
    onRequestNotificationAccess: () -> Unit,
    onOpenPendingRegister: () -> Unit,
    onTransactionClick: (TransactionEntity) -> Unit,
    onSeeAllHistoryClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    val nf = NumberFormat.getNumberInstance(Locale.KOREA)
    val income = uiState.selectedMonthIncome
    val expense = uiState.selectedMonthExpense
    val balance = income - expense
    val hasIncome = income > 0L
    val ratioPercent = if (hasIncome) {
        ((expense.toDouble() / income.toDouble()) * 100.0).roundToInt()
    } else {
        0
    }
    val isOverBudget = hasIncome && expense >= income

    LazyColumn(
        modifier = modifier
            .fillMaxSize()
            .background(ClearBalanceColors.Surface),
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        // 1a. Notification Access Permission Card ('카카오뱅크 자동 입력 켜기') when disabled
        if (!notificationAccessEnabled) {
            item {
                Surface(
                    onClick = onRequestNotificationAccess,
                    shape = RoundedCornerShape(16.dp),
                    color = ClearBalanceColors.SurfaceContainerLowest,
                    border = BorderStroke(1.dp, ClearBalanceColors.Primary.copy(alpha = 0.35f))
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Box(
                            modifier = Modifier
                                .size(36.dp)
                                .background(ClearBalanceColors.KakaoYellow, CircleShape),
                            contentAlignment = Alignment.Center
                        ) {
                            Text(
                                text = "B",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold,
                                color = ClearBalanceColors.KakaoInk
                            )
                        }
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "카카오뱅크 자동 입력 켜기",
                                fontSize = 13.sp,
                                fontWeight = FontWeight.Bold,
                                color = ClearBalanceColors.OnSurface,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                            Text(
                                text = "알림 접근을 허용하면 입출금 알림이 자동 감지됩니다",
                                fontSize = 11.sp,
                                color = ClearBalanceColors.OnSurfaceVariant,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                        Surface(
                            onClick = onRequestNotificationAccess,
                            shape = RoundedCornerShape(12.dp),
                            color = ClearBalanceColors.Primary
                        ) {
                            Text(
                                text = "설정 열기",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold,
                                color = Color.White,
                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp)
                            )
                        }
                    }
                }
            }
        }

        // 1b. Reused '새 결제 감지' Banner with Pending Count & '등록하기' button
        if (pendingTransactions.isNotEmpty()) {
            val firstPending = pendingTransactions.first()
            val pendingCount = pendingTransactions.size
            val confirmNeededCount = pendingTransactions.count { it.needsConfirmation || it.amount <= 0L }
            item {
                Surface(
                    onClick = onOpenPendingRegister,
                    shape = RoundedCornerShape(16.dp),
                    border = BorderStroke(1.dp, ClearBalanceColors.Amber300),
                    color = Color.Transparent
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .background(
                                Brush.horizontalGradient(
                                    colors = listOf(ClearBalanceColors.Amber50, ClearBalanceColors.Emerald50)
                                )
                            )
                            .padding(12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Box(
                            modifier = Modifier
                                .size(36.dp)
                                .background(ClearBalanceColors.KakaoYellow, CircleShape),
                            contentAlignment = Alignment.Center
                        ) {
                            Text(
                                text = "B",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold,
                                color = ClearBalanceColors.KakaoInk
                            )
                        }
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "새 결제 ${pendingCount}건 감지됨" +
                                    if (confirmNeededCount > 0) " (확인 필요 ${confirmNeededCount}건)" else "",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold,
                                color = ClearBalanceColors.OnSurface,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                            Text(
                                text = if (pendingCount > 1) {
                                    "${firstPending.title} 외 ${pendingCount - 1}건 · 등록 대기"
                                } else {
                                    "${firstPending.title} · 등록 대기"
                                },
                                fontSize = 12.sp,
                                color = ClearBalanceColors.OnSurfaceVariant,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                        Surface(
                            onClick = onOpenPendingRegister,
                            shape = RoundedCornerShape(12.dp),
                            color = ClearBalanceColors.Primary
                        ) {
                            Text(
                                text = "등록하기",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold,
                                color = Color.White,
                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp)
                            )
                        }
                    }
                }
            }
        }

        // 2. Centerpiece Donut Chart Card (matches Stitch Donut Card)
        item {
            Surface(
                shape = RoundedCornerShape(16.dp),
                color = ClearBalanceColors.SurfaceContainerLowest,
                border = BorderStroke(1.dp, ClearBalanceColors.SurfaceContainer)
            ) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(20.dp),
                    horizontalAlignment = Alignment.CenterHorizontally
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = "${uiState.selectedYearMonth.monthValue}월 지출 현황",
                            fontSize = 16.sp,
                            fontWeight = FontWeight.Bold,
                            color = ClearBalanceColors.OnSurface
                        )
                        if (hasIncome) {
                            Surface(
                                shape = RoundedCornerShape(999.dp),
                                color = if (isOverBudget) ClearBalanceColors.Secondary else ClearBalanceColors.Primary
                            ) {
                                Text(
                                    text = "수입 대비 $ratioPercent%",
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = Color.White,
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 3.dp)
                                )
                            }
                        }
                    }

                    Spacer(modifier = Modifier.height(6.dp))

                    SpendingRatioGauge(
                        totalExpense = expense,
                        totalIncome = income
                    )

                    Spacer(modifier = Modifier.height(8.dp))
                    HorizontalDivider(color = ClearBalanceColors.SurfaceContainer)
                    Spacer(modifier = Modifier.height(10.dp))

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = buildAnnotatedString {
                                append("남은 자금 ")
                                withStyle(
                                    SpanStyle(
                                        fontWeight = FontWeight.Bold,
                                        color = if (balance < 0) ClearBalanceColors.Secondary else ClearBalanceColors.Primary
                                    )
                                ) {
                                    append("${if (balance < 0) "-" else ""}${nf.format(kotlin.math.abs(balance))}원")
                                }
                            },
                            fontSize = 12.sp,
                            color = ClearBalanceColors.OnSurfaceVariant
                        )
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp)
                        ) {
                            Text(
                                text = if (hasIncome) "수입 ${nf.format(income)}원" else "수입 미등록",
                                fontSize = 12.sp,
                                color = ClearBalanceColors.Outline
                            )
                            Icon(
                                imageVector = Icons.Outlined.Tune,
                                contentDescription = null,
                                tint = ClearBalanceColors.Outline,
                                modifier = Modifier.size(13.dp)
                            )
                        }
                    }
                }
            }
        }

        // 3. Bento Stats Card (matches Stitch Bento Stats Card)
        item {
            Surface(
                shape = RoundedCornerShape(16.dp),
                color = ClearBalanceColors.SurfaceContainerLowest,
                border = BorderStroke(1.dp, ClearBalanceColors.SurfaceContainer)
            ) {
                Column(
                    modifier = Modifier.padding(14.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = ClearBalanceColors.SurfaceContainerLow
                    ) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(12.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(4.dp)
                                ) {
                                    Icon(
                                        imageVector = Icons.Outlined.AccountBalance,
                                        contentDescription = null,
                                        tint = ClearBalanceColors.Primary,
                                        modifier = Modifier.size(15.dp)
                                    )
                                    Text(
                                        text = "남은 자금 (여유금)",
                                        fontSize = 12.sp,
                                        color = ClearBalanceColors.OnSurfaceVariant
                                    )
                                }
                                Spacer(modifier = Modifier.height(2.dp))
                                Text(
                                    text = buildAnnotatedString {
                                        withStyle(
                                            SpanStyle(
                                                fontSize = 20.sp,
                                                fontWeight = FontWeight.Bold,
                                                color = if (balance < 0) ClearBalanceColors.Secondary else ClearBalanceColors.Primary
                                            )
                                        ) {
                                            append("${if (balance >= 0) "+" else "-"}${nf.format(kotlin.math.abs(balance))}")
                                        }
                                        withStyle(
                                            SpanStyle(
                                                fontSize = 12.sp,
                                                fontWeight = FontWeight.Normal,
                                                color = ClearBalanceColors.OnSurface
                                            )
                                        ) {
                                            append("원")
                                        }
                                    }
                                )
                            }
                            Surface(
                                shape = RoundedCornerShape(999.dp),
                                color = if (isOverBudget) ClearBalanceColors.Rose50 else ClearBalanceColors.PrimaryFixed.copy(alpha = 0.4f)
                            ) {
                                Text(
                                    text = when {
                                        !hasIncome -> "지출 기록"
                                        isOverBudget -> "초과 지출"
                                        else -> "안정 권역"
                                    },
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = if (isOverBudget) ClearBalanceColors.Secondary else ClearBalanceColors.Primary,
                                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp)
                                )
                            }
                        }
                    }

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Surface(
                            modifier = Modifier.weight(1f),
                            shape = RoundedCornerShape(12.dp),
                            color = ClearBalanceColors.SurfaceContainerLow.copy(alpha = 0.6f),
                            border = BorderStroke(1.dp, ClearBalanceColors.SurfaceContainer)
                        ) {
                            Column(modifier = Modifier.padding(10.dp)) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(4.dp)
                                ) {
                                    Icon(
                                        imageVector = Icons.Outlined.ArrowDownward,
                                        contentDescription = null,
                                        tint = ClearBalanceColors.Primary,
                                        modifier = Modifier.size(14.dp)
                                    )
                                    Text(
                                        text = "이번 달 수입",
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        color = ClearBalanceColors.OnSurfaceVariant
                                    )
                                }
                                Spacer(modifier = Modifier.height(4.dp))
                                Text(
                                    text = "${nf.format(income)}원",
                                    fontSize = 16.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = ClearBalanceColors.OnSurface
                                )
                            }
                        }

                        Surface(
                            modifier = Modifier.weight(1f),
                            shape = RoundedCornerShape(12.dp),
                            color = ClearBalanceColors.SurfaceContainerLow.copy(alpha = 0.6f),
                            border = BorderStroke(1.dp, ClearBalanceColors.SurfaceContainer)
                        ) {
                            Column(modifier = Modifier.padding(10.dp)) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(4.dp)
                                ) {
                                    Icon(
                                        imageVector = Icons.Outlined.ArrowUpward,
                                        contentDescription = null,
                                        tint = ClearBalanceColors.Secondary,
                                        modifier = Modifier.size(14.dp)
                                    )
                                    Text(
                                        text = "총 지출",
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        color = ClearBalanceColors.OnSurfaceVariant
                                    )
                                }
                                Spacer(modifier = Modifier.height(4.dp))
                                Text(
                                    text = "${nf.format(expense)}원",
                                    fontSize = 16.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = ClearBalanceColors.OnSurface
                                )
                            }
                        }
                    }
                }
            }
        }

        // 4. Recent Transactions List Card (matches #homeRecentList)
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
                                imageVector = Icons.Outlined.ReceiptLong,
                                contentDescription = null,
                                tint = ClearBalanceColors.Primary,
                                modifier = Modifier.size(18.dp)
                            )
                            Text(
                                text = "최근 결제 내역",
                                fontSize = 16.sp,
                                fontWeight = FontWeight.Bold,
                                color = ClearBalanceColors.OnSurface
                            )
                        }
                        Row(
                            modifier = Modifier.clickable(onClick = onSeeAllHistoryClick),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                text = "자세히보기",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold,
                                color = ClearBalanceColors.Primary
                            )
                            Icon(
                                imageVector = Icons.AutoMirrored.Outlined.KeyboardArrowRight,
                                contentDescription = null,
                                tint = ClearBalanceColors.Primary,
                                modifier = Modifier.size(16.dp)
                            )
                        }
                    }

                    Spacer(modifier = Modifier.height(8.dp))

                    if (uiState.selectedMonthTransactions.isEmpty()) {
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(vertical = 24.dp),
                            contentAlignment = Alignment.Center
                        ) {
                            Text(
                                text = "이번 달 기록된 거래가 없습니다.",
                                fontSize = 13.sp,
                                color = ClearBalanceColors.Outline
                            )
                        }
                    } else {
                        val recent = uiState.selectedMonthTransactions.take(4)
                        recent.forEachIndexed { idx, tx ->
                            TransactionRow(
                                transaction = tx,
                                onClick = { onTransactionClick(tx) }
                            )
                            if (idx < recent.lastIndex) {
                                HorizontalDivider(color = ClearBalanceColors.SurfaceContainer)
                            }
                        }
                    }
                }
            }
        }
    }
}
