/**
 * ============================================================================
 * [유틸리티] 카카오뱅크 알림 파싱, 카테고리 추론 및 월별 집계 (kakaoBankParser.ts)
 * ============================================================================
 * 1. 존재 이유:
 *    카카오뱅크 푸시 알림 같은 비정형 자연어 텍스트를 가계부 도메인 객체(`LedgerTransaction`)로
 *    변환하고, 거래 배열을 월별 통계 스냅샷(`MonthlySummary`)으로 집계하는 순수 비즈니스 로직을 담당한다.
 * 2. 담당 역할 및 책임:
 *    - 알림 패키지 필터링 및 입출금 키워드 판별
 *    - 잔액 오인식 방지를 고려한 거래 금액 / 유형(입금·출금) / 가맹점명 추출
 *    - FNV-1a 해시 기반 중복 방지 키 생성
 *    - 월별 수입/지출 합계 및 카테고리 점유율 계산, 데모 시나리오 데이터 생성
 * 3. 다른 모듈과의 관계:
 *    - App.tsx: 월별 요약 계산, 초기 시드 데이터 생성, 금액 포맷팅에 사용
 *    - excelImporter.ts: 엑셀 거래처명의 카테고리 자동 추론(`inferCategory`) 재사용
 *    - 여러 뷰/모달: 통화 서식 함수(`formatKrw`) 공유
 * 4. 분리 이유:
 *    UI 렌더링과 파싱/집계 계산을 분리함으로써 브라우저 DOM 없이도 독립 테스트가 가능하며,
 *    추후 실제 Android 네이티브 파서(Kotlin)와 규칙을 일대일로 맞추기 쉽다.
 * ============================================================================
 */
import {
  CATEGORY_BAR_COLORS,
  CustomCategoryTag,
  LedgerTransaction,
  MonthlySummary,
  TransactionCategory,
  TransactionType,
} from '../types/ledger';

export const KAKAOBANK_PACKAGE = 'com.kakaobank.channel';
export const SAMSUNG_PAY_PACKAGES = [
  'com.samsung.android.spay',
  'com.samsung.android.samsungpay.gear',
] as const;

export type PushAppSource = 'KAKAOBANK_PUSH' | 'SAMSUNG_PAY';

/*
 * [정규표현식 설계 의도]
 * 은행/페이 알림 문구에는 "출금 12,500원 잔액 1,230,000원"처럼 두 개 이상의 금액이 함께 들어오거나,
 * 삼성페이처럼 "₩3,000 결제 완료" 형태로 원화 기호(₩)가 숫자 앞에 붙는 경우가 있다.
 * 따라서 ① 잔액/한도 구문을 통째로 지우는 `BALANCE_SEGMENT_REGEX`를 먼저 적용하고,
 * ② 거래 동사(출금/입금/결제 등)에 인접한 금액을 우선 매칭(`KEYWORD_AMOUNT_REGEX`)한 뒤,
 * ③ 그래도 단일 금액이 남을 때만 일반 금액 정규식(`AMOUNT_REGEX_GLOBAL`)으로 폴백한다.
 */
