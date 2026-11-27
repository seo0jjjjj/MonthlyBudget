package com.monthlybudget.app.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.AccountBalanceWallet
import androidx.compose.material.icons.outlined.ChatBubbleOutline
import androidx.compose.material.icons.outlined.DirectionsBus
import androidx.compose.material.icons.outlined.LocalCafe
import androidx.compose.material.icons.outlined.LocalConvenienceStore
import androidx.compose.material.icons.outlined.LocalHospital
import androidx.compose.material.icons.outlined.ReceiptLong
import androidx.compose.material.icons.outlined.Restaurant
import androidx.compose.material.icons.outlined.ShoppingBag
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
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

private val dateTimeFormatter = DateTimeFormatter.ofPattern("MM-dd HH:mm")

@Composable
fun TransactionRow(
    transaction: TransactionEntity,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    useSecondaryAmountColor: Boolean = false
) {
    val category = TransactionCategory.fromNameOrDefault(transaction.category)
    val isIncome = transaction.type == TransactionType.INCOME.name
    val formattedAmount = NumberFormat.getNumberInstance(Locale.KOREA).format(transaction.amount)
    val formattedTime = Instant.ofEpochMilli(transaction.timestampMillis)
        .atZone(ZoneId.systemDefault())
        .format(dateTimeFormatter)

    Row(
        modifier = modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .padding(vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Surface(
            modifier = Modifier.size(36.dp),
            shape = RoundedCornerShape(12.dp),
            color = ClearBalanceColors.SurfaceContainerLow,
            border = BorderStroke(1.dp, ClearBalanceColors.SurfaceContainer)
        ) {
            Box(contentAlignment = Alignment.Center) {
                Icon(
                    imageVector = categoryIcon(category),
                    contentDescription = category.displayName,
                    tint = categoryTint(category),
                    modifier = Modifier.size(16.dp)
                )
            }
        }

        Spacer(modifier = Modifier.width(10.dp))

        Column(
            modifier = Modifier.weight(1f),
            verticalArrangement = Arrangement.spacedBy(2.dp)
        ) {
            Text(
                text = transaction.title,
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold,
                color = ClearBalanceColors.OnSurface,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
            Text(
                text = "$formattedTime · ${category.displayName}",
                fontSize = 11.sp,
                color = ClearBalanceColors.OnSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
            if (transaction.memo.isNotBlank()) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    Icon(
                        imageVector = Icons.Outlined.ChatBubbleOutline,
                        contentDescription = null,
                        tint = ClearBalanceColors.Slate400,
                        modifier = Modifier.size(12.dp)
                    )
                    Text(
                        text = transaction.memo,
                        fontSize = 11.sp,
                        color = ClearBalanceColors.Slate400,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }
        }

        Spacer(modifier = Modifier.width(8.dp))

        Text(
            text = if (isIncome) "+${formattedAmount}원" else "-${formattedAmount}원",
            fontSize = 12.sp,
            fontWeight = FontWeight.Bold,
            color = when {
                isIncome -> ClearBalanceColors.Primary
                useSecondaryAmountColor -> ClearBalanceColors.Secondary
                else -> ClearBalanceColors.OnSurface
            }
        )
    }
}

fun categoryIcon(category: TransactionCategory): ImageVector {
    return when (category) {
        TransactionCategory.FOOD -> Icons.Outlined.Restaurant
        TransactionCategory.CAFE -> Icons.Outlined.LocalCafe
        TransactionCategory.CONVENIENCE -> Icons.Outlined.LocalConvenienceStore
        TransactionCategory.SHOPPING -> Icons.Outlined.ShoppingBag
        TransactionCategory.TRANSPORT -> Icons.Outlined.DirectionsBus
        TransactionCategory.HEALTH -> Icons.Outlined.LocalHospital
        TransactionCategory.SALARY -> Icons.Outlined.AccountBalanceWallet
        TransactionCategory.OTHER -> Icons.Outlined.ReceiptLong
    }
}

fun categoryTint(category: TransactionCategory): Color {
    return when (category) {
        TransactionCategory.FOOD -> ClearBalanceColors.Primary
        TransactionCategory.CAFE -> Color(0xFFD97706)
        TransactionCategory.CONVENIENCE -> Color(0xFF2563EB)
        TransactionCategory.SHOPPING -> Color(0xFF9333EA)
        TransactionCategory.TRANSPORT -> Color(0xFF0284C7)
        TransactionCategory.HEALTH -> ClearBalanceColors.Secondary
        TransactionCategory.SALARY -> ClearBalanceColors.PrimaryContainer
        TransactionCategory.OTHER -> ClearBalanceColors.OnSurfaceVariant
    }
}
