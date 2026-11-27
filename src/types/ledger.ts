/**
 * ============================================================================
 * [모듈] 가계부 핵심 도메인 타입 및 상수 정의 (ledger.ts)
 * ============================================================================
 * 1. 존재 이유:
 *    UI 컴포넌트, 파서, 엑셀 임포터, 상태 관리(App.tsx)가 서로 다른 파일에 분리되어
 *    있으므로, 모두가 공유하는 "거래 데이터의 표준 약속(Schema)"을 한 곳에 고정하기 위해 존재한다.
 * 2. 담당 역할 및 책임:
 *    - 거래 유형(수입/지출), 기본/사용자 정의 카테고리, 데이터 출처, 월별 요약 구조 정의
 * 3. 다른 모듈과의 관계:
 *    - kakaoBankParser.ts / excelImporter.ts: 외부 데이터를 이 모듈의 타입 형태로 정규화한다.
 *    - App.tsx / StitchViews.tsx / 각 모달: 이 타입을 기반으로 상태를 저장하고 화면을 그린다.
 * 4. 분리 이유 및 설계 의도:
 *    타입을 UI나 파서 내부에 섞어 두면 순환 참조(Circular Dependency)가 발생하고
 *    필드 하나를 수정할 때 여러 파일을 추적해야 한다. 별도 파일로 분리해 단일 진실 공급원(SSOT)을 유지한다.
 * ============================================================================
 */

/**
 * 거래의 현금 흐름 방향을 나타내는 유니온 타입.
 * - boolean(`isExpense`) 대신 문자열 리터럴 유니온을 사용하면, 호출부에서 의미를 즉시 파악할 수 있고
 *   추후 'TRANSFER'(이체) 같은 3번째 상태가 추가되어도 확장하기 쉽다.
 */
export type TransactionType = 'INCOME' | 'EXPENSE';

/**
 * 앱에 기본 내장된 표준 카테고리 목록.
 * 자동 분류 알고리즘(inferCategory)과 기본 SVG 아이콘 매핑이 이 리터럴 값들에 의존하므로
 * 오탈자 방지를 위해 고정된 유니온 타입으로 선언한다.
 */
export type DefaultCategory =
  | '식비'
  | '카페/간식'
  | '편의점'
  | '쇼핑'
  | '교통'
  | '의료/건강'
  | '기타'
  | '급여/수입';

/**
 * 기본 카테고리 + 사용자가 직접 추가한 커스텀 태그 이름을 모두 허용하는 확장 가능 타입.
 * - 원리: 단순히 `DefaultCategory | string`으로 쓰면 TypeScript 컴파일러가 전체를 `string`으로
 *   축약(Widening)하여 IDE 자동완성 기능을 잃어버린다.
 * - `(string & {})` 트릭을 사용하면 임의의 문자열을 허용하면서도, 기본 카테고리 8종에 대한
 *   IDE 자동완성과 타입 힌트를 그대로 살릴 수 있다.
 */
export type TransactionCategory = DefaultCategory | (string & {});

/**
 * 사용자가 직접 만든 카테고리 태그의 메타데이터.
 * 기본 카테고리는 고정 SVG와 테마 색상을 쓰지만, 커스텀 태그는 사용자가 고른 아이콘 키와
 * RGB 색상을 함께 저장해야 하므로 별도 객체로 관리한다.
 */
export interface CustomCategoryTag {
  name: string;
  iconKey: string;
  rgb: { r: number; g: number; b: number };
}

/**
 * 거래가 가계부에 유입된 경로(출처).
 * 동일한 결제가 푸시 알림과 은행 엑셀 파일 양쪽에서 들어왔을 때
 * 중복 병합 전략을 판단하거나 메모 기본값을 결정하는 근거로 활용한다.
 */
export type TransactionSource =
  | 'KAKAOBANK_PUSH'
  | 'SAMSUNG_PAY'
  | 'EXCEL_IMPORT'
  | 'PDF_IMPORT'
  | 'MANUAL';

/**
 * 가계부의 최소 단위인 개별 거래 내역 모델.
 * - id: React 리스트 key 및 수정/삭제 식별용 고유 ID (UI 인스턴스 식별자)
 * - dedupKey: 동일 알림의 재전송·갱신 여부를 판별하기 위한 내용 기반 해시 키
 * - mergedDedupKeys: 카카오뱅크+삼성페이 등 복수 앱에서 묶여 등록된 경우 원본 해시 목록
 * - timestampMillis: Date 객체 대신 숫자(Unix Epoch ms)로 보관하여 JSON 직렬화/역직렬화 및
 *   시간순 정렬(`b - a`)과 범위 비교를 단순하고 빠르게 수행한다.
 * - needsConfirmation: 푸시 텍스트에서 금액이나 입출금 구분을 확신하지 못했을 때 true가 되며,
 *   사용자가 모달에서 확인하기 전까지 일괄 등록을 막는 안전장치 역할을 한다.
 */
