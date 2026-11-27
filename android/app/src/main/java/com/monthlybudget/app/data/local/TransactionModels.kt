package com.monthlybudget.app.data.local

enum class TransactionType {
    INCOME,
    EXPENSE
}

enum class TransactionStatus {
    PENDING,
    REGISTERED,
    EXCLUDED
}

enum class TransactionSource {
    KAKAOBANK_PUSH,
    SAMSUNG_PAY,
    EXCEL_IMPORT,
    PDF_IMPORT,
    MANUAL
}

enum class TransactionCategory(
    val displayName: String,
    val isIncomeDefault: Boolean = false
) {
    FOOD("식비"),
    CAFE("카페/간식"),
    CONVENIENCE("편의점"),
    SHOPPING("쇼핑"),
    TRANSPORT("교통"),
    HEALTH("의료/건강"),
    OTHER("기타"),
    SALARY("급여/수입", isIncomeDefault = true);

    companion object {
        fun fromNameOrDefault(name: String): TransactionCategory {
            return entries.firstOrNull { it.name == name || it.displayName == name } ?: OTHER
        }

        val expenseCategories: List<TransactionCategory>
            get() = entries.filter { !it.isIncomeDefault }

        val incomeCategories: List<TransactionCategory>
            get() = listOf(SALARY, OTHER)
    }
}
