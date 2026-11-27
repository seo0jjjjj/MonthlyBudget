/**
 * ============================================================================
 * [유틸리티] 은행/카카오뱅크 엑셀 거래내역 파싱 및 교차 중복 제거 (excelImporter.ts)
 * ============================================================================
 * 1. 존재 이유:
 *    사용자가 설정 화면에서 업로드한 엑셀(.xlsx/.xls/.csv) 파일을 서버 API로 보내 시트 행을 받아온 뒤,
 *    은행별로 제각각인 열 제목·날짜 형식·금액 표기를 정규화된 `LedgerTransaction`으로 변환한다.
 * 2. 담당 역할 및 책임:
 *    - 바이너리 `ArrayBuffer` → Base64 인코딩 및 `/api/excel/parse` 통신
 *    - 상단 30행 내 헤더 자동 탐지 (`detectColumnMap`)
 *    - 엑셀 시리얼 넘버 / 한글·ISO 날짜 문자열 해석 및 금액·입출금 방향 결정
 *    - 기존 푸시 알림 데이터와 1:1 소비 매칭(Consumption Matching)으로 이중 합산 방지
 * 3. 다른 모듈과의 관계:
 *    - server.ts: 암호 해제 및 워크북 행 배열 추출 담당
 *    - SettingsModal.tsx: 사용자 파일 선택 및 비밀번호 입력을 받아 이 모듈의 `readAndImportExcelFile` 호출
 *    - kakaoBankParser.ts: `inferCategory` 재사용
 * 4. 설계 의도:
 *    푸시 알림과 엑셀은 거래처명 표기("스타벅스 강남R" vs "스타벅스")나 초 단위 시각이
 *    완벽히 같지 않은 경우가 많다. 단순 해시 비교만 쓰면 같은 지출이 2번 잡히므로
 *    교차 출처 휴리스틱 매칭과 1:1 소비 추적(`consumedIds`)을 분리 설계했다.
 * ============================================================================
 */
import * as XLSX from 'xlsx';
import { LedgerTransaction, TransactionType } from '../types/ledger';
import {
  ClientExcelCryptoError,
  decryptExcelBytesOffline,
  isEncryptedExcelBytes,
} from './clientExcelCrypto';
import { inferCategory } from './kakaoBankParser';

interface ParsedSheetPayload {
  sheets: Array<{
    name: string;
    rows: unknown[][];
  }>;
}

export interface ExcelImportSummary {
  totalParsed: number;
  imported: LedgerTransaction[];
  skippedDuplicates: number;
  fileType?: 'pdf' | 'excel';
  fileName?: string;
}

/** 헤더 비교 시 띄어쓰기와 영문 대소문자 차이를 무시하기 위한 정규화 도우미 */
function normalizeHeader(cell: unknown): string {
  return String(cell ?? '')
    .replace(/\s+/g, '')
    .toLowerCase();
}

/** 교차 출처 중복 대조 시 `[체크카드]`, `(1234)` 같은 접두·구분 기호를 제거해 순수 상호명만 비교한다. */
function normalizeMerchant(value: string): string {
  return value
    .toLowerCase()
    .replace(/\[[^\]]+\]/g, '')
    .replace(/\(\d+\)/g, '')
    .replace(/[\s·\-_/]/g, '')
    .trim();
}

/**
 * [날짜 변환 원리] 엑셀 시리얼 넘버 → 로컬 Unix Epoch 밀리초
 * - 배경 개념: 엑셀은 1900년 1월 0일(역사적 윤년 버그로 실질 기준일은 1899-12-30)을 1로 시작하여
 *   하루마다 1씩 증가하는 실수(소수부는 시각)로 날짜를 저장한다.
 * - `25569`: 1899-12-30부터 Unix Epoch 기준일(1970-01-01)까지의 일수 차이.
 * - 왜 UTC 메서드로 분해한 뒤 `new Date(y, m, d, ...)`로 재조립하는가?:
 *   한국 은행 엑셀의 시리얼 날짜는 타임존 정보가 없는 벽시계(Local Wall-Clock) 시각이다.
 *   만약 `utcMs`를 그대로 쓰면 KST(+9시간) 환경에서 거래 시각이 9시간 어긋나 날짜가 하루 밀릴 수 있다.
 *   따라서 UTC 성분만 추출해 현재 브라우저의 로컬 타임존 `Date`로 재구성한다.
 */