const AMOUNT_REGEX_GLOBAL =
  /(?:₩\s*([0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)|([0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)\s*원)/g;
const BALANCE_SEGMENT_REGEX =
  /(?:거래\s*후\s*잔액|잔액|잔여|누적|한도)\s*[:：]?\s*(?:₩\s*)?(?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)\s*원?/g;
const KEYWORD_AMOUNT_REGEX =
  /(출금|입금|결제\s*완료|결제|승인\s*완료|승인|이체출금|이체입금|송금|지급|환급|캐시백)\s*[:：]?\s*(?:₩\s*([0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)|([0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)\s*원)/g;

const INCOME_KEYWORDS = ['입금', '받았', '이체입금', '이자', '환급', '캐시백', '결제취소', '결제 취소', '승인취소'];
const EXPENSE_KEYWORDS = ['출금', '결제 완료', '결제완료', '결제', '승인 완료', '승인', '체크카드', '자동이체', '이체출금', '송금', '지급'];
const NOTIFICATION_FILTER_KEYWORDS = [...INCOME_KEYWORDS, ...EXPENSE_KEYWORDS];

/**
 * [알고리즘] FNV-1a 32비트 비암호화 해시 함수
 */
function fnv1aHash(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/** 안드로이드 알림의 패키지명이 카카오뱅크 공식 앱인지 확인한다. */
export function isKakaoBankPackage(packageName?: string | null): boolean {
  return packageName === KAKAOBANK_PACKAGE;
}

/** 안드로이드 알림의 패키지명이 삼성페이(삼성 월렛) 공식 앱인지 확인한다. */
export function isSamsungPayPackage(packageName?: string | null): boolean {
  return Boolean(packageName && (SAMSUNG_PAY_PACKAGES as readonly string[]).includes(packageName));
}

/** 패키지명으로부터 지원되는 결제 알림 앱 출처를 판별한다. */
export function detectNotificationAppSource(packageName?: string | null): PushAppSource | null {
  if (isKakaoBankPackage(packageName)) return 'KAKAOBANK_PUSH';
  if (isSamsungPayPackage(packageName)) return 'SAMSUNG_PAY';
  return null;
}

/**
 * 알림 제목과 본문에 실제 입금/출금/결제 관련 단어가 포함되어 있는지 2차 필터링한다.
 */
export function isDepositWithdrawalNotification(title: string, body: string): boolean {
  const combined = `${title} ${body}`.trim();
  if (!combined) return false;
  return NOTIFICATION_FILTER_KEYWORDS.some((kw) => combined.includes(kw));
}

/**
 * [유형 추론] 결합된 알림 문자열로부터 거래 유형('INCOME' | 'EXPENSE')을 판별한다.
 */
export function extractTransactionType(combinedText: string): TransactionType | null {
  if (/결제\s*취소|승인\s*취소|환급/.test(combinedText)) {
    return 'INCOME';
  }

  const hasExpense = EXPENSE_KEYWORDS.some((kw) => combinedText.includes(kw));
  const hasIncome = INCOME_KEYWORDS.some((kw) => combinedText.includes(kw));

  if (hasExpense && !hasIncome) return 'EXPENSE';
  if (hasIncome && !hasExpense) return 'INCOME';
  if (hasExpense && hasIncome) {
    const firstExpenseIdx = Math.min(
      ...EXPENSE_KEYWORDS.map((kw) => combinedText.indexOf(kw)).filter((idx) => idx >= 0)
    );
    const firstIncomeIdx = Math.min(
      ...INCOME_KEYWORDS.map((kw) => combinedText.indexOf(kw)).filter((idx) => idx >= 0)
    );
    const leadMatch = combinedText.match(
      /^(?:\[[^\]]+\]\s*)*?\[?(이체입금|이체출금|입금|출금|결제|승인)(?:\]|\s|:|$)/
    );
    if (leadMatch) {
      return INCOME_KEYWORDS.some((k) => leadMatch[1].includes(k)) ? 'INCOME' : 'EXPENSE';
    }
    if (firstExpenseIdx === firstIncomeIdx) return null;
    return null;
  }
  return null;
}

/**
 * [금액 추출] 잔액 문구를 제거한 뒤 실제 거래 금액(`원` 및 `₩` 표기 모두 지원)만 뽑아낸다.
 */
export function extractTransactionAmount(combinedText: string): number | null {
  const withoutBalance = combinedText.replace(BALANCE_SEGMENT_REGEX, ' ');

  const keywordMatches = Array.from(withoutBalance.matchAll(KEYWORD_AMOUNT_REGEX))
    .map((m) => Number((m[2] ?? m[3] ?? '').replace(/,/g, '')))
    .filter((n) => Number.isFinite(n) && n > 0);

  if (keywordMatches.length === 1) {
    return keywordMatches[0];
  }
  if (keywordMatches.length > 1) {
    const distinct = new Set(keywordMatches);
    return distinct.size === 1 ? keywordMatches[0] : null;
  }

  const fallbackMatches = Array.from(withoutBalance.matchAll(AMOUNT_REGEX_GLOBAL))
    .map((m) => Number((m[1] ?? m[2] ?? '').replace(/,/g, '')))
    .filter((n) => Number.isFinite(n) && n > 0);

  if (fallbackMatches.length === 1) {
    return fallbackMatches[0];
  }
  return null;
}

/**
 * [가맹점명 정제] 은행명·페이명·금액·잔액·마스킹 숫자·화살표(`→`)를 걷어내고 순수 상호명만 남긴다.
 * 예: "출금 10,000원 입출금통장(1983) → 카카오페이" -> "카카오페이"
 *     "₩3,000 결제 완료 우리동네아이스크림" -> "우리동네아이스크림"
 */
export function extractMerchantName(
  combinedText: string,
  type: TransactionType | null,
  source: PushAppSource = 'KAKAOBANK_PUSH'
): string {
  const cleaned = combinedText
    .replace(BALANCE_SEGMENT_REGEX, ' ')
    .replace(AMOUNT_REGEX_GLOBAL, ' ')
    .replace(
      /\[?(카카오뱅크|삼성페이|삼성\s*월렛|입출금통장|체크카드|결제\s*완료|승인\s*완료|결제\s*취소|입금|출금|자동이체|승인|결제|이체입금|이체출금|송금|지급)\]?/g,
      ' '
    )
    .replace(/\(\d{3,4}\)/g, ' ')
    .replace(/->|→|⇒/g, ' ')
    .replace(/[/|·:]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned) return cleaned.slice(0, 32);
  if (source === 'SAMSUNG_PAY') return '삼성페이 결제';
  if (type === 'INCOME') return '카카오뱅크 입금';
  if (type === 'EXPENSE') return '카카오뱅크 출금';
  return '거래처 확인 필요';
}

/**
 * [규칙 기반 카테고리 추론]
 */
export function inferCategory(merchant: string, type: TransactionType): TransactionCategory {
  if (type === 'INCOME') return '급여/수입';
  const m = merchant.toLowerCase();
  if (['gs25', 'cu', '세븐일레븐', '이마트24', '미니스톱', '편의점'].some((k) => m.includes(k))) {
    return '편의점';
  }
  if (
    ['스타벅스', '투썸', '이디야', '메가', '커피', '카페', '컴포즈', '빽다방', '아이스크림', '배스킨', '디저트', '베이커리', '파리바게뜨'].some((k) =>
      m.includes(k)
    )
  ) {
    return '카페/간식';
  }
  if (['배달의민족', '요기요', '쿠팡이츠', '김밥', '식당', '국밥', '맥도날드', '치킨', '버거', '마트', '이마트', '본죽', '비스트로'].some((k) => m.includes(k))) {
    return '식비';
  }
  if (['티머니', '카카오t', '카카오 t', '택시', '지하철', '버스', '코레일', '후불교통', '주유'].some((k) => m.includes(k))) {
    return '교통';
  }
  if (['무신사', '쿠팡', '네이버페이', '카카오페이', '올리브영', '다이소', '백화점', '교보문고', 'cgv'].some((k) => m.includes(k))) {
    return '쇼핑';
  }
  if (['병원', '약국', '의원', '치과'].some((k) => m.includes(k))) {
    return '의료/건강';
  }
  return '기타';
}

/**
 * [메인 파이프라인] 카카오뱅크 및 삼성페이 푸시 알림 1건을 정규화된 `LedgerTransaction` 객체로 변환한다.
 */
export function parseKakaoBankNotification(params: {
  packageName?: string;
  notificationKey?: string;
  title: string;
  body: string;
  postTimeMillis: number;
}): LedgerTransaction | null {
  const detectedSource: PushAppSource = params.packageName
    ? detectNotificationAppSource(params.packageName) ??
      (() => {
        return null as unknown as PushAppSource;
      })()
    : 'KAKAOBANK_PUSH';

  if (params.packageName && !detectedSource) {
    return null;
  }
  if (!isDepositWithdrawalNotification(params.title, params.body)) {
    return null;
  }

  const combined = [params.title.trim(), params.body.trim()].filter(Boolean).join(' ');
  if (!combined) return null;

  const type = extractTransactionType(combined);
  const amount = extractTransactionAmount(combined);
  const needsConfirmation = type === null || amount === null;
  const resolvedType: TransactionType = type ?? 'EXPENSE';
  const merchantTitle = extractMerchantName(combined, type, detectedSource);

  const secondBucket = Math.floor(params.postTimeMillis / 1000);
  const keyBase = params.notificationKey?.trim()
    ? `${detectedSource}|${params.notificationKey.trim()}|${secondBucket}|${type ?? 'UNKNOWN'}|${amount ?? 'UNKNOWN'}`
    : `${detectedSource}|anon|${secondBucket}|${type ?? 'UNKNOWN'}|${amount ?? 'UNKNOWN'}|${merchantTitle}`;
  const dedupKey = fnv1aHash(keyBase);

  return {
    id: `tx_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    title: merchantTitle,
    amount: amount ?? 0,
    type: resolvedType,
    category: inferCategory(merchantTitle, resolvedType),
    timestampMillis: params.postTimeMillis,
    source: detectedSource,
    dedupKey,
    memo: needsConfirmation
      ? '확인 필요 · 자동 감지'
      : detectedSource === 'SAMSUNG_PAY'
        ? '삼성페이 자동 감지'
        : '카카오뱅크 자동 승인 등록',
    needsConfirmation,
  };
}

/** 동일 결제 출처(또는 묶음 내역의 원본 키)가 기존 원장에 이미 존재하는지 검사한다. */
export function isDuplicateTransaction(
  existing: LedgerTransaction[],
  candidate: Pick<LedgerTransaction, 'dedupKey' | 'mergedDedupKeys'>
): boolean {
  const keys = [candidate.dedupKey, ...(candidate.mergedDedupKeys ?? [])];
  return existing.some(
    (item) =>
      keys.includes(item.dedupKey) ||
      Boolean(item.mergedDedupKeys?.some((mk) => keys.includes(mk)))
  );
}

/**
 * [월별 집계 엔진] 전체 거래 배열에서 특정 연·월에 해당하는 거래만 골라 통계 스냅샷을 계산한다.
 * - 호출 주체: `App.tsx`의 `useMemo`에서 현재 선택된 달(`activeSummary`)과 6개월 추이(`trendSummaries`)를 구할 때 호출된다.
 * - 내부 처리 순서:
 *   1. 해당 연/월 필터링 후 최신 거래가 상단에 오도록 내림차순 정렬
 *   2. 수입 총액과 지출 총액을 분리 합산 (카테고리 점유율은 순수 소비 기준이므로 지출만 대상)
 *   3. `Map`으로 카테고리별 금액을 누적하고 내림차순 정렬
 *   4. 커스텀 태그는 사용자 RGB 색상을 우선 적용하고, 기본 카테고리는 순위별 팔레트 색상 배정
 */
export function computeMonthlySummary(
  transactions: LedgerTransaction[],
  year: number,
  month: number,
  customTags: CustomCategoryTag[] = []
): MonthlySummary {
  const monthTxs = transactions
    .filter((tx) => {
      const d = new Date(tx.timestampMillis);
      return d.getFullYear() === year && d.getMonth() + 1 === month;
    })
    .sort((a, b) => b.timestampMillis - a.timestampMillis);

  let totalIncome = 0;
  let totalExpense = 0;
  const grouped = new Map<TransactionCategory, number>();

  for (let i = 0; i < monthTxs.length; i += 1) {
    const tx = monthTxs[i];
    if (tx.type === 'INCOME') {
      totalIncome += tx.amount;
    } else {
      totalExpense += tx.amount;
      grouped.set(tx.category, (grouped.get(tx.category) ?? 0) + tx.amount);
    }
  }

  const customColorByName = new Map<string, string>();
  for (let i = 0; i < customTags.length; i += 1) {
    const t = customTags[i];
    customColorByName.set(t.name, `rgb(${t.rgb.r}, ${t.rgb.g}, ${t.rgb.b})`);
  }

  const categoryBreakdown =
    totalExpense > 0
      ? Array.from(grouped.entries())
          .sort((a, b) => b[1] - a[1])
          .map(([category, amount], idx) => ({
            category,
            amount,
            ratio: amount / totalExpense,
            pct: Math.round((amount / totalExpense) * 100),
            color:
              customColorByName.get(category) ?? CATEGORY_BAR_COLORS[idx] ?? '#94a3b8',
          }))
      : [];

  return {
    year,
    month,
    totalIncome,
    totalExpense,
    transactions: monthTxs,
    categoryBreakdown,
  };
}

const KRW_FORMATTER = new Intl.NumberFormat('ko-KR');

/**
 * 숫자를 한국 원화 천 단위 쉼표 문자열(예: `1,250,000`)로 변환한다.
 * 모듈 레벨에 캐싱된 `Intl.NumberFormat` 인스턴스를 재사용하여 리스트 렌더링 비용을 최소화한다.
 */
export function formatKrw(amount: number): string {
  return KRW_FORMATTER.format(amount);
}

/**
 * [초기 시드 데이터 팩토리]
 * 첫 방문 시 빈 화면 대신 월별 추이 그래프와 게이지 상태를 즉시 확인할 수 있도록
 * `referenceDate` 기준으로 상대 오프셋(-5개월 ~ 이번 달) 거래 내역을 생성한다.
 * 날짜를 고정 상수 대신 `shiftMonth`로 동적 계산하므로 어느 시점에 앱을 열어도 "이번 달" 차트가 채워진다.
 */
export function createScenarioTransactions(
  preset: 'default' | 'overbudget_125' | 'zero_income',
  referenceDate: Date = new Date()
): LedgerTransaction[] {
  const year = referenceDate.getFullYear();
  const month = referenceDate.getMonth();

  const shiftMonth = (offset: number, day: number, hour: number, min: number) => {
    const d = new Date(year, month + offset, day, hour, min, 0);
    return d.getTime();
  };

  const previousMonths: LedgerTransaction[] = [
    {
      id: 'seed_m1_inc',
      title: '지난달 급여 입금',
      amount: 4_500_000,
      type: 'INCOME',
      category: '급여/수입',
      timestampMillis: shiftMonth(-1, 10, 9, 0),
      source: 'KAKAOBANK_PUSH',
      dedupKey: 'seed_m1_inc',
      memo: '정기 급여',
    },
    {
      id: 'seed_m1_food',
      title: '식비 정산',
      amount: 792_000,
      type: 'EXPENSE',
      category: '식비',
      timestampMillis: shiftMonth(-1, 15, 19, 0),
      source: 'KAKAOBANK_PUSH',
      dedupKey: 'seed_m1_food',
    },
    {
      id: 'seed_m1_shop',
      title: '쇼핑/생활 지출',
      amount: 748_000,
      type: 'EXPENSE',
      category: '쇼핑',
      timestampMillis: shiftMonth(-1, 18, 14, 0),
      source: 'KAKAOBANK_PUSH',
      dedupKey: 'seed_m1_shop',
    },
    {
      id: 'seed_m1_cafe',
      title: '카페/간식 정산',
      amount: 352_000,
      type: 'EXPENSE',
      category: '카페/간식',
      timestampMillis: shiftMonth(-1, 20, 15, 0),
      source: 'KAKAOBANK_PUSH',
      dedupKey: 'seed_m1_cafe',
    },
    {
      id: 'seed_m1_trans',
      title: '교통/기타 정산',
      amount: 308_000,
      type: 'EXPENSE',
      category: '교통',
      timestampMillis: shiftMonth(-1, 22, 9, 0),
      source: 'KAKAOBANK_PUSH',
      dedupKey: 'seed_m1_trans',
    },
    {
      id: 'seed_m2_exp',
      title: '2개월 전 지출 합계',
      amount: 2_400_000,
      type: 'EXPENSE',
      category: '식비',
      timestampMillis: shiftMonth(-2, 15, 12, 0),
      source: 'KAKAOBANK_PUSH',
      dedupKey: 'seed_m2_exp',
    },
    {
      id: 'seed_m3_exp',
      title: '3개월 전 지출 합계',
      amount: 1_850_000,
      type: 'EXPENSE',
      category: '쇼핑',
      timestampMillis: shiftMonth(-3, 15, 12, 0),
      source: 'KAKAOBANK_PUSH',
      dedupKey: 'seed_m3_exp',
    },
    {
      id: 'seed_m4_exp',
      title: '4개월 전 지출 합계',
      amount: 2_100_000,
      type: 'EXPENSE',
      category: '식비',
      timestampMillis: shiftMonth(-4, 15, 12, 0),
      source: 'KAKAOBANK_PUSH',
      dedupKey: 'seed_m4_exp',
    },
    {
      id: 'seed_m5_exp',
      title: '5개월 전 지출 합계',
      amount: 1_900_000,
      type: 'EXPENSE',
      category: '식비',
      timestampMillis: shiftMonth(-5, 15, 12, 0),
      source: 'KAKAOBANK_PUSH',
      dedupKey: 'seed_m5_exp',
    },
  ];

  if (preset === 'overbudget_125') {
    return [
      {
        id: 'seed_over_inc',
        title: '월 급여 입금',
        amount: 2_000_000,
        type: 'INCOME',
        category: '급여/수입',
        timestampMillis: shiftMonth(0, 10, 9, 0),
        source: 'KAKAOBANK_PUSH',
        dedupKey: 'seed_over_inc',
        memo: '카카오뱅크 급여 통장',
      },
      {
        id: 'seed_over_1',
        title: '삼성카드 대금 결제',
        amount: 1_120_000,
        type: 'EXPENSE',
        category: '쇼핑',
        timestampMillis: shiftMonth(0, 20, 14, 20),
        source: 'KAKAOBANK_PUSH',
        dedupKey: 'seed_over_1',
        memo: '월간 카드 일시불 정산',
      },
      {
        id: 'seed_over_2',
        title: '올리브 이탈리안 비스트로',
        amount: 760_000,
        type: 'EXPENSE',
        category: '식비',
        timestampMillis: shiftMonth(0, 19, 18, 50),
        source: 'KAKAOBANK_PUSH',
        dedupKey: 'seed_over_2',
        memo: '외식 및 모임 회식',
      },
      {
        id: 'seed_over_3',
        title: '스타벅스 강남역점',
        amount: 320_000,
        type: 'EXPENSE',
        category: '카페/간식',
        timestampMillis: shiftMonth(0, 18, 8, 45),
        source: 'KAKAOBANK_PUSH',
        dedupKey: 'seed_over_3',
        memo: '출근길 커피 누적',
      },
      {
        id: 'seed_over_4',
        title: '후불교통 대중교통',
        amount: 300_000,
        type: 'EXPENSE',
        category: '교통',
        timestampMillis: shiftMonth(0, 16, 23, 0),
        source: 'KAKAOBANK_PUSH',
        dedupKey: 'seed_over_4',
        memo: '지하철 및 버스 통합 이용',
      },
      ...previousMonths,
    ];
  }

  if (preset === 'zero_income') {
    return [
      {
        id: 'seed_zero_1',
        title: '순대국밥',
        amount: 10_000,
        type: 'EXPENSE',
        category: '식비',
        timestampMillis: shiftMonth(0, 20, 12, 30),
        source: 'KAKAOBANK_PUSH',
        dedupKey: 'seed_zero_1',
        memo: '직장 동료들과 순대국 점심',
      },
      {
        id: 'seed_zero_2',
        title: '스타벅스 강남역점',
        amount: 5_800,
        type: 'EXPENSE',
        category: '카페/간식',
        timestampMillis: shiftMonth(0, 20, 8, 45),
        source: 'KAKAOBANK_PUSH',
        dedupKey: 'seed_zero_2',
        memo: '출근길 아이스 아메리카노',
      },
      {
        id: 'seed_zero_3',
        title: 'GS25 서초점',
        amount: 6_500,
        type: 'EXPENSE',
        category: '편의점',
        timestampMillis: shiftMonth(0, 19, 7, 20),
        source: 'KAKAOBANK_PUSH',
        dedupKey: 'seed_zero_3',
        memo: '생수 및 아침 샌드위치',
      },
      {
        id: 'seed_zero_4',
        title: '쿠팡 생활용품 로켓와우',
        amount: 38_500,
        type: 'EXPENSE',
        category: '쇼핑',
        timestampMillis: shiftMonth(0, 18, 19, 10),
        source: 'KAKAOBANK_PUSH',
        dedupKey: 'seed_zero_4',
        memo: '화장지 및 생활용품',
      },
      ...previousMonths,
    ];
  }

  // Default matching Stitch code_7792ad8d.html & screen_16347c3d.png (Total Expense 2,150,000원 / Income 4,500,000원)
  return [
    {
      id: 'seed_cur_inc',
      title: '월 급여 입금',
      amount: 4_500_000,
      type: 'INCOME',
      category: '급여/수입',
      timestampMillis: shiftMonth(0, 10, 9, 0),
      source: 'KAKAOBANK_PUSH',
      dedupKey: 'seed_cur_inc',
      memo: '카카오뱅크 급여 통장',
    },
    {
      id: '101',
      title: '순대국밥',
      amount: 10_000,
      type: 'EXPENSE',
      category: '식비',
      timestampMillis: shiftMonth(0, 20, 12, 30),
      source: 'KAKAOBANK_PUSH',
      dedupKey: 'seed_101',
      memo: '직장 동료들과 순대국 점심',
    },
    {
      id: '102',
      title: '스타벅스 강남역점',
      amount: 5_800,
      type: 'EXPENSE',
      category: '카페/간식',
      timestampMillis: shiftMonth(0, 20, 8, 45),
      source: 'KAKAOBANK_PUSH',
      dedupKey: 'seed_102',
      memo: '출근길 아이스 아메리카노',
    },
    {
      id: '103',
      title: 'GS25 서초점',
      amount: 6_500,
      type: 'EXPENSE',
      category: '편의점',
      timestampMillis: shiftMonth(0, 20, 7, 20),
      source: 'KAKAOBANK_PUSH',
      dedupKey: 'seed_103',
      memo: '생수 및 아침 샌드위치',
    },
    {
      id: '104',
      title: '쿠팡 생활용품 로켓와우',
      amount: 580_000,
      type: 'EXPENSE',
      category: '쇼핑',
      timestampMillis: shiftMonth(0, 19, 19, 10),
      source: 'KAKAOBANK_PUSH',
      dedupKey: 'seed_104',
      memo: '화장지 및 생활용품',
    },
    {
      id: '105',
      title: '후불교통 대중교통',
      amount: 293_500,
      type: 'EXPENSE',
      category: '교통',
      timestampMillis: shiftMonth(0, 19, 23, 0),
      source: 'KAKAOBANK_PUSH',
      dedupKey: 'seed_105',
      memo: '지하철 및 버스 통합 이용',
    },
    {
      id: '107',
      title: '올리브 이탈리안 비스트로',
      amount: 894_000,
      type: 'EXPENSE',
      category: '식비',
      timestampMillis: shiftMonth(0, 18, 18, 50),
      source: 'KAKAOBANK_PUSH',
      dedupKey: 'seed_107',
      memo: '주말 저녁 파스타 외식 및 식비',
    },
    {
      id: '108',
      title: 'CGV 영화관',
      amount: 22_000,
      type: 'EXPENSE',
      category: '쇼핑',
      timestampMillis: shiftMonth(0, 16, 20, 15),
      source: 'KAKAOBANK_PUSH',
      dedupKey: 'seed_108',
      memo: '심야 영화 티켓',
    },
    {
      id: '111',
      title: '투썸플레이스',
      amount: 338_200,
      type: 'EXPENSE',
      category: '카페/간식',
      timestampMillis: shiftMonth(0, 10, 17, 30),
      source: 'KAKAOBANK_PUSH',
      dedupKey: 'seed_111',
      memo: '디저트 및 모임 카페 정산',
    },
    ...previousMonths,
  ];
}
