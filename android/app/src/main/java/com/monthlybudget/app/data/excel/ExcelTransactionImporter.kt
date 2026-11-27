package com.monthlybudget.app.data.excel

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import com.monthlybudget.app.data.local.TransactionEntity
import com.monthlybudget.app.data.local.TransactionSource
import com.monthlybudget.app.data.local.TransactionStatus
import com.monthlybudget.app.data.local.TransactionType
import com.monthlybudget.app.notification.KakaoBankNotificationParser
import org.apache.poi.EncryptedDocumentException
import org.apache.poi.ss.usermodel.Cell
import org.apache.poi.ss.usermodel.CellType
import org.apache.poi.ss.usermodel.DataFormatter
import org.apache.poi.ss.usermodel.DateUtil
import org.apache.poi.ss.usermodel.WorkbookFactory
import java.io.BufferedReader
import java.io.InputStreamReader
import java.nio.charset.Charset
import java.security.MessageDigest
import java.time.LocalDateTime
import java.time.ZoneId
import kotlin.math.abs
import kotlin.math.roundToLong

data class ParsedExcelTransaction(
    val entity: TransactionEntity,
    val hasExplicitTime: Boolean
)

data class ExcelParseOutcome(
    val parsedRows: List<ParsedExcelTransaction> = emptyList(),
    val errorMessage: String? = null
)

object ExcelTransactionImporter {

    private data class ColumnMap(
        val headerRowIndex: Int,
        val dateCol: Int,
        val typeCol: Int,
        val methodCol: Int,
        val amountCol: Int,
        val incomeCol: Int,
        val expenseCol: Int,
        val merchantCol: Int,
        val memoCol: Int
    )

    private val dateRegex = Regex(
        """(\d{2,4})[.\-/년\s]+(\d{1,2})[.\-/월\s]+(\d{1,2})[일\s]*(?:T|\s+)?(?:(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?"""
    )

    fun readFile(context: Context, uri: Uri, password: String): ExcelParseOutcome {
        val fileName = resolveFileName(context, uri).lowercase()
        val trimmedPassword = password.trim().ifEmpty { null }

        if (fileName.endsWith(".csv")) {
            return parseCsv(context, uri)
        }

        return try {
            val stream = context.contentResolver.openInputStream(uri)
                ?: return ExcelParseOutcome(errorMessage = "선택한 파일을 열 수 없습니다.")

            stream.use { input ->
                val workbook = WorkbookFactory.create(input, trimmedPassword)
                workbook.use { wb ->
                    val formatter = DataFormatter()
                    val allParsed = mutableListOf<ParsedExcelTransaction>()

                    for (sIdx in 0 until wb.numberOfSheets) {
                        val sheet = wb.getSheetAt(sIdx)
                        val rows = mutableListOf<List<Any?>>()
                        for (rIdx in sheet.firstRowNum..sheet.lastRowNum) {
                            val row = sheet.getRow(rIdx) ?: continue
                            val lastCol = row.lastCellNum.toInt().coerceAtLeast(0)
                            val cells = (0 until lastCol).map { cIdx ->
                                extractCellValue(row.getCell(cIdx), formatter)
                            }
                            rows.add(cells)
                        }
                        allParsed += extractRowsFromTable(sheet.sheetName, rows)
                    }

                    if (allParsed.isEmpty()) {
                        ExcelParseOutcome(
                            errorMessage = "거래 내역을 인식하지 못했습니다. 거래일시·구분·금액·내용 열이 포함된 파일인지 확인해주세요."
                        )
                    } else {
                        ExcelParseOutcome(parsedRows = allParsed)
                    }
                }
            }
        } catch (_: EncryptedDocumentException) {
            val msg = if (trimmedPassword == null) {
                "비밀번호로 보호된 엑셀 파일입니다. 비밀번호를 입력해주세요."
            } else {
                "비밀번호가 일치하지 않거나 복호화할 수 없는 파일입니다."
            }
            ExcelParseOutcome(errorMessage = msg)
        } catch (_: Exception) {
            ExcelParseOutcome(errorMessage = "엑셀 파일을 읽는 중 오류가 발생했습니다. 파일 형식을 확인해주세요.")
        }
    }