function excelSerialToMillis(serial: number): number | null {
  if (!Number.isFinite(serial) || serial < 25000 || serial > 90000) return null;
  // 엑셀 기준일(1899-12-30 UTC) 대비 로컬 달력 연월일·시분초를 그대로 복원한다.
  const utcMs = Math.round((serial - 25569) * 86400 * 1000);
  const d = new Date(utcMs);
  return new Date(
    d.getUTCFullYear(),
    d.getUTCMonth(),
    d.getUTCDate(),
    d.getUTCHours(),
    d.getUTCMinutes(),
    d.getUTCSeconds()
  ).getTime();
}

/**
 * 숫자 시리얼 또는 다양한 날짜 문자열(`2026.05.12 14:30:00`, `2026년 5월 12일`)을 파싱한다.
 * - `hasTime` 반환 목적: 엑셀 파일에 시각 없이 '날짜만' 들어있는 경우, 푸시 알림과 3분 이내 비교가 불가능하므로
 *   중복 판별 시 시간 근접 비교 대신 '같은 날 + 상호명 유사도' 경로로 안전하게 분기하기 위해 함께 반환한다.
 */
function parseExcelDateCell(cell: unknown): { millis: number; hasTime: boolean } | null {
  if (typeof cell === 'number') {
    const ms = excelSerialToMillis(cell);
    if (ms === null) return null;
    const hasTime = Math.abs(cell - Math.floor(cell)) > 0.0001;
    return { millis: ms, hasTime };
  }

  const raw = String(cell ?? '').trim();
  if (!raw) return null;

  const fullMatch = raw.match(
    /(\d{2,4})[.\-/년\s]+(\d{1,2})[.\-/월\s]+(\d{1,2})[일\s]*(?:T|\s+)?(?:(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/
  );
  if (!fullMatch) return null;

  let year = Number(fullMatch[1]);
  if (year < 100) year += 2000;
  const month = Number(fullMatch[2]);
  const day = Number(fullMatch[3]);
  // 시간이 누락된 날짜 전용 셀은 자정 경계선 타임존 이슈를 피하기 위해 정오(12:00)로 맞춘다.
  const hour = fullMatch[4] !== undefined ? Number(fullMatch[4]) : 12;
  const minute = fullMatch[5] !== undefined ? Number(fullMatch[5]) : 0;
  const second = fullMatch[6] !== undefined ? Number(fullMatch[6]) : 0;
  const hasTime = fullMatch[4] !== undefined;

  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const dt = new Date(year, month - 1, day, hour, minute, second, 0);
  if (Number.isNaN(dt.getTime())) return null;
  return { millis: dt.getTime(), hasTime };
}

/** 셀 값에서 `'원'`, 쉼표, 공백을 제거하고 유효한 유한 숫자로 변환한다. */
function parseNumericAmount(cell: unknown): number | null {
  if (typeof cell === 'number') {
    return Number.isFinite(cell) ? cell : null;
  }
  const raw = String(cell ?? '').trim();
  if (!raw) return null;
  const cleaned = raw.replace(/[원,\s]/g, '');
  if (!/^[-+]?\d+(?:\.\d+)?$/.test(cleaned)) return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}

/** 엑셀 행 고유의 중복 키 생성을 위한 동기식 FNV-1a 32비트 해시 */
function fnv1a(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

interface ColumnMap {
  headerRowIndex: number;
  dateCol: number;
  typeCol: number;
  methodCol: number;
  amountCol: number;
  incomeCol: number;
  expenseCol: number;
  merchantCol: number;
  categoryCol: number;
  memoCol: number;
}

/**
 * [유연한 헤더 자동 탐지]
 * 카카오뱅크/시중 은행 거래내역 엑셀은 1~10행에 계좌번호·조회기간 요약 메타데이터가 들어있고
 * 실제 표 헤더는 8행이나 12행쯤에서 시작하는 경우가 흔하다.
 * 따라서 시트 상단 최대 30행까지 순회하면서 '날짜 열'과 '금액(또는 입금/출금) 열'이
 * 동시에 등장하는 첫 번째 행을 헤더로 확정하고 각 열의 인덱스 맵을 반환한다.
 * - 주의사항: 금액 열 매칭 시 `'거래 후 잔액'`이 오탐되지 않도록 `!h.includes('잔액')`을 명시한다.
 */
function detectColumnMap(rows: unknown[][]): ColumnMap | null {
  const limit = Math.min(rows.length, 30);
  for (let r = 0; r < limit; r += 1) {
    const row = rows[r];
    if (!Array.isArray(row) || row.length < 2) continue;
    const headers = row.map(normalizeHeader);

    const dateCol = headers.findIndex((h) =>
      ['거래일시', '거래일자', '이용일시', '일시', '날짜', '거래일', '승인일시', 'date'].some(
        (k) => h === k || h.includes(k)
      )
    );
    if (dateCol < 0) continue;

    const amountCol = headers.findIndex(
      (h) =>
        !h.includes('잔액') &&
        ['거래금액', '거래금액(원)', '이용금액', '금액', '결제금액', 'amount'].some(
          (k) => h === k || h.includes(k)
        )
    );
    const incomeCol = headers.findIndex(
      (h) => !h.includes('잔액') && (h.includes('입금액') || h === '입금' || h === '입금(원)')
    );
    const expenseCol = headers.findIndex(
      (h) => !h.includes('잔액') && (h.includes('출금액') || h === '출금' || h === '출금(원)')
    );

    if (amountCol < 0 && incomeCol < 0 && expenseCol < 0) continue;

    // '구분'과 '거래구분(결제수단)'이 공존하는 카카오뱅크 양식에서 입출금 구분 열을 정확히 우선 선택한다.
    const exactTypeCol = headers.findIndex((h) =>
      ['구분', '입출금', '입금/출금', '유형'].includes(h)
    );
    const typeCol =
      exactTypeCol >= 0
        ? exactTypeCol
        : headers.findIndex((h) =>
            ['구분', '거래구분', '입출금', '입금/출금', '유형', '거래유형'].some(
              (k) => h === k || h.includes(k)
            )
          );
    const methodCol = headers.findIndex(
      (h, idx) => idx !== typeCol && ['거래구분', '결제수단', '이체구분', '거래유형'].some((k) => h === k || h.includes(k))
    );
    const merchantCol = headers.findIndex((h) =>
      ['내용', '거래내용', '가맹점', '가맹점명', '거래처', '적요', '거래적요', '보낸분/받는분', '상호'].some(
        (k) => h === k || h.includes(k)
      )
    );
    const categoryCol = headers.findIndex((h) =>
      ['카테고리', '분류', '태그'].some((k) => h === k || h.includes(k))
    );
    const memoCol = headers.findIndex((h) =>
      ['메모', '비고', '상세'].some((k) => h === k || h.includes(k))
    );

    return {
      headerRowIndex: r,
      dateCol,
      typeCol,
      methodCol,
      amountCol,
      incomeCol,
      expenseCol,
      merchantCol,
      categoryCol,
      memoCol,
    };
  }
  return null;
}

function sameCalendarDay(aMs: number, bMs: number): boolean {
  const a = new Date(aMs);
  const b = new Date(bMs);
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

/**
 * [교차 출처 중복 판별]
 * 기존 거래(푸시 알림/수동 입력/이전 엑셀)와 신규 엑셀 행이 동일한 실거래인지 판단한다.
 * - 1순위: 동일 엑셀 재업로드 시 `dedupKey` 완전 일치
 * - 2순위: 유형과 금액이 같고, 시각 차이가 3분 이내인 경우 (푸시 수신 지연/초 단위 오차 허용)
 * - 3순위: 같은 날짜이면서 정규화한 상호명이 포함 관계인 경우 (시간 정보가 없는 엑셀 양식 대응)
 */
function isCrossSourceMatch(
  existing: LedgerTransaction,
  candidate: LedgerTransaction,
  hasTime: boolean
): boolean {
  if (
    existing.dedupKey === candidate.dedupKey ||
    existing.mergedDedupKeys?.includes(candidate.dedupKey)
  ) {
    return true;
  }
  if (existing.type !== candidate.type || existing.amount !== candidate.amount) return false;

  if (hasTime && Math.abs(existing.timestampMillis - candidate.timestampMillis) <= 3 * 60_000) {
    return true;
  }

  if (sameCalendarDay(existing.timestampMillis, candidate.timestampMillis)) {
    const a = normalizeMerchant(existing.title);
    const b = normalizeMerchant(candidate.title);
    if (a && b && (a === b || a.includes(b) || b.includes(a))) {
      return true;
    }
  }
  return false;
}

/**
 * [시트 파싱 및 1:1 소비 매칭 엔진]
 * - 호출 주체: `readAndImportExcelFile`이 서버 응답 시트 배열을 받은 직후 호출한다.
 * - 왜 `consumedIds` Set을 이용한 1:1 매칭을 사용하는가?:
 *   만약 오늘 편의점에서 1,500원짜리 생수를 오전/오후에 두 번 샀는데, 오전에 1건만 푸시로 저장되어 있고
 *   저녁에 엑셀로 2건을 불러온다고 가정하자. 단순 `.some()`으로 중복 체크하면 엑셀의 2건 모두
 *   오전의 1건과 매칭되어 오후 결제까지 누락되는 문제가 생긴다.
 *   `consumedIds`에 이미 매칭된 기존 거래 ID를 기록(소비)하면, 1번째 행은 스킵되고 2번째 행은
 *   정상적으로 신규 등록되어 데이터 무결성을 지킬 수 있다.
 */
export function parseTransactionsFromSheets(
  sheets: ParsedSheetPayload['sheets'],
  existingTransactions: LedgerTransaction[]
): ExcelImportSummary {
  const parsedRows: Array<{ tx: LedgerTransaction; hasTime: boolean }> = [];

  for (const sheet of sheets) {
    const colMap = detectColumnMap(sheet.rows);
    if (!colMap) continue;

    for (let r = colMap.headerRowIndex + 1; r < sheet.rows.length; r += 1) {
      const row = sheet.rows[r];
      if (!Array.isArray(row)) continue;

      const parsedDate = parseExcelDateCell(row[colMap.dateCol]);
      if (!parsedDate) continue;

      const rawTypeStr = colMap.typeCol >= 0 ? String(row[colMap.typeCol] ?? '').trim() : '';
      let type: TransactionType | null = null;
      let amount = 0;

      if (colMap.expenseCol >= 0 || colMap.incomeCol >= 0) {
        const expVal = colMap.expenseCol >= 0 ? parseNumericAmount(row[colMap.expenseCol]) : null;
        const incVal = colMap.incomeCol >= 0 ? parseNumericAmount(row[colMap.incomeCol]) : null;
        if (expVal !== null && Math.abs(expVal) > 0) {
          type = 'EXPENSE';
          amount = Math.round(Math.abs(expVal));
        } else if (incVal !== null && Math.abs(incVal) > 0) {
          type = 'INCOME';
          amount = Math.round(Math.abs(incVal));
        }
      }

      if (amount === 0 && colMap.amountCol >= 0) {
        const rawAmt = parseNumericAmount(row[colMap.amountCol]);
        if (rawAmt !== null && rawAmt !== 0) {
          amount = Math.round(Math.abs(rawAmt));
          if (rawAmt < 0) {
            type = 'EXPENSE';
          } else if (
            ['입금', '이체입금', '이자', '환급', '수입', '캐시백'].some((k) =>
              rawTypeStr.includes(k)
            )
          ) {
            type = 'INCOME';
          } else if (
            ['출금', '결제', '승인', '지급', '체크카드', '이체출금', '송금', '지출'].some((k) =>
              rawTypeStr.includes(k)
            )
          ) {
            type = 'EXPENSE';
          } else {
            type = 'INCOME';
          }
        }
      }

      if (!type || amount <= 0) continue;

      const rawMerchant =
        colMap.merchantCol >= 0 ? String(row[colMap.merchantCol] ?? '').trim() : '';
      const rawMethod =
        colMap.methodCol >= 0 ? String(row[colMap.methodCol] ?? '').trim() : '';
      const rawCategory =
        colMap.categoryCol >= 0 ? String(row[colMap.categoryCol] ?? '').trim() : '';
      const rawMemo = colMap.memoCol >= 0 ? String(row[colMap.memoCol] ?? '').trim() : '';
      const title = (
        rawMerchant ||
        rawMethod ||
        rawTypeStr ||
        (type === 'INCOME' ? '카카오뱅크 입금' : '카카오뱅크 출금')
      ).slice(0, 50);

      const isPdfSheet = sheet.name.toLowerCase().includes('pdf');
      const dedupKey = `${isPdfSheet ? 'pdf' : 'xls'}_${fnv1a(
        `${sheet.name}|${r}|${parsedDate.millis}|${type}|${amount}|${title}`
      )}`;

      parsedRows.push({
        hasTime: parsedDate.hasTime,
        tx: {
          id: `${isPdfSheet ? 'pdf' : 'xls'}_${Date.now()}_${r}_${Math.random()
            .toString(36)
            .slice(2, 6)}`,
          title,
          amount,
          type,
          category: rawCategory || inferCategory(title, type),
          timestampMillis: parsedDate.millis,
          source: isPdfSheet ? 'PDF_IMPORT' : 'EXCEL_IMPORT',
          dedupKey,
          memo: rawMemo || rawMethod || (isPdfSheet ? 'PDF 리포트 불러오기' : '엑셀 거래내역 불러오기'),
        },
      });
    }
  }

  // 1:1 소비 매칭(consumedIds): 동일 상호/금액 재결제는 보존하면서 기존 푸시 알림과의 중복만 정확히 걸러낸다.
  const consumedIds = new Set<string>();
  const imported: LedgerTransaction[] = [];
  let skippedDuplicates = 0;

  for (const item of parsedRows) {
    const match = existingTransactions.find(
      (ex) => !consumedIds.has(ex.id) && isCrossSourceMatch(ex, item.tx, item.hasTime)
    );
    if (match) {
      consumedIds.add(match.id);
      skippedDuplicates += 1;
    } else {
      imported.push(item.tx);
    }
  }

  return {
    totalParsed: parsedRows.length,
    imported,
    skippedDuplicates,
  };
}

/**
 * [대용량 안전 인코딩] ArrayBuffer → Base64 문자열
 * - 왜 32KB(`0x8000`) 청크 단위로 잘라 변환하는가?:
 *   `String.fromCharCode(...bytes)`를 전체 배열에 한 번에 전개 연산자(...)로 넘기면,
 *   파일이 10만 바이트를 넘을 때 자바스크립트 엔진의 함수 호출 스택(Call Stack) 한도를 초과해
 *   `RangeError: Maximum call stack size exceeded` 런타임 크래시가 발생한다.
 *   청크 루프를 돌면 어떤 크기의 엑셀 파일이든 스택 오버플로 없이 안전하게 Base64로 인코딩된다.
 */
function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function bytesToLatin1(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let out = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    out += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return out;
}

function formatPdfTimestamp(ms: number): string {
  const d = new Date(ms);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  const sec = String(d.getSeconds()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${min}:${sec}`;
}

/**
 * [오프라인 PDF 추출기]
 * 월간살림(MonthlyBudget)에서 내보낸 PDF 메타데이터(`MONTHLY_BUDGET_LEDGER_V1:...` 또는 구버전 `CLEAR_BALANCE_LEDGER_V1:...`)를
 * 서버 없이 클라이언트 바이너리에서 직접 복원합니다.
 */
function parseEmbeddedPdfOffline(bytes: Uint8Array): ParsedSheetPayload['sheets'] {
  const rawLatin = bytesToLatin1(bytes);
  const markerMatch = rawLatin.match(
    /(?:MONTHLY_BUDGET_LEDGER_V1|CLEAR_BALANCE_LEDGER_V1):([A-Za-z0-9+/=]+)/
  );
  if (markerMatch && markerMatch[1]) {
    try {
      const bin = atob(markerMatch[1]);
      const utf8Bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) {
        utf8Bytes[i] = bin.charCodeAt(i);
      }
      const jsonStr = new TextDecoder('utf-8').decode(utf8Bytes);
      const parsed = JSON.parse(jsonStr) as {
        transactions?: Array<{
          t?: unknown;
          a?: unknown;
          y?: unknown;
          c?: unknown;
          ts?: unknown;
          m?: unknown;
        }>;
      };
      if (Array.isArray(parsed?.transactions)) {
        const rows: unknown[][] = [['거래일시', '구분', '거래금액', '내용', '카테고리', '메모']];
        for (const item of parsed.transactions) {
          const title = typeof item.t === 'string' ? item.t.trim() : '';
          const amount = typeof item.a === 'number' && Number.isFinite(item.a) ? item.a : 0;
          const txType = item.y === 'INCOME' ? '입금' : '출금';
          const category = typeof item.c === 'string' ? item.c.trim() : '';
          const ts = typeof item.ts === 'number' && Number.isFinite(item.ts) ? item.ts : Date.now();
          const memo = typeof item.m === 'string' ? item.m.trim() : '';
          if (amount > 0 && title) {
            rows.push([formatPdfTimestamp(ts), txType, amount, title, category, memo]);
          }
        }
        if (rows.length > 1) {
          return [{ name: 'MonthlyBudget_PDF', rows }];
        }
      }
    } catch {
      // 손상된 메타데이터는 아래 텍스트/서버 폴백으로 이어갑니다.
    }
  }
  return [];
}

function workbookToSheets(workbook: XLSX.WorkBook): ParsedSheetPayload['sheets'] {
  return workbook.SheetNames.map((name) => {
    const sheet = workbook.Sheets[name];
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      raw: true,
      defval: '',
    });
    return { name, rows };
  });
}

/**
 * [100% 오프라인 클라이언트 파일 임포트 진입점]
 * 서버(`/api/excel/parse`) 없이 기기 내부에서 바로 CSV, 일반 엑셀, 암호화 엑셀, 월간살림 PDF를 파싱합니다.
 */
export async function readAndImportExcelFile(params: {
  file: File;
  password: string;
  existingTransactions: LedgerTransaction[];
}): Promise<ExcelImportSummary> {
  const buffer = await params.file.arrayBuffer();
  const rawBytes = new Uint8Array(buffer);
  const lowerName = params.file.name.trim().toLowerCase();

  const isPdfFile =
    (rawBytes.length >= 5 &&
      rawBytes[0] === 0x25 &&
      rawBytes[1] === 0x50 &&
      rawBytes[2] === 0x44 &&
      rawBytes[3] === 0x46 &&
      rawBytes[4] === 0x2d) ||
    lowerName.endsWith('.pdf');

  let sheets: ParsedSheetPayload['sheets'] = [];

  if (isPdfFile) {
    sheets = parseEmbeddedPdfOffline(rawBytes);

    // 외부 타사 PDF 등 임베디드 데이터가 없는 경우에만 온라인 서버가 켜져 있을 때 보조 파싱 시도
    if (sheets.length === 0 && typeof navigator !== 'undefined' && navigator.onLine) {
      try {
        const response = await fetch('/api/excel/parse', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fileName: params.file.name,
            dataBase64: arrayBufferToBase64(buffer),
            password: params.password,
          }),
        });
        if (response.ok) {
          const payload = await response.json();
          if (Array.isArray(payload?.sheets)) {
            sheets = payload.sheets;
          }
        }
      } catch {
        // 오프라인/무서버 APK 환경에서는 서버 요청 실패를 무시합니다.
      }
    }

    if (sheets.length === 0) {
      throw new Error(
        '월간살림에서 내보낸 PDF 리포트만 오프라인에서 바로 불러올 수 있습니다. 외부 PDF는 엑셀(.xlsx/.csv) 파일로 변환해 주세요.'
      );
    }
  } else {
    const encrypted = isEncryptedExcelBytes(rawBytes);

    if (encrypted) {
      let decryptedBytes: Uint8Array | null = null;
      try {
        decryptedBytes = await decryptExcelBytesOffline(rawBytes, params.password);
      } catch (err) {
        if (err instanceof ClientExcelCryptoError && err.code !== 'UNSUPPORTED_ENCRYPTION') {
          throw err;
        }
        // Android APK 네이티브 브리지(Apache POI)가 연결되어 있으면 레거시 암호화 포맷도 로컬 복호화 시도
        type DecryptBridge = {
          decryptExcelBase64?: (b64: string, pw: string) => string;
        };
        const win = window as unknown as {
          MonthlyBudgetAndroid?: DecryptBridge;
          ClearBalanceAndroid?: DecryptBridge;
        };
        const androidBridge = win.MonthlyBudgetAndroid ?? win.ClearBalanceAndroid;
        if (androidBridge?.decryptExcelBase64) {
          const nativeRes = JSON.parse(
            androidBridge.decryptExcelBase64(arrayBufferToBase64(buffer), params.password)
          ) as { ok?: boolean; base64?: string; message?: string };
          if (nativeRes.ok && nativeRes.base64) {
            const bin = atob(nativeRes.base64);
            const arr = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i += 1) arr[i] = bin.charCodeAt(i);
            decryptedBytes = arr;
          } else {
            throw new Error(nativeRes.message || '비밀번호가 일치하지 않거나 복호화할 수 없습니다.');
          }
        } else if (err instanceof Error) {
          throw err;
        }
      }

      if (!decryptedBytes) {
        throw new Error('암호화된 엑셀 파일을 복호화하지 못했습니다.');
      }
      const workbook = XLSX.read(decryptedBytes, {
        type: 'array',
        cellDates: false,
        raw: true,
      });
      sheets = workbookToSheets(workbook);
    } else if (lowerName.endsWith('.csv')) {
      let csvText: string;
      try {
        csvText = new TextDecoder('utf-8', { fatal: true }).decode(rawBytes);
      } catch {
        csvText = new TextDecoder('euc-kr').decode(rawBytes);
      }
      csvText = csvText.replace(/^\uFEFF/, '');
      const workbook = XLSX.read(csvText, {
        type: 'string',
        cellDates: false,
        raw: true,
      });
      sheets = workbookToSheets(workbook);
    } else {
      const workbook = XLSX.read(rawBytes, {
        type: 'array',
        cellDates: false,
        raw: true,
      });
      sheets = workbookToSheets(workbook);
    }
  }

  const summary = parseTransactionsFromSheets(sheets, params.existingTransactions);
  return {
    ...summary,
    fileType: isPdfFile ? 'pdf' : 'excel',
    fileName: params.file.name,
  };
}
