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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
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

private val modalTimeFormatter = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm")

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun CategoryEditBottomSheet(
    transaction: TransactionEntity,
    onSave: (category: TransactionCategory, memo: String) -> Unit,
    onDismiss: () -> Unit
) {
    var selectedCategory by remember(transaction.id) {
        mutableStateOf(TransactionCategory.fromNameOrDefault(transaction.category))
    }
    var memoText by remember(transaction.id) { mutableStateOf(transaction.memo) }

    val isIncome = transaction.type == TransactionType.INCOME.name
    val formattedAmount = NumberFormat.getNumberInstance(Locale.KOREA).format(transaction.amount)
    val formattedDateTime = Instant.ofEpochMilli(transaction.timestampMillis)
        .atZone(ZoneId.systemDefault())
        .format(modalTimeFormatter)

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = ClearBalanceColors.SurfaceContainerLowest,
        shape = RoundedCornerShape(topStart = 24.dp, topEnd = 24.dp)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 20.dp)
                .padding(bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            Text(
                text = "지출 상세 & 카테고리 수정",
                fontSize = 16.sp,
                fontWeight = FontWeight.Bold,
                color = ClearBalanceColors.OnSurface
            )

            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(ClearBalanceColors.SurfaceContainerLow, RoundedCornerShape(16.dp))
                    .padding(14.dp),
                contentAlignment = Alignment.Center
            ) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(
                        text = transaction.title,
                        fontSize = 16.sp,
                        fontWeight = FontWeight.Bold,
                        color = ClearBalanceColors.OnSurface
                    )
                    Spacer(modifier = Modifier.height(2.dp))
                    Text(
                        text = if (isIncome) "+${formattedAmount}원" else "-${formattedAmount}원",
                        fontSize = 24.sp,
                        fontWeight = FontWeight.Bold,
                        color = if (isIncome) ClearBalanceColors.Primary else ClearBalanceColors.Secondary
                    )
                    Spacer(modifier = Modifier.height(4.dp))
                    Text(
                        text = "$formattedDateTime · ${selectedCategory.displayName}",
                        fontSize = 12.sp,
                        color = ClearBalanceColors.Outline
                    )
                }
            }

            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    text = "카테고리 선택",
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Bold,
                    color = ClearBalanceColors.OnSurface
                )
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    TransactionCategory.entries.forEach { cat ->
                        val active = cat == selectedCategory
                        Surface(
                            onClick = { selectedCategory = cat },
                            shape = RoundedCornerShape(999.dp),
                            color = if (active) ClearBalanceColors.Primary else ClearBalanceColors.SurfaceContainer,
                            border = if (active) null else BorderStroke(1.dp, ClearBalanceColors.SurfaceContainer)
                        ) {
                            Text(
                                text = cat.displayName,
                                fontSize = 12.sp,
                                fontWeight = if (active) FontWeight.Bold else FontWeight.Medium,
                                color = if (active) Color.White else ClearBalanceColors.OnSurface,
                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp)
                            )
                        }
                    }
                }
            }

            OutlinedTextField(
                value = memoText,
                onValueChange = { memoText = it },
                label = { Text("지출 메모", fontSize = 12.sp) },
                placeholder = { Text("예: 직장 동료 점심 더치페이", fontSize = 12.sp) },
                maxLines = 3,
                modifier = Modifier.fillMaxWidth()
            )

            HorizontalDivider(color = ClearBalanceColors.SurfaceContainer)

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Button(
                    onClick = onDismiss,
                    modifier = Modifier.weight(1f),
                    shape = RoundedCornerShape(12.dp),
                    colors = ButtonDefaults.buttonColors(
                        containerColor = ClearBalanceColors.SurfaceContainer,
                        contentColor = ClearBalanceColors.OnSurfaceVariant
                    )
                ) {
                    Text("닫기", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                }
                Button(
                    onClick = { onSave(selectedCategory, memoText.trim()) },
                    modifier = Modifier.weight(2f),
                    shape = RoundedCornerShape(12.dp),
                    colors = ButtonDefaults.buttonColors(
                        containerColor = ClearBalanceColors.Primary,
                        contentColor = Color.White
                    )
                ) {
                    Text("저장", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                }
            }
        }
    }
}
