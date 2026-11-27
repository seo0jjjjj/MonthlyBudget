package com.monthlybudget.app.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.AddTask
import androidx.compose.material.icons.outlined.DeleteOutline
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.monthlybudget.app.data.local.TransactionCategory
import com.monthlybudget.app.data.local.TransactionEntity
import com.monthlybudget.app.data.local.TransactionType
import com.monthlybudget.app.ui.theme.ClearBalanceColors
import java.text.NumberFormat
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

private val pendingTimeFormatter = DateTimeFormatter.ofPattern("MM-dd HH:mm")

private data class PendingDraft(
    val title: String,
    val amountText: String,
    val type: TransactionType,
    val category: TransactionCategory,
    val confirmed: Boolean
)

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun PendingDetectionBottomSheet(
    pendingTransactions: List<TransactionEntity>,
    onRegisterItem: (
        transactionId: Long,
        title: String,
        amount: Long,
        type: TransactionType,
        category: TransactionCategory,
        memo: String
    ) -> Unit,
    onExcludeItem: (transactionId: Long) -> Unit,
    onDismiss: () -> Unit
) {
    val nf = NumberFormat.getNumberInstance(Locale.KOREA)
    val drafts = remember(pendingTransactions.map { it.id }) {
        mutableStateMapOf<Long, PendingDraft>().apply {
            pendingTransactions.forEach { tx ->
                val initialType = runCatching { TransactionType.valueOf(tx.type) }
                    .getOrDefault(TransactionType.EXPENSE)
                put(
                    tx.id,
                    PendingDraft(
                        title = tx.title,
                        amountText = if (tx.amount > 0L) tx.amount.toString() else "",
                        type = initialType,
                        category = TransactionCategory.fromNameOrDefault(tx.category),
                        confirmed = !tx.needsConfirmation && tx.amount > 0L
                    )
                )
            }
        }
    }

    val validDrafts = pendingTransactions.mapNotNull { tx ->
        val d = drafts[tx.id] ?: return@mapNotNull null
        val amt = d.amountText.toLongOrNull() ?: 0L
        if (d.confirmed && amt > 0L) tx to d else null
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = ClearBalanceColors.SurfaceContainerLowest,
        shape = RoundedCornerShape(topStart = 24.dp, topEnd = 24.dp)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp)
                .padding(bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    Box(
                        modifier = Modifier
                            .size(34.dp)
                            .background(ClearBalanceColors.KakaoYellow, CircleShape),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(
                            text = "B",
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Bold,
                            color = ClearBalanceColors.KakaoInk
                        )
                    }
                    Column {
                        Text(
                            text = "새 결제 감지 · 등록 대기 (${pendingTransactions.size}건)",
                            fontSize = 16.sp,
                            fontWeight = FontWeight.Bold,
                            color = ClearBalanceColors.OnSurface
                        )
                        Text(
                            text = "등록 완료된 내역만 이번 달 합계·그래프에 반영됩니다",
                            fontSize = 11.sp,
                            color = ClearBalanceColors.Outline
                        )
                    }
                }
            }

            if (pendingTransactions.isEmpty()) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(vertical = 28.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Text(
                        text = "등록 대기 중인 알림이 없습니다.",
                        fontSize = 13.sp,
                        color = ClearBalanceColors.Outline
                    )
                }
            } else {
                LazyColumn(
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(max = 420.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    items(pendingTransactions, key = { it.id }) { tx ->
                        val draft = drafts[tx.id] ?: return@items
                        val amountVal = draft.amountText.toLongOrNull() ?: 0L
                        val showConfirmBadge = !draft.confirmed || amountVal <= 0L
                        val timeText = Instant.ofEpochMilli(tx.timestampMillis)
                            .atZone(ZoneId.systemDefault())
                            .format(pendingTimeFormatter)

                        Surface(
                            shape = RoundedCornerShape(16.dp),
                            color = ClearBalanceColors.SurfaceContainerLow,
                            border = BorderStroke(
                                1.dp,
                                if (showConfirmBadge) ClearBalanceColors.Amber300 else ClearBalanceColors.SurfaceContainer
                            )
                        ) {
                            Column(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(12.dp),
                                verticalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Row(
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                                        modifier = Modifier.weight(1f)
                                    ) {
                                        Text(
                                            text = timeText,
                                            fontSize = 11.sp,
                                            color = ClearBalanceColors.Outline
                                        )
                                        if (showConfirmBadge) {
                                            Surface(
                                                shape = RoundedCornerShape(999.dp),
                                                color = ClearBalanceColors.Amber50,
                                                border = BorderStroke(1.dp, ClearBalanceColors.Amber300)
                                            ) {
                                                Row(
                                                    modifier = Modifier.padding(horizontal = 7.dp, vertical = 2.dp),
                                                    verticalAlignment = Alignment.CenterVertically,
                                                    horizontalArrangement = Arrangement.spacedBy(3.dp)
                                                ) {
                                                    Icon(
                                                        imageVector = Icons.Outlined.WarningAmber,
                                                        contentDescription = null,
                                                        tint = ClearBalanceColors.Amber800,
                                                        modifier = Modifier.size(12.dp)
                                                    )
                                                    Text(
                                                        text = "확인 필요",
                                                        fontSize = 10.sp,
                                                        fontWeight = FontWeight.Bold,
                                                        color = ClearBalanceColors.Amber800
                                                    )
                                                }
                                            }
                                        }
                                    }
                                    IconButton(
                                        onClick = { onExcludeItem(tx.id) },
                                        modifier = Modifier.size(32.dp)
                                    ) {
                                        Icon(
                                            imageVector = Icons.Outlined.DeleteOutline,
                                            contentDescription = "제외",
                                            tint = ClearBalanceColors.Secondary,
                                            modifier = Modifier.size(18.dp)
                                        )
                                    }
                                }

                                // Type selector (출금 / 입금)
                                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                    listOf(
                                        TransactionType.EXPENSE to "출금/지출",
                                        TransactionType.INCOME to "입금/수입"
                                    ).forEach { (option, label) ->
                                        val active = draft.type == option
                                        Surface(
                                            onClick = {
                                                val nextCat = if (option == TransactionType.INCOME) {
                                                    TransactionCategory.SALARY
                                                } else if (draft.category == TransactionCategory.SALARY) {
                                                    TransactionCategory.OTHER
                                                } else {
                                                    draft.category
                                                }
                                                drafts[tx.id] = draft.copy(
                                                    type = option,
                                                    category = nextCat,
                                                    confirmed = true
                                                )
                                            },
                                            shape = RoundedCornerShape(8.dp),
                                            color = when {
                                                active && option == TransactionType.EXPENSE -> ClearBalanceColors.Secondary
                                                active && option == TransactionType.INCOME -> ClearBalanceColors.Primary
                                                else -> ClearBalanceColors.SurfaceContainerLowest
                                            },
                                            border = if (active) null else BorderStroke(1.dp, ClearBalanceColors.SurfaceContainer)
                                        ) {
                                            Text(
                                                text = label,
                                                fontSize = 11.sp,
                                                fontWeight = FontWeight.Bold,
                                                color = if (active) Color.White else ClearBalanceColors.OnSurfaceVariant,
                                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp)
                                            )
                                        }
                                    }
                                }

                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                                ) {
                                    OutlinedTextField(
                                        value = draft.title,
                                        onValueChange = { v ->
                                            drafts[tx.id] = draft.copy(title = v)
                                        },
                                        label = { Text("거래처", fontSize = 11.sp) },
                                        singleLine = true,
                                        modifier = Modifier.weight(1.1f)
                                    )
                                    OutlinedTextField(
                                        value = draft.amountText,
                                        onValueChange = { input ->
                                            val digits = input.filter { it.isDigit() }
                                            drafts[tx.id] = draft.copy(
                                                amountText = digits,
                                                confirmed = (digits.toLongOrNull() ?: 0L) > 0L
                                            )
                                        },
                                        label = { Text("금액(원)", fontSize = 11.sp) },
                                        singleLine = true,
                                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                                        modifier = Modifier.weight(0.9f)
                                    )
                                }

                                val categories = if (draft.type == TransactionType.INCOME) {
                                    TransactionCategory.incomeCategories
                                } else {
                                    TransactionCategory.expenseCategories
                                }
                                FlowRow(
                                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                                    verticalArrangement = Arrangement.spacedBy(6.dp)
                                ) {
                                    categories.forEach { cat ->
                                        val selected = draft.category == cat
                                        Surface(
                                            onClick = { drafts[tx.id] = draft.copy(category = cat) },
                                            shape = RoundedCornerShape(999.dp),
                                            color = if (selected) ClearBalanceColors.Primary else ClearBalanceColors.SurfaceContainerLowest,
                                            border = if (selected) null else BorderStroke(1.dp, ClearBalanceColors.SurfaceContainer)
                                        ) {
                                            Text(
                                                text = cat.displayName,
                                                fontSize = 11.sp,
                                                fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
                                                color = if (selected) Color.White else ClearBalanceColors.OnSurface,
                                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp)
                                            )
                                        }
                                    }
                                }

                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                                ) {
                                    OutlinedButton(
                                        onClick = { onExcludeItem(tx.id) },
                                        shape = RoundedCornerShape(10.dp),
                                        modifier = Modifier.weight(1f)
                                    ) {
                                        Text("제외", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                                    }
                                    Button(
                                        onClick = {
                                            onRegisterItem(
                                                tx.id,
                                                draft.title,
                                                amountVal,
                                                draft.type,
                                                draft.category,
                                                tx.memo
                                            )
                                        },
                                        enabled = !showConfirmBadge && amountVal > 0L,
                                        shape = RoundedCornerShape(10.dp),
                                        colors = ButtonDefaults.buttonColors(
                                            containerColor = ClearBalanceColors.Primary,
                                            contentColor = Color.White
                                        ),
                                        modifier = Modifier.weight(1.5f)
                                    ) {
                                        Text(
                                            text = if (amountVal > 0L) "${nf.format(amountVal)}원 등록" else "금액 입력 필요",
                                            fontSize = 12.sp,
                                            fontWeight = FontWeight.Bold
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }

            HorizontalDivider(color = ClearBalanceColors.SurfaceContainer)

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                OutlinedButton(
                    onClick = onDismiss,
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier.weight(1f)
                ) {
                    Text("닫기", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                }
                Button(
                    onClick = {
                        validDrafts.forEach { (tx, draft) ->
                            val amt = draft.amountText.toLongOrNull() ?: 0L
                            if (amt > 0L) {
                                onRegisterItem(
                                    tx.id,
                                    draft.title,
                                    amt,
                                    draft.type,
                                    draft.category,
                                    tx.memo
                                )
                            }
                        }
                        if (validDrafts.size == pendingTransactions.size) {
                            onDismiss()
                        }
                    },
                    enabled = validDrafts.isNotEmpty(),
                    shape = RoundedCornerShape(12.dp),
                    colors = ButtonDefaults.buttonColors(
                        containerColor = ClearBalanceColors.Primary,
                        contentColor = Color.White
                    ),
                    modifier = Modifier.weight(2f)
                ) {
                    Icon(
                        imageVector = Icons.Outlined.AddTask,
                        contentDescription = null,
                        modifier = Modifier.size(16.dp)
                    )
                    Spacer(modifier = Modifier.width(6.dp))
                    Text(
                        text = "${validDrafts.size}건 일괄 등록",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold
                    )
                }
            }
        }
    }
}
