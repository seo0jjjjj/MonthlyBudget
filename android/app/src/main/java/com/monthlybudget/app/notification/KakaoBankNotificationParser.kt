package com.monthlybudget.app.notification

import com.monthlybudget.app.data.local.TransactionCategory
import com.monthlybudget.app.data.local.TransactionEntity
import com.monthlybudget.app.data.local.TransactionSource
import com.monthlybudget.app.data.local.TransactionStatus
import com.monthlybudget.app.data.local.TransactionType
import java.security.MessageDigest

object KakaoBankNotificationParser {

    const val KAKAOBANK_PACKAGE = "com.kakaobank.channel"
    val SAMSUNG_PAY_PACKAGES = setOf(
        "com.samsung.android.spay",
        "com.samsung.android.samsungpay.gear"
    )

    private val amountRegex = Regex("""(?:₩\s*([0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)|([0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)\s*원)""")
    private val balanceSegmentRegex = Regex("""(?:거래\s*후\s*잔액|잔액|잔여|누적|한도)\s*[:：]?\s*(?:₩\s*)?(?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)\s*원?""")
    private val keywordAmountRegex = Regex("""(출금|입금|결제\s*완료|결제|승인\s*완료|승인|이체출금|이체입금|송금|지급|환급|캐시백)\s*[:：]?\s*(?:₩\s*([0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)|([0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)\s*원)""")

    private val incomeKeywords = listOf("입금", "받았", "이체입금", "이자", "환급", "캐시백", "결제취소", "결제 취소", "승인취소")
    private val expenseKeywords = listOf("출금", "결제 완료", "결제완료", "결제", "승인 완료", "승인", "체크카드", "자동이체", "이체출금", "송금", "지급")
    private val transactionFilterKeywords = incomeKeywords + expenseKeywords

    /**
     * Step 1: Verify the notification originated from KakaoBank or Samsung Pay.
     */
    fun isKakaoBankPackage(packageName: String?): Boolean {
        return packageName == KAKAOBANK_PACKAGE
    }

    fun isSamsungPayPackage(packageName: String?): Boolean {
        return packageName != null && SAMSUNG_PAY_PACKAGES.contains(packageName)
    }

    fun isSupportedNotificationPackage(packageName: String?): Boolean {
        return isKakaoBankPackage(packageName) || isSamsungPayPackage(packageName)
    }

    /**
     * Step 2: Filter out marketing/notice alerts so only deposit/withdrawal/payment notifications proceed.
     */
    fun isDepositWithdrawalNotification(title: String?, body: String?): Boolean {
        val combined = listOfNotNull(title, body)
            .map { it.trim() }
            .filter { it.isNotEmpty() }
            .joinToString(" ")
        if (combined.isBlank()) return false
        return transactionFilterKeywords.any { combined.contains(it) }
    }

    /**
     * Step 3a: Extract deposit/withdrawal type. Returns null when ambiguous so UI marks '확인 필요'.
     */
    fun extractTransactionType(combinedText: String): TransactionType? {
        val hasExpense = expenseKeywords.any { combinedText.contains(it) }
        val hasIncome = incomeKeywords.any { combinedText.contains(it) }

        return when {
            hasExpense && !hasIncome -> TransactionType.EXPENSE
            hasIncome && !hasExpense -> TransactionType.INCOME
            hasExpense && hasIncome -> {
                val leadMatch = Regex("""^(?:\[[^\]]+\]\s*)?(입금|출금|결제|승인|이체입금|이체출금)""")
                    .find(combinedText)
                if (leadMatch != null) {
                    val token = leadMatch.groupValues[1]
                    if (incomeKeywords.any { token.contains(it) }) {
                        TransactionType.INCOME
                    } else {
                        TransactionType.EXPENSE
                    }
                } else {
                    null
                }
            }
            else -> null
        }
    }

    /**
     * Step 3b: Extract transaction amount while ignoring balance amounts (e.g., '출금 5,000원 / 잔액 120,000원' -> 5000).
     * Returns null when missing or multiple distinct non-balance amounts make it ambiguous.
     */
    fun extractTransactionAmount(combinedText: String): Long? {
        val withoutBalance = combinedText.replace(balanceSegmentRegex, " ")

        val keywordAmounts = keywordAmountRegex.findAll(withoutBalance)
            .mapNotNull { m ->
                val raw = m.groupValues[2].ifEmpty { m.groupValues[3] }
                raw.replace(",", "").toLongOrNull()
            }
            .filter { it > 0L }
            .toList()

        if (keywordAmounts.size == 1) return keywordAmounts.first()
        if (keywordAmounts.size > 1) {
            return if (keywordAmounts.distinct().size == 1) keywordAmounts.first() else null
        }

        val fallbackAmounts = amountRegex.findAll(withoutBalance)
            .mapNotNull { m ->
                val raw = m.groupValues[1].ifEmpty { m.groupValues[2] }
                raw.replace(",", "").toLongOrNull()
            }
            .filter { it > 0L }
            .toList()

        return if (fallbackAmounts.size == 1) fallbackAmounts.first() else null
    }