    private fun extractCellValue(cell: Cell?, formatter: DataFormatter): Any? {
        if (cell == null) return ""
        return when (cell.cellType) {
            CellType.NUMERIC -> {
                if (DateUtil.isCellDateFormatted(cell)) {
                    val dt = cell.localDateTimeCellValue
                    dt?.atZone(ZoneId.systemDefault())?.toInstant()?.toEpochMilli()
                } else {
                    cell.numericCellValue
                }
            }
            CellType.FORMULA -> {
                when (cell.cachedFormulaResultType) {
                    CellType.NUMERIC -> {
                        if (DateUtil.isCellDateFormatted(cell)) {
                            cell.localDateTimeCellValue?.atZone(ZoneId.systemDefault())?.toInstant()?.toEpochMilli()
                        } else {
                            cell.numericCellValue
                        }
                    }
                    else -> formatter.formatCellValue(cell)
                }
            }
            else -> formatter.formatCellValue(cell)
        }
    }

    private fun parseCsv(context: Context, uri: Uri): ExcelParseOutcome {
        return try {
            val bytes = context.contentResolver.openInputStream(uri)?.use { it.readBytes() }
                ?: return ExcelParseOutcome(errorMessage = "CSV 파일을 열 수 없습니다.")
            val textUtf8 = bytes.toString(Charsets.UTF_8)
            val text = if (textUtf8.contains('\uFFFD')) {
                bytes.toString(Charset.forName("EUC-KR"))
            } else {
                textUtf8
            }

            val rows = BufferedReader(InputStreamReader(text.byteInputStream())).useLines { lines ->
                lines.map { line -> splitCsvLine(line) }.toList()
            }
            val parsed = extractRowsFromTable("csv", rows)
            if (parsed.isEmpty()) {
                ExcelParseOutcome(errorMessage = "CSV 파일에서 거래 내역을 인식하지 못했습니다.")
            } else {
                ExcelParseOutcome(parsedRows = parsed)
            }
        } catch (_: Exception) {
            ExcelParseOutcome(errorMessage = "CSV 파일을 읽는 중 오류가 발생했습니다.")
        }
    }

    private fun splitCsvLine(line: String): List<String> {
        val out = mutableListOf<String>()
        val cur = StringBuilder()
        var inQuotes = false
        for (ch in line) {
            when {
                ch == '"' -> inQuotes = !inQuotes
                ch == ',' && !inQuotes -> {
                    out.add(cur.toString().trim())
                    cur.setLength(0)
                }
                else -> cur.append(ch)
            }
        }
        out.add(cur.toString().trim())
        return out
    }

