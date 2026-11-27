package com.monthlybudget.app.data.local

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import kotlinx.coroutines.flow.Flow

@Dao
interface TransactionDao {

    @Query("SELECT * FROM transactions WHERE status = 'REGISTERED' ORDER BY timestampMillis DESC, id DESC")
    fun observeRegistered(): Flow<List<TransactionEntity>>

    @Query("SELECT * FROM transactions WHERE status = 'PENDING' ORDER BY timestampMillis DESC, id DESC")
    fun observePending(): Flow<List<TransactionEntity>>

    @Query("SELECT * FROM transactions WHERE status IN ('REGISTERED', 'PENDING') ORDER BY timestampMillis DESC, id DESC")
    suspend fun getRegisteredAndPending(): List<TransactionEntity>

    @Query("SELECT COUNT(*) FROM transactions")
    suspend fun count(): Int

    @Query("SELECT EXISTS(SELECT 1 FROM transactions WHERE dedupKey = :dedupKey)")
    suspend fun existsByDedupKey(dedupKey: String): Boolean

    @Insert(onConflict = OnConflictStrategy.IGNORE)
    suspend fun insertIgnore(entity: TransactionEntity): Long

    @Insert(onConflict = OnConflictStrategy.IGNORE)
    suspend fun insertAllIgnore(entities: List<TransactionEntity>)

    @Query("UPDATE transactions SET category = :newCategory, memo = :newMemo WHERE id = :transactionId")
    suspend fun updateCategoryAndMemo(transactionId: Long, newCategory: String, newMemo: String)

    @Query(
        """
        UPDATE transactions
        SET title = :title,
            amount = :amount,
            type = :type,
            category = :category,
            memo = :memo,
            status = 'REGISTERED',
            needsConfirmation = 0
        WHERE id = :transactionId
        """
    )
    suspend fun markRegistered(
        transactionId: Long,
        title: String,
        amount: Long,
        type: String,
        category: String,
        memo: String
    )

    @Query("UPDATE transactions SET status = 'EXCLUDED' WHERE id = :transactionId")
    suspend fun markExcluded(transactionId: Long)

    @Query("DELETE FROM transactions WHERE id = :transactionId")
    suspend fun deleteById(transactionId: Long)
}
