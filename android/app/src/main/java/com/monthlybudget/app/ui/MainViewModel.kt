package com.monthlybudget.app.ui

import android.app.Application
import android.content.Context
import android.net.Uri
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.monthlybudget.app.data.excel.ExcelTransactionImporter
import com.monthlybudget.app.data.local.ClearBalanceDatabase
import com.monthlybudget.app.data.local.TransactionCategory
import com.monthlybudget.app.data.local.TransactionEntity
import com.monthlybudget.app.data.local.TransactionType
import com.monthlybudget.app.data.repository.ExcelImportSummary
import com.monthlybudget.app.data.repository.TransactionRepository
import com.monthlybudget.app.notification.KakaoBankNotificationListenerService
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.time.Instant
import java.time.YearMonth
import java.time.ZoneId

enum class AppTab {
    HOME,
    HISTORY,
    CALENDAR,
    MONTHLY
}

data class CategoryBreakdownItem(
    val category: TransactionCategory,
    val amount: Long,
    val ratio: Float
)

data class MonthTrendPoint(
    val yearMonth: YearMonth,
    val totalExpense: Long
)

data class LedgerUiState(
    val selectedYearMonth: YearMonth = YearMonth.now(),
    val selectedMonthIncome: Long = 0L,
    val selectedMonthExpense: Long = 0L,
    val selectedMonthTransactions: List<TransactionEntity> = emptyList(),
    val categoryBreakdown: List<CategoryBreakdownItem> = emptyList(),
    val sixMonthTrend: List<MonthTrendPoint> = emptyList(),
    val previousMonthExpense: Long? = null
)

sealed interface ExcelImportUiState {
    data object Idle : ExcelImportUiState
    data object Loading : ExcelImportUiState
    data class Success(val summary: ExcelImportSummary) : ExcelImportUiState
    data class Error(val message: String) : ExcelImportUiState
}

class MainViewModel(application: Application) : AndroidViewModel(application) {

    private val prefs = application.getSharedPreferences("clear_balance_prefs", Context.MODE_PRIVATE)

    private val repository: TransactionRepository by lazy {
        val dao = ClearBalanceDatabase.getInstance(application).transactionDao()
        TransactionRepository(dao)
    }

    private val _selectedTab = MutableStateFlow(AppTab.HOME)
    val selectedTab: StateFlow<AppTab> = _selectedTab.asStateFlow()

    private val _selectedYearMonth = MutableStateFlow(YearMonth.now())
    val selectedYearMonth: StateFlow<YearMonth> = _selectedYearMonth.asStateFlow()

    private val _notificationAccessEnabled = MutableStateFlow(
        KakaoBankNotificationListenerService.isNotificationAccessEnabled(application)
    )
    val notificationAccessEnabled: StateFlow<Boolean> = _notificationAccessEnabled.asStateFlow()

    private val _isDarkTheme = MutableStateFlow(prefs.getBoolean(KEY_DARK_THEME, false))
    val isDarkTheme: StateFlow<Boolean> = _isDarkTheme.asStateFlow()

    private val _editingTransaction = MutableStateFlow<TransactionEntity?>(null)
    val editingTransaction: StateFlow<TransactionEntity?> = _editingTransaction.asStateFlow()

    private val _showAddDialog = MutableStateFlow(false)
    val showAddDialog: StateFlow<Boolean> = _showAddDialog.asStateFlow()

    private val _showSettings = MutableStateFlow(false)
    val showSettings: StateFlow<Boolean> = _showSettings.asStateFlow()

    private val _showPendingSheet = MutableStateFlow(false)
    val showPendingSheet: StateFlow<Boolean> = _showPendingSheet.asStateFlow()

    private val _excelImportState = MutableStateFlow<ExcelImportUiState>(ExcelImportUiState.Idle)
    val excelImportState: StateFlow<ExcelImportUiState> = _excelImportState.asStateFlow()

    val pendingTransactions: StateFlow<List<TransactionEntity>> =
        repository.observePending()
            .stateIn(
                scope = viewModelScope,
                started = SharingStarted.WhileSubscribed(5_000),
                initialValue = emptyList()
            )