    private fun extractRowsFromTable(
        sheetName: String,
        rows: List<List<Any?>>
    ): List<ParsedExcelTransaction> {
        val colMap = detectColumnMap(rows) ?: return emptyList()
        val parsed = mutableListOf<ParsedExcelTransaction>()

        for (r in (colMap.headerRowIndex + 1) until rows.size) {
            val row = rows[r]
            if (row.isEmpty()) continue

            val parsedDate = parseDateCell(row.getOrNull(colMap.dateCol)) ?: continue
            val rawTypeStr = if (colMap.typeCol >= 0) row.getOrNull(colMap.typeCol)?.toString()?.trim().orEmpty() else ""

            var txType: TransactionType? = null
            var amount = 0L

            if (colMap.expenseCol >= 0 || colMap.incomeCol >= 0) {
                val expVal = if (colMap.expenseCol >= 0) parseNumericAmount(row.getOrNull(colMap.expenseCol)) else null
                val incVal = if (colMap.incomeCol >= 0) parseNumericAmount(row.getOrNull(colMap.incomeCol)) else null
                if (expVal != null && abs(expVal) > 0.0) {
                    txType = TransactionType.EXPENSE
                    amount = abs(expVal).roundToLong()
                } else if (incVal != null && abs(incVal) > 0.0) {
                    txType = TransactionType.INCOME
                    amount = abs(incVal).roundToLong()
                }
            }

            if (amount == 0L && colMap.amountCol >= 0) {
                val rawAmt = parseNumericAmount(row.getOrNull(colMap.amountCol))
                if (rawAmt != null && rawAmt != 0.0) {
                    amount = abs(rawAmt).roundToLong()
                    txType = when {
                        rawAmt < 0.0 -> TransactionType.EXPENSE
                        listOf("입금", "이체입금", "이자", "환급", "수입", "캐시백").any { rawTypeStr.contains(it) } ->
                            TransactionType.INCOME
                        listOf("출금", "결제", "승인", "지급", "체크카드", "이체출금", "송금", "지출").any { rawTypeStr.contains(it) } ->
                            TransactionType.EXPENSE
                        else -> TransactionType.INCOME
                    }
                }
            }

            if (txType == null || amount <= 0L) continue

            val rawMerchant = if (colMap.merchantCol >= 0) {
                row.getOrNull(colMap.merchantCol)?.toString()?.trim().orEmpty()
            } else ""
            val rawMethod = if (colMap.methodCol >= 0) {
                row.getOrNull(colMap.methodCol)?.toString()?.trim().orEmpty()
            } else ""
            val rawMemo = if (colMap.memoCol >= 0) {
                row.getOrNull(colMap.memoCol)?.toString()?.trim().orEmpty()
            } else ""

            val title = rawMerchant
                .ifBlank { rawMethod }
                .ifBlank { rawTypeStr }
                .ifBlank { if (txType == TransactionType.INCOME) "카카오뱅크 입금" else "카카오뱅크 출금" }
                .take(50)

            val category = KakaoBankNotificationParser.inferCategory(title, txType)
            val dedupKey = buildExcelDedupKey(sheetName, r, parsedDate.first, txType, amount, title)

            parsed.add(
                ParsedExcelTransaction(
                    entity = TransactionEntity(
                        title = title,
                        amount = amount,
                        type = txType.name,
                        category = category.name,
                        timestampMillis = parsedDate.first,
                        source = TransactionSource.EXCEL_IMPORT.name,
                        dedupKey = dedupKey,
                        memo = rawMemo.ifBlank { rawMethod }.ifBlank { "엑셀 거래내역 불러오기" },
                        rawMessage = "",
                        status = TransactionStatus.REGISTERED.name,
                        needsConfirmation = false
                    ),
                    hasExplicitTime = parsedDate.second
                )
            )
        }
        return parsed
    }

