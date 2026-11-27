package com.monthlybudget.app.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import com.monthlybudget.app.data.local.TransactionCategory
import com.monthlybudget.app.data.local.TransactionType
import com.monthlybudget.app.ui.theme.ClearBalanceColors

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun AddTransactionDialog(
    onConfirm: (title: String, amount: Long, type: TransactionType, category: TransactionCategory) -> Unit,
    onDismiss: () -> Unit
) {
    var type by remember { mutableStateOf(TransactionType.EXPENSE) }
    var title by remember { mutableStateOf("") }
    var amountText by remember { mutableStateOf("") }
    var selectedCategory by remember { mutableStateOf(TransactionCategory.FOOD) }

    Dialog(onDismissRequest = onDismiss) {
        Surface(
            shape = RoundedCornerShape(20.dp),
            color = ClearBalanceColors.SurfaceContainerLowest,
            border = BorderStroke(1.dp, ClearBalanceColors.SurfaceContainer)
        ) {
            Column(modifier = Modifier.padding(20.dp)) {
                Text(
                    text = "거래 내역 추가",
                    fontSize = 18.sp,
                    fontWeight = FontWeight.Bold,
                    color = ClearBalanceColors.OnSurface
                )
                Spacer(modifier = Modifier.height(14.dp))

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf(
                        TransactionType.EXPENSE to "지출",
                        TransactionType.INCOME to "수입"
                    ).forEach { (option, label) ->
                        val active = type == option
                        Surface(
                            onClick = {
                                type = option
                                selectedCategory = if (option == TransactionType.INCOME) {
                                    TransactionCategory.SALARY
                                } else {
                                    TransactionCategory.FOOD
                                }
                            },
                            modifier = Modifier.weight(1f),
                            shape = RoundedCornerShape(8.dp),
                            color = if (active) ClearBalanceColors.OnSurface else ClearBalanceColors.SurfaceContainerLow
                        ) {
                            Text(
                                text = label,
                                fontSize = 13.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = if (active) Color.White else ClearBalanceColors.OnSurface,
                                modifier = Modifier.padding(vertical = 10.dp, horizontal = 12.dp)
                            )
                        }
                    }
                }

                Spacer(modifier = Modifier.height(12.dp))
                OutlinedTextField(
                    value = title,
                    onValueChange = { title = it },
                    label = { Text("내용 (예: 스타벅스, 월급)") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )

                Spacer(modifier = Modifier.height(10.dp))
                OutlinedTextField(
                    value = amountText,
                    onValueChange = { input -> amountText = input.filter { it.isDigit() } },
                    label = { Text("금액 (원)") },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    modifier = Modifier.fillMaxWidth()
                )

                Spacer(modifier = Modifier.height(12.dp))
                Text(
                    text = "카테고리",
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = ClearBalanceColors.OnSurfaceVariant
                )
                Spacer(modifier = Modifier.height(8.dp))
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    val categories = if (type == TransactionType.INCOME) {
                        TransactionCategory.incomeCategories
                    } else {
                        TransactionCategory.expenseCategories
                    }
                    categories.forEach { category ->
                        val active = category == selectedCategory
                        Surface(
                            onClick = { selectedCategory = category },
                            shape = RoundedCornerShape(999.dp),
                            color = if (active) ClearBalanceColors.Primary else ClearBalanceColors.SurfaceContainerLow
                        ) {
                            Text(
                                text = category.displayName,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = if (active) Color.White else ClearBalanceColors.OnSurface,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
                            )
                        }
                    }
                }

                Spacer(modifier = Modifier.height(18.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.End
                ) {
                    TextButton(onClick = onDismiss) {
                        Text("취소", color = ClearBalanceColors.OnSurfaceVariant)
                    }
                    Button(
                        onClick = {
                            val amount = amountText.toLongOrNull() ?: 0L
                            if (amount > 0L) {
                                onConfirm(title, amount, type, selectedCategory)
                            }
                        },
                        colors = ButtonDefaults.buttonColors(
                            containerColor = ClearBalanceColors.OnSurface
                        ),
                        shape = RoundedCornerShape(8.dp)
                    ) {
                        Text("저장")
                    }
                }
            }
        }
    }
}