    /**
     * Step 3c: Extract counterparty/merchant title without persisting raw notification strings.
     */
    fun extractMerchantName(
        combinedText: String,
        type: TransactionType?,
        source: TransactionSource = TransactionSource.KAKAOBANK_PUSH
    ): String {
        val cleaned = combinedText
            .replace(balanceSegmentRegex, " ")
            .replace(amountRegex, " ")
            .replace(Regex("""\[?(카카오뱅크|삼성페이|삼성\s*월렛|입출금통장|체크카드|결제\s*완료|승인\s*완료|결제\s*취소|입금|출금|자동이체|승인|결제|이체입금|이체출금|송금|지급)\]?"""), " ")
            .replace(Regex("""\(\d{3,4}\)"""), " ")
            .replace(Regex("""->|→|⇒"""), " ")
            .replace(Regex("""[/|·:]+"""), " ")
            .replace(Regex("""\s+"""), " ")
            .trim()

        return when {
            cleaned.isNotBlank() -> cleaned.take(32)
            source == TransactionSource.SAMSUNG_PAY -> "삼성페이 결제"
            type == TransactionType.INCOME -> "카카오뱅크 입금"
            type == TransactionType.EXPENSE -> "카카오뱅크 출금"
            else -> "거래처 확인 필요"
        }
    }

    fun inferCategory(merchant: String, type: TransactionType): TransactionCategory {
        if (type == TransactionType.INCOME) return TransactionCategory.SALARY
        val m = merchant.lowercase()
        return when {
            listOf("gs25", "cu", "세븐일레븐", "이마트24", "미니스톱", "편의점").any { m.contains(it) } ->
                TransactionCategory.CONVENIENCE
            listOf("스타벅스", "투썸", "이디야", "메가", "커피", "카페", "컴포즈", "빽다방").any { m.contains(it) } ->
                TransactionCategory.CAFE
            listOf("배달의민족", "요기요", "쿠팡이츠", "김밥", "식당", "국밥", "맥도날드", "치킨", "버거", "마트", "이마트", "본죽", "비스트로").any { m.contains(it) } ->
                TransactionCategory.FOOD
            listOf("티머니", "카카오t", "카카오 t", "택시", "지하철", "버스", "코레일", "후불교통", "주유").any { m.contains(it) } ->
                TransactionCategory.TRANSPORT
            listOf("무신사", "쿠팡", "네이버페이", "올리브영", "다이소", "백화점", "교보문고", "cgv").any { m.contains(it) } ->
                TransactionCategory.SHOPPING
            listOf("병원", "약국", "의원", "치과").any { m.contains(it) } ->
                TransactionCategory.HEALTH
            else -> TransactionCategory.OTHER
        }
    }

    /**
     * Build a notification-instance dedup key (notificationKey + postTime second + parsed type/amount)
     * so notification updates/re-deliveries deduplicate without blocking two legitimate same-store same-amount payments.
     */
    fun buildNotificationDedupKey(
        notificationKey: String?,
        type: TransactionType?,
        amount: Long?,
        merchant: String,
        postTimeMillis: Long
    ): String {
        val secondBucket = postTimeMillis / 1_000L
        val keyPart = notificationKey?.trim().orEmpty()
        val payload = if (keyPart.isNotEmpty()) {
            "$keyPart|$secondBucket|${type?.name ?: "UNKNOWN"}|${amount ?: -1L}"
        } else {
            "anon|$secondBucket|${type?.name ?: "UNKNOWN"}|${amount ?: -1L}|$merchant"
        }
        val digest = MessageDigest.getInstance("SHA-256").digest(payload.toByteArray())
        return "kb_" + digest.joinToString("") { "%02x".format(it) }.take(24)
    }

    /**
     * Entry point: parses a KakaoBank push notification into a PENDING TransactionEntity.
     * Never stores raw notification text on disk or logs it.
     */
    fun parse(
        notificationKey: String?,
        title: String?,
        body: String?,
        postTimeMillis: Long,
        packageName: String? = KAKAOBANK_PACKAGE
    ): TransactionEntity? {
        if (!isDepositWithdrawalNotification(title, body)) return null

        val source = if (isSamsungPayPackage(packageName)) {
            TransactionSource.SAMSUNG_PAY
        } else {
            TransactionSource.KAKAOBANK_PUSH
        }

        val combined = listOfNotNull(title, body)
            .map { it.trim() }
            .filter { it.isNotEmpty() }
            .joinToString(" ")
        if (combined.isBlank()) return null

        val extractedType = extractTransactionType(combined)
        val extractedAmount = extractTransactionAmount(combined)
        val needsConfirmation = (extractedType == null || extractedAmount == null || extractedAmount <= 0L)
        val resolvedType = extractedType ?: TransactionType.EXPENSE
        val merchantTitle = extractMerchantName(combined, extractedType, source)
        val inferredCategory = inferCategory(merchantTitle, resolvedType)
        val dedupKey = buildNotificationDedupKey(
            notificationKey = notificationKey,
            type = extractedType,
            amount = extractedAmount,
            merchant = merchantTitle,
            postTimeMillis = postTimeMillis
        )

        val defaultMemo = when {
            needsConfirmation -> "확인 필요 · 자동 감지"
            source == TransactionSource.SAMSUNG_PAY -> "삼성페이 자동 감지"
            else -> "카카오뱅크 자동 감지"
        }

        return TransactionEntity(
            title = merchantTitle,
            amount = extractedAmount ?: 0L,
            type = resolvedType.name,
            category = inferredCategory.name,
            timestampMillis = postTimeMillis,
            source = source.name,
            dedupKey = dedupKey,
            memo = defaultMemo,
            rawMessage = "",
            status = TransactionStatus.PENDING.name,
            needsConfirmation = needsConfirmation
        )
    }
}
