package com.monthlybudget.app.data.local

import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey

@Entity(
    tableName = "transactions",
    indices = [
        Index(value = ["dedupKey"], unique = true),
        Index(value = ["timestampMillis"]),
        Index(value = ["status"])
    ]
)
data class TransactionEntity(
    @PrimaryKey(autoGenerate = true)
    val id: Long = 0L,
    val title: String,
    val amount: Long,
    val type: String,
    val category: String,
    val timestampMillis: Long,
    val source: String,
    val dedupKey: String,
    val memo: String = "",
    val rawMessage: String = "",
    val status: String = TransactionStatus.REGISTERED.name,
    val needsConfirmation: Boolean = false
)