    /**
     * Only REGISTERED transactions contribute to monthly totals, donut ratio gauge,
     * 6-month trend bars, and breakdown charts.
     */
    val uiState: StateFlow<LedgerUiState> =
        combine(repository.observeRegistered(), _selectedYearMonth) { registeredTxs, targetYm ->
            val zone = ZoneId.systemDefault()
            val byMonth = registeredTxs.groupBy { tx ->
                YearMonth.from(Instant.ofEpochMilli(tx.timestampMillis).atZone(zone))
            }

            val monthList = byMonth[targetYm].orEmpty()
            val totalIncome = monthList
                .filter { it.type == TransactionType.INCOME.name }
                .sumOf { it.amount }
            val expenses = monthList.filter { it.type == TransactionType.EXPENSE.name }
            val totalExpense = expenses.sumOf { it.amount }

            val breakdown = if (totalExpense > 0L) {
                expenses
                    .groupBy { TransactionCategory.fromNameOrDefault(it.category) }
                    .map { (cat, items) ->
                        val sum = items.sumOf { it.amount }
                        CategoryBreakdownItem(
                            category = cat,
                            amount = sum,
                            ratio = sum.toFloat() / totalExpense.toFloat()
                        )
                    }
                    .sortedByDescending { it.amount }
            } else {
                emptyList()
            }

            val nowYm = YearMonth.now()
            val monthsDiff = (nowYm.year - targetYm.year) * 12 + (nowYm.monthValue - targetYm.monthValue)
            val trendAnchor = if (monthsDiff in 0..5) nowYm else targetYm
            val trend = (5L downTo 0L).map { offset ->
                val ym = trendAnchor.minusMonths(offset)
                val exp = byMonth[ym].orEmpty()
                    .filter { it.type == TransactionType.EXPENSE.name }
                    .sumOf { it.amount }
                MonthTrendPoint(yearMonth = ym, totalExpense = exp)
            }

            val prevYm = targetYm.minusMonths(1)
            val prevExp = byMonth[prevYm]
                ?.filter { it.type == TransactionType.EXPENSE.name }
                ?.sumOf { it.amount }

            LedgerUiState(
                selectedYearMonth = targetYm,
                selectedMonthIncome = totalIncome,
                selectedMonthExpense = totalExpense,
                selectedMonthTransactions = monthList,
                categoryBreakdown = breakdown,
                sixMonthTrend = trend,
                previousMonthExpense = prevExp
            )
        }.stateIn(
            scope = viewModelScope,
            started = SharingStarted.WhileSubscribed(5_000),
            initialValue = LedgerUiState()
        )

    init {
        viewModelScope.launch {
            repository.seedInitialSamplesIfEmpty()
        }
    }

    fun selectTab(tab: AppTab) {
        _selectedTab.value = tab
    }

    fun selectYearMonth(yearMonth: YearMonth) {
        _selectedYearMonth.value = yearMonth
    }

    fun refreshNotificationAccessState() {
        _notificationAccessEnabled.value =
            KakaoBankNotificationListenerService.isNotificationAccessEnabled(getApplication())
    }

    fun toggleDarkTheme(enabled: Boolean) {
        _isDarkTheme.value = enabled
        prefs.edit().putBoolean(KEY_DARK_THEME, enabled).apply()
    }

    fun openSettings() {
        _excelImportState.value = ExcelImportUiState.Idle
        _showSettings.value = true
    }

    fun dismissSettings() {
        _showSettings.value = false
    }

    fun clearExcelImportFeedback() {
        _excelImportState.value = ExcelImportUiState.Idle
    }

    fun openPendingSheet() {
        _showPendingSheet.value = true
    }

    fun dismissPendingSheet() {
        _showPendingSheet.value = false
    }

    fun registerPendingItem(
        transactionId: Long,
        title: String,
        amount: Long,
        type: TransactionType,
        category: TransactionCategory,
        memo: String
    ) {
        viewModelScope.launch {
            repository.registerPendingTransaction(
                transactionId = transactionId,
                title = title,
                amount = amount,
                type = type,
                category = category,
                memo = memo
            )
        }
    }

    fun excludePendingItem(transactionId: Long) {
        viewModelScope.launch {
            repository.excludePendingTransaction(transactionId)
        }
    }

    fun importExcelFile(uri: Uri, password: String) {
        viewModelScope.launch {
            _excelImportState.value = ExcelImportUiState.Loading
            val outcome = withContext(Dispatchers.IO) {
                ExcelTransactionImporter.readFile(getApplication(), uri, password)
            }
            if (outcome.errorMessage != null) {
                _excelImportState.value = ExcelImportUiState.Error(outcome.errorMessage)
                return@launch
            }
            val summary = withContext(Dispatchers.IO) {
                repository.importExcelTransactions(outcome.parsedRows)
            }
            _excelImportState.value = ExcelImportUiState.Success(summary)
        }
    }

    fun openCategoryEditor(transaction: TransactionEntity) {
        _editingTransaction.value = transaction
    }

    fun dismissCategoryEditor() {
        _editingTransaction.value = null
    }

    fun updateCategoryAndMemo(transactionId: Long, category: TransactionCategory, memo: String) {
        viewModelScope.launch {
            repository.updateCategoryAndMemo(transactionId, category, memo)
            _editingTransaction.value = null
        }
    }

    fun openAddDialog() {
        _showAddDialog.value = true
    }

    fun dismissAddDialog() {
        _showAddDialog.value = false
    }

    fun addManualTransaction(
        title: String,
        amount: Long,
        type: TransactionType,
        category: TransactionCategory
    ) {
        viewModelScope.launch {
            repository.insertManualTransaction(title, amount, type, category)
            _showAddDialog.value = false
        }
    }

    private companion object {
        const val KEY_DARK_THEME = "dark_theme"
    }
}