    private fun detectColumnMap(rows: List<List<Any?>>): ColumnMap? {
        val limit = rows.size.coerceAtMost(30)
        for (r in 0 until limit) {
            val row = rows[r]
            if (row.size < 2) continue
            val headers = row.map { it?.toString().orEmpty().replace(Regex("""\s+"""), "").lowercase() }

            val dateCol = headers.indexOfFirst { h ->
                listOf("거래일시", "거래일자", "이용일시", "일시", "날짜", "거래일", "승인일시", "date")
                    .any { h == it || h.contains(it) }
            }
            if (dateCol < 0) continue

            val amountCol = headers.indexOfFirst { h ->
                !h.contains("잔액") &&
                    listOf("거래금액", "거래금액(원)", "이용금액", "금액", "결제금액", "amount")
                        .any { h == it || h.contains(it) }
            }
            val incomeCol = headers.indexOfFirst { h ->
                !h.contains("잔액") && (h.contains("입금액") || h == "입금" || h == "입금(원)")
            }
            val expenseCol = headers.indexOfFirst { h ->
                !h.contains("잔액") && (h.contains("출금액") || h == "출금" || h == "출금(원)")
            }

            if (amountCol < 0 && incomeCol < 0 && expenseCol < 0) continue

            val exactTypeCol = headers.indexOfFirst { h ->
                listOf("구분", "입출금", "입금/출금", "유형").contains(h)
            }
            val typeCol = if (exactTypeCol >= 0) {
                exactTypeCol
            } else {
                headers.indexOfFirst { h ->
                    listOf("구분", "거래구분", "입출금", "입금/출금", "유형", "거래유형")
                        .any { h == it || h.contains(it) }
                }
            }
            val methodCol = headers.indexOfFirst { h ->
                listOf("거래구분", "결제수단", "이체구분", "거래유형").any { h == it || h.contains(it) } &&
                    headers.indexOf(h) != typeCol
            }
            val merchantCol = headers.indexOfFirst { h ->
                listOf("내용", "거래내용", "가맹점", "가맹점명", "거래처", "적요", "거래적요", "보낸분/받는분", "상호")
                    .any { h == it || h.contains(it) }
            }
            val memoCol = headers.indexOfFirst { h ->
                listOf("메모", "비고", "상세").any { h == it || h.contains(it) }
            }

            return ColumnMap(
                headerRowIndex = r,
                dateCol = dateCol,
                typeCol = typeCol,
                methodCol = methodCol,
                amountCol = amountCol,
                incomeCol = incomeCol,
                expenseCol = expenseCol,
                merchantCol = merchantCol,
                memoCol = memoCol
            )
        }
        return null
    }

    private fun parseDateCell(cell: Any?): Pair<Long, Boolean>? {
        if (cell is Long && cell > 1_000_000_000_000L) {
            return cell to true
        }
        if (cell is Double && cell in 25000.0..90000.0) {
            val dt = DateUtil.getLocalDateTime(cell)
            val millis = dt.atZone(ZoneId.systemDefault()).toInstant().toEpochMilli()
            val hasTime = abs(cell - cell.toLong().toDouble()) > 0.0001
            return millis to hasTime
        }
        val raw = cell?.toString()?.trim().orEmpty()
        if (raw.isBlank()) return null

        val match = dateRegex.find(raw) ?: return null
        var year = match.groupValues[1].toIntOrNull() ?: return null
        if (year < 100) year += 2000
        val month = match.groupValues[2].toIntOrNull() ?: return null
        val day = match.groupValues[3].toIntOrNull() ?: return null
        val hasTime = match.groupValues[4].isNotBlank()
        val hour = match.groupValues[4].toIntOrNull() ?: 12
        val minute = match.groupValues[5].toIntOrNull() ?: 0
        val second = match.groupValues[6].toIntOrNull() ?: 0

        if (month !in 1..12 || day !in 1..31) return null
        return try {
            val millis = LocalDateTime.of(year, month, day, hour, minute, second)
                .atZone(ZoneId.systemDefault())
                .toInstant()
                .toEpochMilli()
            millis to hasTime
        } catch (_: Exception) {
            null
        }
    }

    private fun parseNumericAmount(cell: Any?): Double? {
        if (cell is Number) {
            val v = cell.toDouble()
            return if (v.isFinite()) v else null
        }
        val cleaned = cell?.toString()?.trim().orEmpty()
            .replace("원", "")
            .replace(",", "")
            .replace(" ", "")
        if (cleaned.isBlank()) return null
        return cleaned.toDoubleOrNull()
    }

    private fun buildExcelDedupKey(
        sheetName: String,
        rowIdx: Int,
        millis: Long,
        type: TransactionType,
        amount: Long,
        title: String
    ): String {
        val payload = "$sheetName|$rowIdx|$millis|${type.name}|$amount|$title"
        val digest = MessageDigest.getInstance("SHA-256").digest(payload.toByteArray())
        return "xls_" + digest.joinToString("") { "%02x".format(it) }.take(24)
    }

    fun resolveFileName(context: Context, uri: Uri): String {
        context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
            if (c.moveToFirst()) {
                val idx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                if (idx >= 0) return c.getString(idx).orEmpty()
            }
        }
        return uri.lastPathSegment.orEmpty()
    }
}