export interface LedgerTransaction {
  id: string;
  title: string;
  amount: number;
  type: TransactionType;
  category: TransactionCategory;
  timestampMillis: number;
  source: TransactionSource;
  dedupKey: string;
  mergedDedupKeys?: string[];
  /** 여러 결제를 '하나로 합치기' 했을 때 나중에 '세분화(원복)' 시 되돌릴 원본 거래 스냅샷 */
  mergedOriginals?: LedgerTransaction[];
  memo?: string;
  needsConfirmation?: boolean;
}

/**
 * 설정 화면에서 예약하는 매월 자동 PDF 내보내기 설정 모델.
 * - dayOfMonth: 1~28일 또는 31(말일 의미)
 */
export interface AutoExportConfig {
  enabled: boolean;
  dayOfMonth: number;
  downloadLocal: boolean;
  sendViaGmail: boolean;
  lastRunYm?: string;
}

/**
 * 여러 결제 내역을 하나로 합치기(Merge) 할 때 전달하는 확정 페이로드입니다.
 */
export interface MergeTransactionsPayload {
  title: string;
  amount: number;
  type: TransactionType;
  category: TransactionCategory;
  timestampMillis: number;
  memo?: string;
}

/**
 * 결제 등록 또는 수정 시 "다음에도 기억" 옵션으로 저장하는 거래처명 자동 치환 규칙입니다.
 */
export interface MerchantNameMapping {
  id: string;
  fromName: string;
  toName: string;
  updatedAt: number;
}

/**
 * 매월 반복되는 고정결제(예: ChatGPT, 유튜브 프리미엄 등)를 다음번 감지 시
 * 확인 모달을 거치지 않고 자동으로 가계부에 등록하기 위한 규칙입니다.
 */
export interface AutoRegisterRule {
  id: string;
  merchantName: string;
  originalMerchantName?: string;
  amount: number;
  type: TransactionType;
  category: TransactionCategory;
  enabled: boolean;
  createdAt: number;
  lastAutoRegisteredAt?: number;
}

/**
 * 가장 최근 파일 불러오기(엑셀/CSV/PDF)의 거래 ID 목록을 추적해
 * 이후 등록된 결제는 유지한 채 해당 불러오기분만 되돌릴 수 있도록 보관합니다.
 */
export interface LastImportBatch {
  batchId: string;
  importedIds: string[];
  fileName: string;
  fileType: 'pdf' | 'excel';
  importedAt: number;
}

/**
 * 지출 내역 필터 칩과 지출 분류 UI에서 순회할 기본 지출 카테고리 배열.
 * '급여/수입'을 의도적으로 제외하여 지출 입력 화면에서 수입 항목이 섞이지 않도록 분리했다.
 */
export const EXPENSE_CATEGORIES: DefaultCategory[] = [
  '식비',
  '카페/간식',
  '편의점',
  '쇼핑',
  '교통',
  '의료/건강',
  '기타',
];

/**
 * 지출 카테고리에 수입 카테고리까지 포함한 전체 기본 카테고리 배열.
 * 거래 상세 수정 화면처럼 수입/지출 구분 없이 카테고리를 조회해야 하는 곳에서 사용한다.
 */
export const ALL_CATEGORIES: DefaultCategory[] = [
  ...EXPENSE_CATEGORIES,
  '급여/수입',
];

/**
 * 월별 통계 막대/점유율 차트에서 기본 카테고리를 시각적으로 구분하기 위한 순차 팔레트.
 * 커스텀 태그는 본인이 지정한 RGB 값을 쓰고, 기본 카테고리는 지출 비중 순위에 따라 이 배열의 색상을 배정받는다.
 */
export const CATEGORY_BAR_COLORS = [
  '#059669',
  '#047857',
  '#2563eb',
  '#94a3b8',
  '#0284c7',
  '#e11d48',
  '#64748b',
];

/**
 * 월별 지출 분석 화면에서 카테고리별 합계와 차지 비율(%)을 표현하는 집계 항목.
 * ratio(0~1 소수)와 pct(0~100 반올림 정수)를 함께 두어, 차트 너비 계산과 텍스트 표기를 일관되게 처리한다.
 */
export interface CategoryBreakdownItem {
  category: TransactionCategory;
  amount: number;
  pct: number;
  ratio: number;
  color: string;
}

/**
 * 특정 연/월에 대해 미리 집계(Pre-aggregated)된 가계부 요약 스냅샷.
 * 각 화면 컴포넌트(홈, 내역, 달력, 월별 추이)가 매번 전체 거래를 필터링·합산하지 않고,
 * 상위에서 계산된 이 구조체만 받아 렌더링하도록 책임을 분리한다.
 */
export interface MonthlySummary {
  year: number;
  month: number;
  totalIncome: number;
  totalExpense: number;
  transactions: LedgerTransaction[];
  categoryBreakdown: CategoryBreakdownItem[];
}
