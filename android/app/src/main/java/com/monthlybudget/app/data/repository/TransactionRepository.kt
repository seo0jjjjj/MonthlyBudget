package com.monthlybudget.app.data.repository

import com.monthlybudget.app.data.excel.ParsedExcelTransaction
import com.monthlybudget.app.data.local.TransactionCategory
import com.monthlybudget.app.data.local.TransactionDao
import com.monthlybudget.app.data.local.TransactionEntity
import com.monthlybudget.app.data.local.TransactionSource
import com.monthlybudget.app.data.local.TransactionStatus
import com.monthlybudget.app.data.local.TransactionType
import kotlinx.coroutines.flow.Flow
import java.time.Instant
import java.time.YearMonth
import java.time.ZoneId
import java.util.UUID
import kotlin.math.abs

data class ExcelImportSummary(
    val totalParsed: Int,
    val importedCount: Int,
    val skippedDuplicateCount: Int
)

class TransactionRepository(
    private val dao: TransactionDao
) {
    fun observeRegistered(): Flow<List<TransactionEntity>> = dao.observeRegistered()

    fun observePending(): Flow<List<TransactionEntity>> = dao.observePending()

    /**
     * Save detected KakaoBank push notification as PENDING in Room.
     * Deduplicates exact notification updates/re-deliveries by dedupKey only,
     * allowing two legitimate payments at the same store for the same amount.
     */
    suspend fun recordPendingNotificationTransaction(entity: TransactionEntity): Boolean {
        if (dao.existsByDedupKey(entity.dedupKey)) return false
        return dao.insertIgnore(
            entity.copy(
                rawMessage = "",
                status = TransactionStatus.PENDING.name
            )
        ) != -1L
    }

    suspend fun registerPendingTransaction(
        transactionId: Long,
        title: String,
        amount: Long,
        type: TransactionType,
        category: TransactionCategory,
        memo: String
    ) {
        if (amount <= 0L) return
        val resolvedCategory = if (type == TransactionType.INCOME && !category.isIncomeDefault && category != TransactionCategory.OTHER) {
            TransactionCategory.SALARY
        } else {
            category
        }
        dao.markRegistered(
            transactionId = transactionId,
            title = title.trim().ifEmpty {
                if (type == TransactionType.INCOME) "카카오뱅크 입금" else "카카오뱅크 출금"
            },
            amount = amount,
            type = type.name,
            category = resolvedCategory.name,
            memo = memo.trim().ifEmpty { "카카오뱅크 자동 승인 등록" }
        )
    }

    suspend fun excludePendingTransaction(transactionId: Long) {
        dao.markExcluded(transactionId)
    }

    /**
     * 1-to-1 cross-source consumption matching between Excel rows and existing (REGISTERED or PENDING)
     * Push/Manual transactions so Push + Excel never double-count while two separate legitimate payments stay intact.
     */
    suspend fun importExcelTransactions(parsedRows: List<ParsedExcelTransaction>): ExcelImportSummary {
        val existing = dao.getRegisteredAndPending()
        val consumedIds = mutableSetOf<Long>()
        val toInsert = mutableListOf<TransactionEntity>()
        var skipped = 0

        for (item in parsedRows) {
            val candidate = item.entity
            val match = existing.firstOrNull { ex ->
                ex.id !in consumedIds && isCrossSourceMatch(ex, candidate, item.hasExplicitTime)
            }
            if (match != null) {
                consumedIds.add(match.id)
                skipped += 1
            } else {
                toInsert.add(candidate)
            }
        }

        if (toInsert.isNotEmpty()) {
            dao.insertAllIgnore(toInsert)
        }

        return ExcelImportSummary(
            totalParsed = parsedRows.size,
            importedCount = toInsert.size,
            skippedDuplicateCount = skipped
        )
    }

    private fun isCrossSourceMatch(
        existing: TransactionEntity,
        candidate: TransactionEntity,
        hasExplicitTime: Boolean
    ): Boolean {
        if (existing.dedupKey == candidate.dedupKey) return true
        if (existing.type != candidate.type || existing.amount != candidate.amount) return false

        if (hasExplicitTime && abs(existing.timestampMillis - candidate.timestampMillis) <= 3 * 60_000L) {
            return true
        }

        val zone = ZoneId.systemDefault()
        val existingDate = Instant.ofEpochMilli(existing.timestampMillis).atZone(zone).toLocalDate()
        val candidateDate = Instant.ofEpochMilli(candidate.timestampMillis).atZone(zone).toLocalDate()
        if (existingDate == candidateDate) {
            val a = normalizeMerchant(existing.title)
            val b = normalizeMerchant(candidate.title)
            if (a.isNotEmpty() && b.isNotEmpty() && (a == b || a.contains(b) || b.contains(a))) {
                return true
            }
        }
        return false
    }

    private fun normalizeMerchant(value: String): String {
        return value
            .lowercase()
            .replace(Regex("""\[[^\]]+]"""), "")
            .replace(Regex("""\(\d+\)"""), "")
            .replace(Regex("""[\s·\-_/]"""), "")
            .trim()
    }

    suspend fun insertManualTransaction(
        title: String,
        amount: Long,
        type: TransactionType,
        category: TransactionCategory,
        memo: String = "",
        timestampMillis: Long = System.currentTimeMillis()
    ) {
        val entity = TransactionEntity(
            title = title.ifBlank { if (type == TransactionType.INCOME) "직접 입력 수입" else "직접 입력 지출" },
            amount = amount,
            type = type.name,
            category = category.name,
            timestampMillis = timestampMillis,
            source = TransactionSource.MANUAL.name,
            dedupKey = "manual_${UUID.randomUUID()}",
            memo = memo,
            rawMessage = "",
            status = TransactionStatus.REGISTERED.name,
            needsConfirmation = false
        )
        dao.insertIgnore(entity)
    }

    suspend fun updateCategoryAndMemo(
        transactionId: Long,
        category: TransactionCategory,
        memo: String
    ) {
        dao.updateCategoryAndMemo(transactionId, category.name, memo)
    }

    suspend fun deleteTransaction(transactionId: Long) {
        dao.deleteById(transactionId)
    }

    suspend fun seedInitialSamplesIfEmpty() {
        if (dao.count() > 0) return
        val now = YearMonth.now()
        val zone = ZoneId.systemDefault()
        fun atDay(monthOffset: Long, day: Int, hour: Int, minute: Int): Long {
            val target = now.plusMonths(monthOffset)
            val clampedDay = day.coerceAtMost(target.lengthOfMonth())
            return target.atDay(clampedDay).atTime(hour, minute).atZone(zone).toInstant().toEpochMilli()
        }

        val samples = listOf(
            TransactionEntity(
                title = "월 급여 입금",
                amount = 4_500_000L,
                type = TransactionType.INCOME.name,
                category = TransactionCategory.SALARY.name,
                timestampMillis = atDay(0, 10, 9, 0),
                source = "KAKAOBANK_PUSH",
                dedupKey = "seed_cur_salary",
                memo = "급여 이체"
            ),
            TransactionEntity(
                title = "순대국밥",
                amount = 10_000L,
                type = TransactionType.EXPENSE.name,
                category = TransactionCategory.FOOD.name,
                timestampMillis = atDay(0, 20, 12, 30),
                source = "KAKAOBANK_PUSH",
                dedupKey = "seed_cur_food_1",
                memo = "직장 동료들과 순대국 점심"
            ),
            TransactionEntity(
                title = "스타벅스 강남역점",
                amount = 5_800L,
                type = TransactionType.EXPENSE.name,
                category = TransactionCategory.CAFE.name,
                timestampMillis = atDay(0, 20, 8, 45),
                source = "KAKAOBANK_PUSH",
                dedupKey = "seed_cur_cafe_1",
                memo = "출근길 아이스 아메리카노"
            ),
            TransactionEntity(
                title = "GS25 서초점",
                amount = 6_500L,
                type = TransactionType.EXPENSE.name,
                category = TransactionCategory.CONVENIENCE.name,
                timestampMillis = atDay(0, 20, 7, 20),
                source = "KAKAOBANK_PUSH",
                dedupKey = "seed_cur_conv_1",
                memo = "생수 및 아침 샌드위치"
            ),
            TransactionEntity(
                title = "쿠팡 생활용품 로켓와우",
                amount = 538_500L,
                type = TransactionType.EXPENSE.name,
                category = TransactionCategory.SHOPPING.name,
                timestampMillis = atDay(0, 19, 19, 10),
                source = "KAKAOBANK_PUSH",
                dedupKey = "seed_cur_shop_1",
                memo = "생활용품 및 생필품"
            ),
            TransactionEntity(
                title = "후불교통 대중교통",
                amount = 145_500L,
                type = TransactionType.EXPENSE.name,
                category = TransactionCategory.TRANSPORT.name,
                timestampMillis = atDay(0, 19, 23, 0),
                source = "KAKAOBANK_PUSH",
                dedupKey = "seed_cur_trans_1",
                memo = "지하철 및 버스 통합 이용"
            ),
            TransactionEntity(
                title = "올리브 이탈리안 비스트로",
                amount = 890_000L,
                type = TransactionType.EXPENSE.name,
                category = TransactionCategory.FOOD.name,
                timestampMillis = atDay(0, 18, 18, 50),
                source = "KAKAOBANK_PUSH",
                dedupKey = "seed_cur_food_2",
                memo = "월간 식비 및 외식 정산"
            ),
            TransactionEntity(
                title = "옵티마 온누리약국",
                amount = 162_000L,
                type = TransactionType.EXPENSE.name,
                category = TransactionCategory.HEALTH.name,
                timestampMillis = atDay(0, 18, 14, 10),
                source = "KAKAOBANK_PUSH",
                dedupKey = "seed_cur_health_1",
                memo = "영양제 및 처방"
            ),
            TransactionEntity(
                title = "투썸플레이스",
                amount = 338_200L,
                type = TransactionType.EXPENSE.name,
                category = TransactionCategory.CAFE.name,
                timestampMillis = atDay(0, 10, 17, 30),
                source = "KAKAOBANK_PUSH",
                dedupKey = "seed_cur_cafe_2",
                memo = "월간 카페 모임"
            ),
            // Previous months for 6-month trend bar chart
            TransactionEntity(
                title = "지난달 급여",
                amount = 4_500_000L,
                type = TransactionType.INCOME.name,
                category = TransactionCategory.SALARY.name,
                timestampMillis = atDay(-1, 10, 9, 0),
                source = "KAKAOBANK_PUSH",
                dedupKey = "seed_m1_sal"
            ),
            TransactionEntity(
                title = "식비 정산",
                amount = 792_000L,
                type = TransactionType.EXPENSE.name,
                category = TransactionCategory.FOOD.name,
                timestampMillis = atDay(-1, 15, 19, 0),
                source = "KAKAOBANK_PUSH",
                dedupKey = "seed_m1_food"
            ),
            TransactionEntity(
                title = "쇼핑/생활",
                amount = 748_000L,
                type = TransactionType.EXPENSE.name,
                category = TransactionCategory.SHOPPING.name,
                timestampMillis = atDay(-1, 18, 14, 0),
                source = "KAKAOBANK_PUSH",
                dedupKey = "seed_m1_shop"
            ),
            TransactionEntity(
                title = "카페/간식",
                amount = 352_000L,
                type = TransactionType.EXPENSE.name,
                category = TransactionCategory.CAFE.name,
                timestampMillis = atDay(-1, 20, 15, 0),
                source = "KAKAOBANK_PUSH",
                dedupKey = "seed_m1_cafe"
            ),
            TransactionEntity(
                title = "교통비",
                amount = 308_000L,
                type = TransactionType.EXPENSE.name,
                category = TransactionCategory.TRANSPORT.name,
                timestampMillis = atDay(-1, 24, 9, 0),
                source = "KAKAOBANK_PUSH",
                dedupKey = "seed_m1_trans"
            ),
            TransactionEntity(
                title = "2개월 전 지출",
                amount = 2_400_000L,
                type = TransactionType.EXPENSE.name,
                category = TransactionCategory.FOOD.name,
                timestampMillis = atDay(-2, 15, 12, 0),
                source = "KAKAOBANK_PUSH",
                dedupKey = "seed_m2_exp"
            ),
            TransactionEntity(
                title = "3개월 전 지출",
                amount = 1_850_000L,
                type = TransactionType.EXPENSE.name,
                category = TransactionCategory.SHOPPING.name,
                timestampMillis = atDay(-3, 15, 12, 0),
                source = "KAKAOBANK_PUSH",
                dedupKey = "seed_m3_exp"
            ),
            TransactionEntity(
                title = "4개월 전 지출",
                amount = 2_100_000L,
                type = TransactionType.EXPENSE.name,
                category = TransactionCategory.FOOD.name,
                timestampMillis = atDay(-4, 15, 12, 0),
                source = "KAKAOBANK_PUSH",
                dedupKey = "seed_m4_exp"
            ),
            TransactionEntity(
                title = "5개월 전 지출",
                amount = 1_900_000L,
                type = TransactionType.EXPENSE.name,
                category = TransactionCategory.FOOD.name,
                timestampMillis = atDay(-5, 15, 12, 0),
                source = "KAKAOBANK_PUSH",
                dedupKey = "seed_m5_exp"
            )
        )
        dao.insertAllIgnore(samples)
    }
}
