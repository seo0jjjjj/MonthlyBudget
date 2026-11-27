/**
 * ============================================================================
 * [루트 컴포넌트] 애플리케이션 상태 저장소 및 화면·모달 오케스트레이터 (App.tsx)
 * ============================================================================
 * 1. 존재 이유:
 *    홈·내역·달력·월별 추이의 4개 탭과 8종의 모달(내역 추가/수정/분할, 태그 추가,
 *    카카오뱅크 감지 등록, 월 선택, 예산 설정, 환경설정)이 모두 동일한 거래 목록과
 *    예산·커스텀 태그 상태를 실시간 공유해야 한다.
 * 2. 담당 역할 및 책임:
 *    - `localStorage` 영속 상태 초기화 및 변경 시 자동 동기화(거래, 예산, 태그, 다크모드, 물 효과, 대기 푸시)
 *    - 선택 연·월에 따른 월별 통계(`activeSummary`) 및 최근 6개월 추이(`trendSummaries`) 메모이제이션
 *    - Pull-to-Refresh(당겨서 새로고침) 터치/마우스 물리 제스처 이벤트 관리
 *    - 거래 CRUD, 세분화(Split), 커스텀 태그 삭제 시 '기타' 이관, 엑셀 대량 병합 처리
 * 3. 설계 의도:
 *    하위 뷰나 모달에 상태를 분산시키면 화면 전환 시 데이터가 어긋나는 문제(State Desync)가 발생한다.
 *    따라서 단일 진실 공급원(SSOT)을 App 최상단에 집중하고, 하위 컴포넌트에는 파생 데이터와 콜백만 전달한다.
 * ============================================================================
 */
import { Settings } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PdfExportNotifyPayload } from './components/ExportPdfModal';
import type { PendingDetectedItem } from './components/KakaoDetectModal';
import type { SplitPartInput } from './components/SplitTxModal';

const AddTagModal = lazy(() =>
  import('./components/AddTagModal').then((m) => ({ default: m.AddTagModal }))
);
const AddTxModal = lazy(() =>
  import('./components/AddTxModal').then((m) => ({ default: m.AddTxModal }))
);
const ExportPdfModal = lazy(() =>
  import('./components/ExportPdfModal').then((m) => ({ default: m.ExportPdfModal }))
);
const KakaoDetectModal = lazy(() =>
  import('./components/KakaoDetectModal').then((m) => ({ default: m.KakaoDetectModal }))
);
const MergeTxModal = lazy(() =>
  import('./components/MergeTxModal').then((m) => ({ default: m.MergeTxModal }))
);
const SettingsModal = lazy(() =>
  import('./components/SettingsModal').then((m) => ({ default: m.SettingsModal }))
);
const SplitTxModal = lazy(() =>
  import('./components/SplitTxModal').then((m) => ({ default: m.SplitTxModal }))
);
import {
  CalendarView,
  HistoryView,
  HomeView,
  MonthlyView,
  MonthPickerModal,
  QuickEditBudgetModal,
  TxDetailModal,
} from './components/StitchViews';
import {
  AutoExportConfig,
  AutoRegisterRule,
  CustomCategoryTag,
  EXPENSE_CATEGORIES,
  LastImportBatch,
  LedgerTransaction,
  MerchantNameMapping,
  MergeTransactionsPayload,
  TransactionCategory,
  TransactionType,
} from './types/ledger';
import {
  dispatchAndroidNotification,
  registerAndroidNotificationWorker,
  requestAndroidNotificationPermission,
} from './utils/androidNotification';
import {
  findMatchingAutoRegisterRule,
  normalizeAutoRegisterName,
  processAutoRegisterPendingItems,
  upsertAutoRegisterRule,
} from './utils/autoRegisterRules';
import { ExcelImportSummary } from './utils/excelImporter';
import { sendPdfViaGmail } from './utils/gmailSender';
import {
  getConnectedGoogleEmail,
  getCurrentGoogleUser,
  getGmailAccessToken,
  googleSignInForGmail,
  googleSignOut,
  initGmailAuth,
  trySilentGmailToken,
} from './utils/googleGmailAuth';
import {
  computeMonthlySummary,
  createScenarioTransactions,
  formatKrw,
  inferCategory,
  isDuplicateTransaction,
  KAKAOBANK_PACKAGE,
  parseKakaoBankNotification,
  SAMSUNG_PAY_PACKAGES,
} from './utils/kakaoBankParser';
import {
  applyMappingsToTransactions,
  resolveMappedMerchantName,
  upsertMerchantMapping,
} from './utils/merchantMappings';
import { groupCrossAppPendingItems, unbundlePendingItem } from './utils/pendingGrouping';

/* 버전 접미사(_v1, _v2)를 붙여 스키마 구조가 바뀔 때 과거 저장 데이터와의 충돌을 방지한다. */
const STORAGE_TX_KEY = 'clear_balance_stitch_tx_v2';
const STORAGE_BUDGET_KEY = 'clear_balance_budget_v2';
const STORAGE_CUSTOM_TAGS_KEY = 'clear_balance_custom_tags_v2';
const STORAGE_DARK_MODE_KEY = 'clear_balance_dark_mode_v1';
const STORAGE_WATER_ANIM_KEY = 'clear_balance_water_anim_v1';
const STORAGE_PENDING_KEY = 'clear_balance_pending_v3';
const STORAGE_DUMMY_SEEDED_V3 = 'clear_balance_dummy_seeded_v3';
const STORAGE_AUTO_EXPORT_KEY = 'clear_balance_auto_export_v1';
const STORAGE_MERCHANT_MAPPINGS_KEY = 'clear_balance_merchant_mappings_v1';
const STORAGE_AUTO_REGISTER_RULES_KEY = 'clear_balance_auto_register_rules_v1';
const STORAGE_LAST_IMPORT_BATCH_KEY = 'clear_balance_last_import_batch_v1';

type NavTab = 'home' | 'history' | 'calendar' | 'monthly';

/**
 * [초기 로더] localStorage에서 거래 내역을 복원하되, 키가 전혀 없거나 파싱 실패 시에만 기본 시드 데이터를 반환한다.
 * - 또한 이번 업데이트 직후 기존 브라우저 저장소가 비어 있었던 경우 1회에 한해 테스트용 기본 더미를 복원한다.
 */
function loadInitialTransactions(): LedgerTransaction[] {
  try {
    const raw = localStorage.getItem(STORAGE_TX_KEY);
    const alreadySeededV3 = localStorage.getItem(STORAGE_DUMMY_SEEDED_V3) === '1';
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        if (parsed.length === 0 && !alreadySeededV3) {
          localStorage.setItem(STORAGE_DUMMY_SEEDED_V3, '1');
          return createScenarioTransactions('default');
        }
        if (!alreadySeededV3) {
          localStorage.setItem(STORAGE_DUMMY_SEEDED_V3, '1');
        }
        return parsed;
      }
    }
    localStorage.setItem(STORAGE_DUMMY_SEEDED_V3, '1');
  } catch {
    // 저장소 읽기/JSON 파싱 실패 시 앱 중단을 막기 위해 기본 시드로 폴백한다.
  }
  return createScenarioTransactions('default');
}

function loadInitialBudget(): number {
  try {
    const raw = localStorage.getItem(STORAGE_BUDGET_KEY);
    if (raw) {
      const parsed = Number(raw);
      if (Number.isFinite(parsed) && parsed >= 0) return parsed;
    }
  } catch {
    // 저장소 접근 실패 시 기본 예산 300만 원을 사용한다.
  }
  return 3_000_000;
}

/**
 * 커스텀 태그 배열 복원 시 타입 가드(`item is CustomCategoryTag`)로 필수 필드를 전수 검증한다.
 * 손상된 객체가 섞여 들어가 렌더링 중 `rgb.r` 참조 오류(TypeError)가 나는 것을 원천 차단하기 위함이다.
 */
function loadInitialCustomTags(): CustomCategoryTag[] {
  try {
    const raw = localStorage.getItem(STORAGE_CUSTOM_TAGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (item): item is CustomCategoryTag =>
            item &&
            typeof item.name === 'string' &&
            typeof item.iconKey === 'string' &&
            item.rgb &&
            typeof item.rgb.r === 'number' &&
            typeof item.rgb.g === 'number' &&
            typeof item.rgb.b === 'number'
        );
      }
    }
  } catch {
    // 손상된 데이터 무시
  }
  return [];
}

function loadInitialDarkMode(): boolean {
  try {
    return localStorage.getItem(STORAGE_DARK_MODE_KEY) === 'true';
  } catch {
    return false;
  }
}

function loadInitialWaterAnimation(): boolean {
  try {
    return localStorage.getItem(STORAGE_WATER_ANIM_KEY) === 'true';
  } catch {
    return false;
  }
}

function loadInitialAutoExportConfig(): AutoExportConfig {
  try {
    const raw = localStorage.getItem(STORAGE_AUTO_EXPORT_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.enabled === 'boolean') {
        return {
          enabled: Boolean(parsed.enabled),
          dayOfMonth: Number(parsed.dayOfMonth) || 1,
          downloadLocal: parsed.downloadLocal !== false,
          sendViaGmail: Boolean(parsed.sendViaGmail),
          lastRunYm: typeof parsed.lastRunYm === 'string' ? parsed.lastRunYm : undefined,
        };
      }
    }
  } catch {
    // 저장소 접근 실패 시 기본값 사용
  }
  return {
    enabled: false,
    dayOfMonth: 1,
    downloadLocal: true,
    sendViaGmail: false,
  };
}


function loadInitialMerchantMappings(): MerchantNameMapping[] {
  try {
    const raw = localStorage.getItem(STORAGE_MERCHANT_MAPPINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (item): item is MerchantNameMapping =>
            item &&
            typeof item.id === 'string' &&
            typeof item.fromName === 'string' &&
            typeof item.toName === 'string'
        );
      }
    }
  } catch {
    // 저장소 접근 실패 시 빈 규칙 목록
  }
  return [];
}

function loadInitialAutoRegisterRules(): AutoRegisterRule[] {
  try {
    const raw = localStorage.getItem(STORAGE_AUTO_REGISTER_RULES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (item): item is AutoRegisterRule =>
            item &&
            typeof item.id === 'string' &&
            typeof item.merchantName === 'string' &&
            typeof item.amount === 'number' &&
            item.amount > 0
        );
      }
    }
  } catch {
    // 저장소 접근 실패 시 빈 규칙 목록
  }
  return [];
}

function loadInitialLastImportBatch(): LastImportBatch | null {
  try {
    const raw = localStorage.getItem(STORAGE_LAST_IMPORT_BATCH_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (
        parsed &&
        typeof parsed.batchId === 'string' &&
        Array.isArray(parsed.importedIds)
      ) {
        return parsed as LastImportBatch;
      }
    }
  } catch {
    // 저장소 접근 실패 시 null
  }
  return null;
}

/**
 * 테스트 및 시연에 즉시 활용할 수 있는 실시간 결제 감지 더미 대기열을 생성합니다.
 * - 카카오뱅크+삼성페이 묶음, 삼성페이 단독, 카카오뱅크 단독, 정기구독(ChatGPT/유튜브 프리미엄) 포함
 */
function createDemoPendingItems(mappings: MerchantNameMapping[]): PendingDetectedItem[] {
  const nowDate = new Date();
  const makeTimeMillis = (hh: number, mm: number) =>
    new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate(), hh, mm, 0).getTime();

  const kbStarbucks = parseKakaoBankNotification({
    packageName: KAKAOBANK_PACKAGE,
    notificationKey: 'demo_kb_starbucks',
    title: '출금 6,200원',
    body: '체크카드(1983) 스타벅스 강남R점',
    postTimeMillis: makeTimeMillis(12, 45),
  });
  const spayStarbucks = parseKakaoBankNotification({
    packageName: SAMSUNG_PAY_PACKAGES[0],
    notificationKey: 'demo_spay_starbucks',
    title: '₩6,200 결제 완료',
    body: '스타벅스 강남R점',
    postTimeMillis: makeTimeMillis(12, 45),
  });
  const spayIceCream = parseKakaoBankNotification({
    packageName: SAMSUNG_PAY_PACKAGES[0],
    notificationKey: 'demo_spay_icecream',
    title: '₩3,000 결제 완료',
    body: '우리동네아이스크림',
    postTimeMillis: makeTimeMillis(21, 59),
  });
  const kbKakaoPay = parseKakaoBankNotification({
    packageName: KAKAOBANK_PACKAGE,
    notificationKey: 'demo_kb_kakaopay',
    title: '출금 10,000원',
    body: '입출금통장(1983) → 카카오페이',
    postTimeMillis: makeTimeMillis(8, 44),
  });
  const kbChatGpt = parseKakaoBankNotification({
    packageName: KAKAOBANK_PACKAGE,
    notificationKey: 'demo_kb_chatgpt',
    title: '출금 29,000원',
    body: '체크카드(1983) OPENAI *CHATGPT',
    postTimeMillis: makeTimeMillis(10, 12),
  });
  const spayYoutube = parseKakaoBankNotification({
    packageName: SAMSUNG_PAY_PACKAGES[0],
    notificationKey: 'demo_spay_youtube',
    title: '₩14,900 결제 완료',
    body: 'YouTube Premium',
    postTimeMillis: makeTimeMillis(7, 30),
  });

  const applyPendingMapping = (rawTitle: string, rawCategory: TransactionCategory, txType: TransactionType) => {
    const mapped = resolveMappedMerchantName(rawTitle, mappings);
    const category =
      mapped !== rawTitle && rawCategory === '기타'
        ? inferCategory(mapped, txType)
        : rawCategory;
    return {
      merchant: mapped,
      originalMerchant: rawTitle,
      category,
    };
  };

  const rawPendings: Array<PendingDetectedItem & { rawLabel?: string }> = [];
  if (kbStarbucks) {
    const m = applyPendingMapping(kbStarbucks.title, kbStarbucks.category, kbStarbucks.type);
    rawPendings.push({
      id: 'det-kb-starbucks',
      merchant: m.merchant,
      originalMerchant: m.originalMerchant,
      amount: kbStarbucks.amount,
      type: kbStarbucks.type,
      category: m.category,
      time: '12:45',
      timestampMillis: kbStarbucks.timestampMillis,
      source: 'KAKAOBANK_PUSH',
      dedupKey: kbStarbucks.dedupKey,
      rawLabel: '출금 6,200원 · 체크카드(1983)',
    });
  }
  if (spayStarbucks) {
    const m = applyPendingMapping(spayStarbucks.title, spayStarbucks.category, spayStarbucks.type);
    rawPendings.push({
      id: 'det-spay-starbucks',
      merchant: m.merchant,
      originalMerchant: m.originalMerchant,
      amount: spayStarbucks.amount,
      type: spayStarbucks.type,
      category: m.category,
      time: '12:45',
      timestampMillis: spayStarbucks.timestampMillis,
      source: 'SAMSUNG_PAY',
      dedupKey: spayStarbucks.dedupKey,
      rawLabel: '₩6,200 결제 완료 · 스타벅스 강남R점',
    });
  }
  if (spayIceCream) {
    const m = applyPendingMapping(spayIceCream.title, spayIceCream.category, spayIceCream.type);
    rawPendings.push({
      id: 'det-spay-icecream',
      merchant: m.merchant,
      originalMerchant: m.originalMerchant,
      amount: spayIceCream.amount,
      type: spayIceCream.type,
      category: m.category,
      time: '21:59',
      timestampMillis: spayIceCream.timestampMillis,
      source: 'SAMSUNG_PAY',
      dedupKey: spayIceCream.dedupKey,
      rawLabel: '₩3,000 결제 완료 · 우리동네아이스크림',
    });
  }
  if (kbKakaoPay) {
    const m = applyPendingMapping(kbKakaoPay.title, kbKakaoPay.category, kbKakaoPay.type);
    rawPendings.push({
      id: 'det-kb-kakaopay',
      merchant: m.merchant,
      originalMerchant: m.originalMerchant,
      amount: kbKakaoPay.amount,
      type: kbKakaoPay.type,
      category: m.category,
      time: '08:44',
      timestampMillis: kbKakaoPay.timestampMillis,
      source: 'KAKAOBANK_PUSH',
      dedupKey: kbKakaoPay.dedupKey,
      rawLabel: '출금 10,000원 · 입출금통장(1983) → 카카오페이',
    });
  }
  if (kbChatGpt) {
    const m = applyPendingMapping(kbChatGpt.title, kbChatGpt.category, kbChatGpt.type);
    rawPendings.push({
      id: 'det-kb-chatgpt',
      merchant: m.merchant,
      originalMerchant: m.originalMerchant,
      amount: kbChatGpt.amount,
      type: kbChatGpt.type,
      category: m.category,
      time: '10:12',
      timestampMillis: kbChatGpt.timestampMillis,
      source: 'KAKAOBANK_PUSH',
      dedupKey: kbChatGpt.dedupKey,
      rawLabel: '출금 29,000원 · OPENAI *CHATGPT',
    });
  }
  if (spayYoutube) {
    const m = applyPendingMapping(spayYoutube.title, spayYoutube.category, spayYoutube.type);
    rawPendings.push({
      id: 'det-spay-youtube',
      merchant: m.merchant,
      originalMerchant: m.originalMerchant,
      amount: spayYoutube.amount,
      type: spayYoutube.type,
      category: m.category,
      time: '07:30',
      timestampMillis: spayYoutube.timestampMillis,
      source: 'SAMSUNG_PAY',
      dedupKey: spayYoutube.dedupKey,
      rawLabel: '₩14,900 결제 완료 · YouTube Premium',
    });
  }

  return groupCrossAppPendingItems(rawPendings);
}

/**
 * 대기 중인 실시간 결제 감지 알림 목록을 불러옵니다.
 * - 저장된 "다음에도 기억" 이름 매핑 규칙(`mappings`)이 있다면
 *   원본 거래처명을 `originalMerchant`에 보존하면서 표시 이름(`merchant`)을 자동 치환합니다.
 */
function loadInitialPendingItems(mappings: MerchantNameMapping[]): PendingDetectedItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_PENDING_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return (parsed as PendingDetectedItem[]).map((item) => {
          const baseName = item.originalMerchant ?? item.merchant;
          const mapped = resolveMappedMerchantName(baseName, mappings);
          return {
            ...item,
            originalMerchant: baseName,
            merchant: item.merchant !== baseName ? item.merchant : mapped,
          };
        });
      }
    }
  } catch {
    // 저장소 접근 실패 시 데모 목록 생성
  }
  return createDemoPendingItems(mappings);
}

/**
 * 거래 분할(SplitTxModal) 대상이 '이미 저장된 거래'인지 '등록 대기 중인 푸시 항목'인지
 * 구분하는 판별 유니온(Discriminated Union) 타입.
 * - `kind` 필드 분기 덕분에 TypeScript가 각 분기 내부의 속성을 정확히 좁혀(Narrowing) 준다.
 */
type SplitTarget =
  | {
      kind: 'tx';
      tx: LedgerTransaction;
      currentAmount: number;
      currentTitle: string;
      currentCategory: TransactionCategory;
    }
  | {
      kind: 'pending';
      item: PendingDetectedItem;
    };

export default function App() {
  // 앱 세션 동안 기준 시각("오늘")을 일관되게 고정하기 위해 useMemo로 최초 1회만 생성한다.
  const now = useMemo(() => new Date(), []);
  const [selectedYear, setSelectedYear] = useState(now.getFullYear());
  const [selectedMonth, setSelectedMonth] = useState(now.getMonth() + 1);
  const [activeTab, setActiveTab] = useState<NavTab>('home');

  const [transactions, setTransactions] = useState<LedgerTransaction[]>(loadInitialTransactions);
  const [monthlyBudget, setMonthlyBudget] = useState<number>(loadInitialBudget);
  const [customTags, setCustomTags] = useState<CustomCategoryTag[]>(loadInitialCustomTags);
  const [darkMode, setDarkMode] = useState<boolean>(loadInitialDarkMode);
  const [waterAnimationEnabled, setWaterAnimationEnabled] = useState<boolean>(
    loadInitialWaterAnimation
  );
  const [merchantMappings, setMerchantMappings] = useState<MerchantNameMapping[]>(
    loadInitialMerchantMappings
  );
  const [autoRegisterRules, setAutoRegisterRules] = useState<AutoRegisterRule[]>(
    loadInitialAutoRegisterRules
  );
  const [lastImportBatch, setLastImportBatch] = useState<LastImportBatch | null>(
    loadInitialLastImportBatch
  );
  const [pendingItems, setPendingItems] = useState<PendingDetectedItem[]>(() =>
    loadInitialPendingItems(loadInitialMerchantMappings())
  );
  const [autoExportConfig, setAutoExportConfig] = useState<AutoExportConfig>(
    loadInitialAutoExportConfig
  );
  const [connectedGoogleEmail, setConnectedGoogleEmail] = useState<string | null>(() =>
    getConnectedGoogleEmail()
  );
  const [isTxSelectionMode, setIsTxSelectionMode] = useState(false);
  const [mergeTargetIds, setMergeTargetIds] = useState<string[] | null>(null);
  const [batchResetSeq, setBatchResetSeq] = useState(0);

  const [showMonthPicker, setShowMonthPicker] = useState(false);
  const [showBudgetModal, setShowBudgetModal] = useState(false);
  const [showAddTxModal, setShowAddTxModal] = useState(false);
  const [showDetectModal, setShowDetectModal] = useState(false);
  const [showAddTagModal, setShowAddTagModal] = useState(false);
  const [addTagTargetPendingId, setAddTagTargetPendingId] = useState<string | null>(null);
  const [addTagTargetTxEdit, setAddTagTargetTxEdit] = useState(false);
  const [addTagTargetManualAdd, setAddTagTargetManualAdd] = useState(false);
  const [txModalAddedTag, setTxModalAddedTag] = useState<{ name: string; seq: number } | null>(null);
  const [manualAddAddedTag, setManualAddAddedTag] = useState<{ name: string; seq: number } | null>(null);
  const [splitTarget, setSplitTarget] = useState<SplitTarget | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [showExportPdfModal, setShowExportPdfModal] = useState(false);
  const [detectModalMode, setDetectModalMode] = useState<'single' | 'multi'>('multi');
  const [editingTxId, setEditingTxId] = useState<string | null>(null);
  const [ptrPhase, setPtrPhase] = useState<'idle' | 'pulling' | 'ready' | 'refreshing' | 'done'>('idle');
  const [pullOffset, setPullOffset] = useState(0);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const autoExportLockRef = useRef<string | null>(null);

  /*
   * [useRef를 통한 Stale Closure(오래된 클로저) 방지]
   * `window.addEventListener`에 등록되는 터치/마우스 핸들러는 `useEffect` 내부에 클로저로 잡힌다.
   * 만약 핸들러가 `ptrPhase` state를 직접 참조하면, 상태가 바뀔 때마다 전역 리스너를 매번 해제·재등록해야 한다.
   * 최신 값을 `ptrPhaseRef.current`에 거울처럼 동기화해 두면 리스너를 재등록하지 않고도 항상 최신 단계를 읽을 수 있다.
   */
  const ptrPhaseRef = useRef(ptrPhase);
  ptrPhaseRef.current = ptrPhase;
  const pullStartYRef = useRef<number | null>(null);
  const pullDistRef = useRef(0);

  // 이하 6개의 useEffect는 각 상태가 변할 때만 localStorage에 증분 영속화한다.
  // 하나의 거대한 effect로 묶지 않고 분리해 두면, 다크 모드만 바꿨을 때 거래 배열 전체를 JSON 직렬화하는 낭비를 막는다.
  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      localStorage.setItem(STORAGE_DARK_MODE_KEY, String(darkMode));
    } catch {
      // 저장 공간 할당량 초과 등 예외 무시
    }
  }, [darkMode]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_WATER_ANIM_KEY, String(waterAnimationEnabled));
    } catch {
      // 저장 예외 무시
    }
  }, [waterAnimationEnabled]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_TX_KEY, JSON.stringify(transactions));
    } catch {
      // 저장 예외 무시
    }
  }, [transactions]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_BUDGET_KEY, String(monthlyBudget));
    } catch {
      // 저장 예외 무시
    }
  }, [monthlyBudget]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_CUSTOM_TAGS_KEY, JSON.stringify(customTags));
    } catch {
      // 저장 예외 무시
    }
  }, [customTags]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_PENDING_KEY, JSON.stringify(pendingItems));
    } catch {
      // 저장 예외 무시
    }
  }, [pendingItems]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_AUTO_EXPORT_KEY, JSON.stringify(autoExportConfig));
    } catch {
      // 저장 예외 무시
    }
  }, [autoExportConfig]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_MERCHANT_MAPPINGS_KEY, JSON.stringify(merchantMappings));
    } catch {
      // 저장 예외 무시
    }
  }, [merchantMappings]);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_AUTO_REGISTER_RULES_KEY,
        JSON.stringify(autoRegisterRules)
      );
    } catch {
      // 저장 예외 무시
    }
  }, [autoRegisterRules]);

  useEffect(() => {
    try {
      if (lastImportBatch) {
        localStorage.setItem(STORAGE_LAST_IMPORT_BATCH_KEY, JSON.stringify(lastImportBatch));
      } else {
        localStorage.removeItem(STORAGE_LAST_IMPORT_BATCH_KEY);
      }
    } catch {
      // 저장 예외 무시
    }
  }, [lastImportBatch]);

  useEffect(() => {
    setIsTxSelectionMode(false);
  }, [activeTab]);

  // 앱 최초 구동 시 안드로이드 상단 알림용 Service Worker 등록 및 Firebase Google OAuth 세션을 유지 복원합니다.
  useEffect(() => {
    void registerAndroidNotificationWorker();
    const unsub = initGmailAuth((user, _hasToken, persistedEmail) => {
      setConnectedGoogleEmail(user?.email ?? persistedEmail ?? getConnectedGoogleEmail());
    });
    return () => unsub();
  }, []);

  // 기본 지출 카테고리 뒤에 사용자 정의 태그를 덧붙인 파생 목록 (useMemo로 불필요한 배열 재생성 방지)
  const expenseCategories = useMemo<TransactionCategory[]>(
    () => [...EXPENSE_CATEGORIES, ...customTags.map((t) => t.name)],
    [customTags]
  );

  const allCategories = useMemo<TransactionCategory[]>(
    () => [...expenseCategories, '급여/수입'],
    [expenseCategories]
  );

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 2400);
  }, []);

  /**
   * 화면 하단 토스트와 안드로이드 상단 상태바 시스템 알림(Notification Shade)을 함께 발송합니다.
   */
  const notifyAction = useCallback(
    (params: {
      title: string;
      body: string;
      toastText?: string;
      requestOsPermission?: boolean;
    }) => {
      if (params.toastText) {
        showToast(params.toastText);
      }
      void dispatchAndroidNotification({
        title: params.title,
        body: params.body,
        requestPermissionIfDefault: Boolean(params.requestOsPermission),
      });
    },
    [showToast]
  );

  /**
   * [매달 자동 PDF 내보내기 스케줄러]
   * 설정에서 자동 내보내기가 켜져 있고 오늘 날짜가 예약일에 도달했으며 이번 달(`YYYY-MM`)에
   * 아직 실행되지 않았다면 자동으로 월간 PDF를 생성(저장/Gmail 발송)하고 알림을 띄웁니다.
   */
  useEffect(() => {
    if (!autoExportConfig.enabled) return;
    if (!autoExportConfig.downloadLocal && !autoExportConfig.sendViaGmail) return;

    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth() + 1;
    const currentYm = `${currentYear}-${String(currentMonth).padStart(2, '0')}`;
    const lastDay = new Date(currentYear, currentMonth, 0).getDate();
    const targetDay =
      autoExportConfig.dayOfMonth >= 31
        ? lastDay
        : Math.min(Math.max(1, autoExportConfig.dayOfMonth), lastDay);

    if (now.getDate() < targetDay) return;
    if (autoExportConfig.lastRunYm === currentYm) return;
    if (autoExportLockRef.current === currentYm) return;
    autoExportLockRef.current = currentYm;

    const runAutoExport = async () => {
      try {
        const [{ generateMonthlyLedgerPdf, savePdfReportToDevice }] = await Promise.all([
          import('./utils/pdfReport'),
        ]);
        const monthSummary = computeMonthlySummary(
          transactionsByMonth.get(`${currentYear}-${currentMonth}`) ?? [],
          currentYear,
          currentMonth,
          customTags
        );
        const report = await generateMonthlyLedgerPdf({
          summary: monthSummary,
          monthlyBudget,
          includeCategories: true,
          includeTransactions: true,
        });

        let didDownload = false;
        let didGmail = false;
        let gmailAddress = '';

        if (autoExportConfig.downloadLocal) {
          savePdfReportToDevice(report);
          didDownload = true;
        }

        if (autoExportConfig.sendViaGmail) {
          const currentUser = getCurrentGoogleUser();
          const email = currentUser?.email ?? getConnectedGoogleEmail() ?? '';
          if (email) {
            const token =
              getGmailAccessToken() ?? (await trySilentGmailToken(email));
            if (token) {
              await sendPdfViaGmail({
                accessToken: token,
                toEmail: email,
                subject: `[월간살림 자동 발송] ${currentYear}년 ${currentMonth}월 가계부 리포트 (PDF)`,
                bodyText: `${currentYear}년 ${currentMonth}월 예약된 자동 내보내기 PDF 리포트(${monthSummary.transactions.length}건)를 보내드립니다.`,
                pdfFileName: report.fileName,
                pdfBase64: report.base64,
              });
              didGmail = true;
              gmailAddress = email;
            }
          }
        }

        setAutoExportConfig((prev) => ({ ...prev, lastRunYm: currentYm }));

        const summaryText = [
          didDownload ? `${report.fileName} 자동 저장` : '',
          didGmail ? `${gmailAddress} Gmail 자동 발송` : '',
        ]
          .filter(Boolean)
          .join(' · ');

        notifyAction({
          title: `${currentMonth}월 자동 PDF 내보내기 완료`,
          body: summaryText || `${report.fileName} 자동 생성 완료 (${monthSummary.transactions.length}건)`,
          toastText: summaryText || `${currentMonth}월 자동 PDF 내보내기 완료`,
          requestOsPermission: false,
        });
      } catch {
        setAutoExportConfig((prev) => ({ ...prev, lastRunYm: currentYm }));
      }
    };

    void runAutoExport();
  }, [
    autoExportConfig.enabled,
    autoExportConfig.dayOfMonth,
    autoExportConfig.downloadLocal,
    autoExportConfig.sendViaGmail,
    autoExportConfig.lastRunYm,
    transactions,
    customTags,
    monthlyBudget,
    now,
    notifyAction,
  ]);

  // 전체 거래를 연-월(`YYYY-M`) 키로 1회 버킷팅해 월별 요약/6개월 추이 계산 비용을 O(N)으로 유지
  const transactionsByMonth = useMemo(() => {
    const buckets = new Map<string, LedgerTransaction[]>();
    for (let i = 0; i < transactions.length; i += 1) {
      const tx = transactions[i];
      const d = new Date(tx.timestampMillis);
      const key = `${d.getFullYear()}-${d.getMonth() + 1}`;
      let list = buckets.get(key);
      if (!list) {
        list = [];
        buckets.set(key, list);
      }
      list.push(tx);
    }
    return buckets;
  }, [transactions]);

  // 현재 선택된 연/월의 통계 스냅샷 (해당 월 버킷 또는 태그 색상이 변할 때만 재계산)
  const activeSummary = useMemo(
    () =>
      computeMonthlySummary(
        transactionsByMonth.get(`${selectedYear}-${selectedMonth}`) ?? [],
        selectedYear,
        selectedMonth,
        customTags
      ),
    [transactionsByMonth, selectedYear, selectedMonth, customTags]
  );

  /**
   * [최근 6개월 지출 추이 슬라이딩 윈도우 계산]
   * - 설계 의도: 사용자가 최근 6개월 이내의 과거 월(예: 지난달)을 눌러 비교하더라도
   *   막대 차트의 기준 축(우측 끝)이 흔들리지 않고 '현재 월'로 고정(`useNowAnchor`)되도록 한다.
   *   반면 6개월 이전의 먼 과거 월을 조회할 때는 선택한 월을 우측 끝으로 삼아 해당 시점 직전 6개월을 보여준다.
   */
  const trendSummaries = useMemo(() => {
    const nowYear = now.getFullYear();
    const nowMonth = now.getMonth() + 1;
    const monthsDiff = (nowYear - selectedYear) * 12 + (nowMonth - selectedMonth);
    const useNowAnchor = monthsDiff >= 0 && monthsDiff <= 5;
    const endYear = useNowAnchor ? nowYear : selectedYear;
    const endMonth = useNowAnchor ? nowMonth : selectedMonth;

    const result = [];
    for (let offset = -5; offset <= 0; offset += 1) {
      const d = new Date(endYear, endMonth - 1 + offset, 1);
      const y = d.getFullYear();
      const m = d.getMonth() + 1;
      result.push(
        computeMonthlySummary(transactionsByMonth.get(`${y}-${m}`) ?? [], y, m, customTags)
      );
    }
    return result;
  }, [transactionsByMonth, selectedYear, selectedMonth, now, customTags]);

  // ID만으로 모달 열림 여부를 관리하면 거래 수정 시 객체 복사본 불일치가 생기지 않는다.
  const editingTx = useMemo(
    () => transactions.find((t) => t.id === editingTxId) ?? null,
    [transactions, editingTxId]
  );

  /**
   * [당겨서 새로고침 상태 머신 전환]
   * pulling/ready → refreshing(850ms) → done(450ms) → idle 순으로 단계적 피드백을 제공하고
   * 중복 트리거를 막기 위해 이미 refreshing/done 상태면 즉시 조기 반환한다.
   */
  const triggerPullRefresh = useCallback(() => {
    if (ptrPhaseRef.current === 'refreshing' || ptrPhaseRef.current === 'done') return;
    setPullOffset(0);
    setPtrPhase('refreshing');
    setTimeout(() => {
      setPtrPhase('done');
      setTimeout(() => {
        setPtrPhase('idle');
        showToast('실시간 결제 데이터가 갱신되었습니다.');
      }, 450);
    }, 850);
  }, [showToast]);

  const hasOpenModal =
    showMonthPicker ||
    showBudgetModal ||
    showAddTxModal ||
    showDetectModal ||
    showAddTagModal ||
    Boolean(splitTarget) ||
    Boolean(mergeTargetIds && mergeTargetIds.length >= 2) ||
    showSettings ||
    showExportPdfModal ||
    Boolean(editingTx);

  useEffect(() => {
    if (hasOpenModal || isTxSelectionMode) {
      pullStartYRef.current = null;
      pullDistRef.current = 0;
      setPullOffset(0);
      return;
    }

    const startPull = (clientY: number) => {
      // 페이지 최상단(scrollY <= 0)에 있을 때만 당기기 시작을 허용한다.
      if (
        window.scrollY <= 0 &&
        ptrPhaseRef.current !== 'refreshing' &&
        ptrPhaseRef.current !== 'done'
      ) {
        pullStartYRef.current = clientY;
        pullDistRef.current = 0;
      }
    };

    const movePull = (clientY: number) => {
      if (
        pullStartYRef.current === null ||
        ptrPhaseRef.current === 'refreshing' ||
        ptrPhaseRef.current === 'done'
      ) {
        return;
      }
      if (window.scrollY > 0) {
        pullStartYRef.current = null;
        pullDistRef.current = 0;
        setPullOffset(0);
        setPtrPhase('idle');
        return;
      }
      const dist = clientY - pullStartYRef.current;
      pullDistRef.current = dist;
      if (dist > 25) {
        setPullOffset(Math.min(56, (dist - 25) * 0.45));
        setPtrPhase(dist > 75 ? 'ready' : 'pulling');
      } else {
        setPullOffset(0);
        setPtrPhase('idle');
      }
    };

    const endPull = () => {
      if (pullStartYRef.current === null) return;
      const dist = pullDistRef.current;
      pullStartYRef.current = null;
      pullDistRef.current = 0;
      if (dist > 75) {
        triggerPullRefresh();
      } else {
        setPullOffset(0);
        if (ptrPhaseRef.current === 'pulling' || ptrPhaseRef.current === 'ready') {
          setPtrPhase('idle');
        }
      }
    };

    const onTouchStart = (e: TouchEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-no-ptr], [data-tx-id]')) return;
      startPull(e.touches[0].clientY);
    };
    const onTouchMove = (e: TouchEvent) => movePull(e.touches[0].clientY);
    const onTouchEnd = () => endPull();

    // 데스크톱 환경에서도 테스트/사용할 수 있도록 마우스 드래그를 함께 지원하되,
    // 버튼/입력창·거래 행(롱프레스/드래그 선택) 위에서의 클릭은 제외한다.
    const onMouseDown = (e: MouseEvent) => {
      if (e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('button, input, textarea, select, [data-no-ptr], [data-tx-id]')) return;
      startPull(e.clientY);
    };
    const onMouseMove = (e: MouseEvent) => movePull(e.clientY);
    const onMouseUp = () => endPull();

    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', onTouchEnd);
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);

    return () => {
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [hasOpenModal, isTxSelectionMode, triggerPullRefresh]);

  const handleSaveTx = (
    id: string,
    title: string,
    amount: number,
    category: TransactionCategory,
    memo: string,
    rememberMapping?: boolean
  ) => {
    const orig = transactions.find((tx) => tx.id === id);
    const cleanTitle = title.trim();
    const shouldSaveRule =
      Boolean(rememberMapping) &&
      Boolean(orig) &&
      orig!.title.trim() !== cleanTitle &&
      cleanTitle.length > 0;

    setTransactions((prev) =>
      prev.map((tx) =>
        tx.id === id ? { ...tx, title: cleanTitle || tx.title, amount, category, memo } : tx
      )
    );
    if (shouldSaveRule && orig) {
      setMerchantMappings((prev) => upsertMerchantMapping(prev, orig.title, cleanTitle));
    }
    setEditingTxId(null);
    showToast(
      shouldSaveRule
        ? `저장 및 「${orig?.title} → ${cleanTitle}」 규칙 기억 완료`
        : '거래 내역이 저장되었습니다.'
    );
  };

  const handleDeleteTx = (id: string) => {
    setTransactions((prev) => prev.filter((tx) => tx.id !== id));
    setEditingTxId(null);
    showToast('거래 내역이 삭제되었습니다.');
  };

  const handleBatchUpdateCategory = (ids: string[], category: TransactionCategory) => {
    const idSet = new Set(ids);
    if (idSet.size === 0) return;
    setTransactions((prev) =>
      prev.map((tx) => (idSet.has(tx.id) ? { ...tx, category } : tx))
    );
    showToast(`선택한 ${idSet.size}건의 태그를 「${category}」로 변경했습니다.`);
  };

  const handleBatchDelete = (ids: string[]) => {
    const idSet = new Set(ids);
    if (idSet.size === 0) return;
    setTransactions((prev) => prev.filter((tx) => !idSet.has(tx.id)));
    if (editingTxId && idSet.has(editingTxId)) {
      setEditingTxId(null);
    }
    showToast(`선택한 ${idSet.size}건의 내역이 삭제되었습니다.`);
  };

  /**
   * [여러 결제 내역을 1건으로 합치기(Merge)]
   * 선택된 복수 거래들의 `dedupKey`와 `mergedDedupKeys`를 모두 승계하여
   * 합친 뒤에도 과거 엑셀/알림 재유입 시 중복 등록되지 않도록 보호합니다.
   */
  const handleConfirmMerge = (ids: string[], payload: MergeTransactionsPayload) => {
    const idSet = new Set(ids);
    const targetTxs = transactions.filter((tx) => idSet.has(tx.id));
    if (targetTxs.length < 2) {
      setMergeTargetIds(null);
      return;
    }

    const allDedupKeys = Array.from(
      new Set(
        targetTxs.flatMap((tx) => [tx.dedupKey, ...(tx.mergedDedupKeys ?? [])]).filter(Boolean)
      )
    );
    const mergedTx: LedgerTransaction = {
      id: `merged_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title: payload.title,
      amount: payload.amount,
      type: payload.type,
      category: payload.category,
      timestampMillis: payload.timestampMillis,
      source: targetTxs[0]?.source ?? 'MANUAL',
      dedupKey: allDedupKeys[0] ?? `merged_${Date.now()}`,
      mergedDedupKeys: allDedupKeys.length > 1 ? allDedupKeys : undefined,
      mergedOriginals: targetTxs.map((tx) => ({ ...tx })),
      memo: payload.memo,
    };

    setTransactions((prev) => {
      const remaining = prev.filter((tx) => !idSet.has(tx.id));
      return [mergedTx, ...remaining].sort((a, b) => b.timestampMillis - a.timestampMillis);
    });
    if (editingTxId && idSet.has(editingTxId)) {
      setEditingTxId(null);
    }
    setMergeTargetIds(null);
    setBatchResetSeq((n) => n + 1);
    showToast(`${targetTxs.length}건이 「${mergedTx.title}」 1건으로 합쳐졌습니다.`);
  };

  /**
   * [합친 결제 내역 원복(세분화 버튼 클릭 시)]
   * '하나로 합치기'로 생성된 거래의 `mergedOriginals`를 꺼내어 원래 여러 건의
   * 개별 결제로 되돌립니다.
   */
  const handleRestoreMergedTx = (mergedTxId: string) => {
    const target = transactions.find((tx) => tx.id === mergedTxId);
    if (!target || !target.mergedOriginals || target.mergedOriginals.length < 2) {
      return;
    }
    const restored = target.mergedOriginals.map((orig) => ({ ...orig }));
    setTransactions((prev) =>
      [...restored, ...prev.filter((tx) => tx.id !== mergedTxId)].sort(
        (a, b) => b.timestampMillis - a.timestampMillis
      )
    );
    setEditingTxId(null);
    showToast(`합쳤던 ${restored.length}건의 결제가 원래 내역으로 원복되었습니다.`);
  };

  const handleAddMerchantMapping = (fromName: string, toName: string) => {
    const cleanFrom = fromName.trim();
    const cleanTo = toName.trim();
    if (!cleanFrom || !cleanTo || cleanFrom.toLowerCase() === cleanTo.toLowerCase()) {
      showToast('원래 이름과 변경할 이름을 서로 다르게 입력해 주세요.');
      return;
    }
    setMerchantMappings((prev) => upsertMerchantMapping(prev, cleanFrom, cleanTo));
    setPendingItems((prev) =>
      prev.map((p) => {
        const base = (p.originalMerchant ?? p.merchant).trim().toLowerCase();
        if (base === cleanFrom.toLowerCase()) {
          return { ...p, originalMerchant: p.originalMerchant ?? p.merchant, merchant: cleanTo };
        }
        return p;
      })
    );
    showToast(`「${cleanFrom} → ${cleanTo}」 이름 규칙이 추가되었습니다.`);
  };

  const handleUpdateMerchantMapping = (id: string, fromName: string, toName: string) => {
    const cleanFrom = fromName.trim();
    const cleanTo = toName.trim();
    if (!cleanFrom || !cleanTo || cleanFrom.toLowerCase() === cleanTo.toLowerCase()) {
      showToast('원래 이름과 변경할 이름을 서로 다르게 입력해 주세요.');
      return;
    }
    setMerchantMappings((prev) =>
      prev.map((m) =>
        m.id === id ? { ...m, fromName: cleanFrom, toName: cleanTo, updatedAt: Date.now() } : m
      )
    );
    showToast('기억된 이름 규칙이 수정되었습니다.');
  };

  const handleDeleteMerchantMapping = (id: string) => {
    setMerchantMappings((prev) => prev.filter((m) => m.id !== id));
    showToast('기억된 이름 규칙이 삭제되었습니다.');
  };

  const handleToggleAutoRegisterRule = (id: string) => {
    const target = autoRegisterRules.find((r) => r.id === id);
    if (target && !target.enabled) {
      void requestAndroidNotificationPermission();
    }
    setAutoRegisterRules((prev) =>
      prev.map((r) => (r.id === id ? { ...r, enabled: !r.enabled } : r))
    );
  };

  const handleDeleteAutoRegisterRule = (id: string) => {
    setAutoRegisterRules((prev) => prev.filter((r) => r.id !== id));
    showToast('고정결제 자동 등록 규칙이 삭제되었습니다.');
  };

  const handleToggleTxAutoRegister = (
    tx: LedgerTransaction,
    enabled: boolean,
    currentTitle: string,
    currentAmount: number,
    currentCategory: TransactionCategory
  ) => {
    if (enabled) {
      void requestAndroidNotificationPermission();
      setAutoRegisterRules((prev) =>
        upsertAutoRegisterRule(prev, {
          merchantName: currentTitle,
          originalMerchantName: tx.title,
          amount: currentAmount,
          type: tx.type,
          category: currentCategory,
        })
      );
      showToast(`「${currentTitle} ${formatKrw(currentAmount)}원」 다음부터 자동 등록 설정됨`);
    } else {
      const targetKey = normalizeAutoRegisterName(currentTitle);
      const origKey = normalizeAutoRegisterName(tx.title);
      setAutoRegisterRules((prev) =>
        prev.filter((r) => {
          const ruleName = normalizeAutoRegisterName(r.merchantName);
          const ruleOrig = r.originalMerchantName
            ? normalizeAutoRegisterName(r.originalMerchantName)
            : '';
          const sameName =
            ruleName === targetKey ||
            ruleName === origKey ||
            (ruleOrig !== '' && (ruleOrig === targetKey || ruleOrig === origKey));
          return !(sameName && r.amount === currentAmount && r.type === tx.type);
        })
      );
      showToast('고정결제 자동 등록이 해제되었습니다.');
    }
  };

  /**
   * 가장 최근 불러오기 배치(`lastImportBatch`)에 속한 항목(및 그로부터 세분화된 조각)만
   * 선택적으로 제거하고, 불러오기 전·후에 사용자가 직접 등록한 결제는 그대로 보존합니다.
   */
  const handleRollbackLastImport = () => {
    if (!lastImportBatch || lastImportBatch.importedIds.length === 0) {
      showToast('롤백할 최근 불러오기 내역이 없습니다.');
      return;
    }
    const idSet = new Set(lastImportBatch.importedIds);
    const batchIds = lastImportBatch.importedIds;
    let removedCount = 0;

    setTransactions((prev) => {
      const next = prev.filter((tx) => {
        const isFromBatch =
          idSet.has(tx.id) || batchIds.some((bid) => tx.id.startsWith(`${bid}_split_`));
        if (isFromBatch) removedCount += 1;
        return !isFromBatch;
      });
      return next;
    });

    const batchLabel = lastImportBatch.fileName;
    const expectedCount = batchIds.length;
    setLastImportBatch(null);
    notifyAction({
      title: '최근 불러오기 롤백 완료',
      body: `${batchLabel}에서 불러온 ${removedCount || expectedCount}건만 되돌렸습니다. 이후 등록한 결제는 유지되었습니다.`,
      toastText: `${batchLabel} 불러오기 항목만 롤백되었습니다.`,
      requestOsPermission: false,
    });
  };

  /**
   * 저장된 모든 결제 내역과 최근 불러오기 배치 이력을 초기화합니다.
   * 환경설정(다크모드, 물 애니메이션, 자동 내보내기, 기억된 이름 규칙, 예산)은 유지합니다.
   */
  const handleResetTransactions = () => {
    setTransactions([]);
    setLastImportBatch(null);
    setEditingTxId(null);
    notifyAction({
      title: '결제 내역 초기화 완료',
      body: '저장된 모든 결제 내역이 초기화되었습니다. (설정 및 이름 규칙은 유지)',
      toastText: '모든 결제 내역이 초기화되었습니다.',
      requestOsPermission: false,
    });
  };

  /**
   * 테스트용 샘플 거래내역과 결제 감지 대기열(스타벅스 묶음·ChatGPT·유튜브 프리미엄 등)을
   * 중복 없이 안전하게 채워 넣습니다.
   */
  const handlePopulateDummyData = () => {
    const demoTxs = createScenarioTransactions('default');
    let addedTxCount = 0;

    setTransactions((prev) => {
      const existingKeys = new Set(prev.map((tx) => tx.dedupKey));
      const additions = demoTxs.filter((tx) => !existingKeys.has(tx.dedupKey));
      addedTxCount = additions.length;
      if (additions.length === 0) return prev;
      return [...additions, ...prev].sort((a, b) => b.timestampMillis - a.timestampMillis);
    });

    const demoPendings = createDemoPendingItems(merchantMappings);
    setPendingItems((prev) => {
      const existingIds = new Set(prev.map((p) => p.id));
      const freshPendings = demoPendings.filter((p) => !existingIds.has(p.id));
      if (freshPendings.length === 0 && prev.length === 0) {
        return demoPendings;
      }
      return [...prev, ...freshPendings];
    });

    setSelectedYear(now.getFullYear());
    setSelectedMonth(now.getMonth() + 1);
    showToast(
      addedTxCount > 0
        ? `테스트용 더미 내역 ${addedTxCount}건 및 감지 알림을 채웠습니다.`
        : '테스트용 결제 감지 알림 더미 데이터를 채웠습니다.'
    );
  };

  const getTagUsageCount = (tagName: string): number =>
    transactions.filter((tx) => tx.category === tagName).length +
    pendingItems.filter((p) => p.category === tagName).length;

  /**
   * [커스텀 태그 삭제 및 고아 데이터 방지]
   * 사용자가 추가한 태그를 삭제할 때 기존 거래나 대기 알림이 존재하지 않는 카테고리 문자열을
   * 계속 가리키면 통계와 아이콘 매칭이 어긋난다(Dangling Reference).
   * 따라서 태그를 지우는 즉시 해당 태그를 쓰던 모든 거래·대기 항목을 안전하게 `'기타'`로 일괄 이관한다.
   */
  const handleDeleteCustomTag = (tagName: string) => {
    const affectedCount = getTagUsageCount(tagName);
    setCustomTags((prev) => prev.filter((t) => t.name !== tagName));
    setTransactions((prev) =>
      prev.map((tx) => (tx.category === tagName ? { ...tx, category: '기타' } : tx))
    );
    setPendingItems((prev) =>
      prev.map((p) => (p.category === tagName ? { ...p, category: '기타' } : p))
    );
    showToast(
      affectedCount > 0
        ? `「${tagName}」 태그가 삭제되었고 ${affectedCount}건이 '기타'로 이동되었습니다.`
        : `「${tagName}」 태그가 삭제되었습니다.`
    );
  };

  const handleAttemptDeleteDefaultTag = () => {
    showToast('기본 카테고리는 삭제할 수 없으며, 추가한 태그만 꾹 눌러 삭제할 수 있습니다.');
  };

  /**
   * 수동으로 입력한 거래를 배열에 추가하고, 사용자가 입력한 날짜의 연/월로 화면을 자동 전환해
   * 방금 추가한 내역이 화면에 즉시 보이도록 피드백한다.
   */
  const handleManualAddTx = (params: {
    title: string;
    amount: number;
    type: TransactionType;
    category: TransactionCategory;
    timestampMillis: number;
    memo?: string;
  }) => {
    const newTx: LedgerTransaction = {
      id: `manual_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      title: params.title,
      amount: params.amount,
      type: params.type,
      category: params.category,
      timestampMillis: params.timestampMillis,
      source: 'MANUAL',
      dedupKey: `manual_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      memo: params.memo,
    };
    setTransactions((prev) =>
      [newTx, ...prev].sort((a, b) => b.timestampMillis - a.timestampMillis)
    );
    const d = new Date(params.timestampMillis);
    setSelectedYear(d.getFullYear());
    setSelectedMonth(d.getMonth() + 1);
    setShowAddTxModal(false);
    showToast(
      `${params.type === 'INCOME' ? '수입' : '지출'} ${formatKrw(params.amount)}원이 추가되었습니다.`
    );
  };

  /**
   * [결제 내역 세분화 적용 핸들러]
   * 예: 마트에서 50,000원을 결제한 1건을 '식비 35,000원' + '생활용품 15,000원' 2건으로 쪼갠다.
   * - 첫 번째 조각(`idx === 0`)은 원본의 `id`와 `dedupKey`를 승계하여 중복 검사 이력을 보존하고,
   * - 나머지 조각들은 `_split_${idx}` 접미사를 붙여 고유 ID와 미세 시차(`+ idx` ms)를 주어 정렬 순서를 유지한다.
   */
  const handleApplySplit = (parts: SplitPartInput[]) => {
    if (!splitTarget) return;
    const nowStamp = Date.now();

    if (splitTarget.kind === 'tx') {
      const orig = splitTarget.tx;
      const splitTxs: LedgerTransaction[] = parts.map((part, idx) => ({
        ...orig,
        id: idx === 0 ? orig.id : `${orig.id}_split_${nowStamp}_${idx}`,
        title: part.title,
        amount: part.amount,
        category: orig.type === 'INCOME' ? '급여/수입' : part.category,
        timestampMillis: orig.timestampMillis + idx,
        dedupKey: idx === 0 ? orig.dedupKey : `${orig.dedupKey}_split_${nowStamp}_${idx}`,
        memo:
          orig.memo ||
          `${splitTarget.currentTitle} (${formatKrw(splitTarget.currentAmount)}원) 세분화`,
      }));

      // 원본 항목이 있던 자리 그대로 분할된 배열을 펼쳐 넣어 목록 순서를 자연스럽게 이어준다.
      setTransactions((prev) => {
        const next: LedgerTransaction[] = [];
        for (const item of prev) {
          if (item.id === orig.id) {
            next.push(...splitTxs);
          } else {
            next.push(item);
          }
        }
        return next;
      });
      setSplitTarget(null);
      setEditingTxId(null);
      showToast(`${parts.length}건으로 세분화되어 저장되었습니다.`);
    } else {
      const orig = splitTarget.item;
      const splitPendings: PendingDetectedItem[] = parts.map((part, idx) => ({
        ...orig,
        id: idx === 0 ? orig.id : `${orig.id}_split_${nowStamp}_${idx}`,
        merchant: part.title,
        amount: part.amount,
        category: (orig.type ?? 'EXPENSE') === 'INCOME' ? '급여/수입' : part.category,
        dedupKey: idx === 0 ? orig.dedupKey : `${orig.dedupKey}_split_${nowStamp}_${idx}`,
        needsConfirmation: false,
      }));

      setPendingItems((prev) => {
        const next: PendingDetectedItem[] = [];
        for (const p of prev) {
          if (p.id === orig.id) {
            next.push(...splitPendings);
          } else {
            next.push(p);
          }
        }
        return next;
      });
      // 대기 건이 2건 이상으로 늘었으므로 사용자가 모든 조각을 확인하고 일괄 등록할 수 있게 multi 모드로 전환한다.
      setDetectModalMode('multi');
      setSplitTarget(null);
      showToast(`감지 내역이 ${parts.length}건으로 세분화되었습니다.`);
    }
  };

  const handleOpenDetectModal = (mode: 'single' | 'multi') => {
    if (pendingItems.length === 0) {
      showToast('대기 중인 감지 내역이 없습니다.');
      return;
    }
    setDetectModalMode(mode);
    setShowDetectModal(true);
  };

  const handleRegisterSingle = (item: PendingDetectedItem) => {
    if (item.amount <= 0) {
      showToast('금액을 확인해 주세요.');
      return;
    }
    const txType: TransactionType = item.type ?? 'EXPENSE';
    const resolvedCategory = txType === 'INCOME' ? '급여/수입' : item.category;
    const safeDay = Math.min(now.getDate(), new Date(selectedYear, selectedMonth, 0).getDate());
    const baseTime =
      item.timestampMillis ??
      new Date(
        selectedYear,
        selectedMonth - 1,
        safeDay,
        now.getHours(),
        now.getMinutes()
      ).getTime();
    const isBundled = Boolean(item.groupedSources && item.groupedSources.length > 1);
    const resolvedSource = item.source ?? 'KAKAOBANK_PUSH';
    const candidate: LedgerTransaction = {
      id: `push_${Date.now()}_0`,
      title: item.merchant,
      amount: item.amount,
      type: txType,
      category: resolvedCategory,
      timestampMillis: baseTime,
      source: resolvedSource,
      dedupKey: item.dedupKey,
      mergedDedupKeys: item.mergedDedupKeys,
      memo: isBundled
        ? '카카오뱅크 + 삼성페이 묶음 등록'
        : resolvedSource === 'SAMSUNG_PAY'
          ? '삼성페이 자동 감지 등록'
          : '카카오뱅크 자동 승인 등록',
    };

    if (isDuplicateTransaction(transactions, candidate)) {
      showToast('이미 저장된 중복 알림입니다.');
    } else {
      setTransactions((prev) => [candidate, ...prev]);
      showToast(`1건 등록 완료 (${formatKrw(item.amount)}원)`);
    }

    const fromName = (item.originalMerchant ?? item.merchant).trim();
    const toName = item.merchant.trim();
    const shouldRemember =
      Boolean(item.rememberMapping) && fromName !== '' && toName !== '' && fromName !== toName;

    if (shouldRemember) {
      setMerchantMappings((prev) => upsertMerchantMapping(prev, fromName, toName));
    }

    if (item.autoRegister && item.amount > 0) {
      void requestAndroidNotificationPermission();
      setAutoRegisterRules((prev) =>
        upsertAutoRegisterRule(prev, {
          merchantName: toName || fromName,
          originalMerchantName: fromName,
          amount: item.amount,
          type: txType,
          category: resolvedCategory,
        })
      );
    }

    setPendingItems((prev) =>
      prev
        .filter((p) => p.id !== item.id)
        .map((p) => {
          if (
            shouldRemember &&
            (p.originalMerchant ?? p.merchant).trim().toLowerCase() === fromName.toLowerCase()
          ) {
            return { ...p, originalMerchant: p.originalMerchant ?? p.merchant, merchant: toName };
          }
          return p;
        })
    );
    setShowDetectModal(false);
  };

  const handleRegisterMulti = () => {
    const validItems = pendingItems.filter((item) => item.amount > 0);
    if (validItems.length === 0) {
      showToast('확인 필요한 항목의 금액을 입력해 주세요.');
      return;
    }

    const safeDay = Math.min(now.getDate(), new Date(selectedYear, selectedMonth, 0).getDate());
    const fallbackBaseTime = new Date(
      selectedYear,
      selectedMonth - 1,
      safeDay,
      now.getHours(),
      now.getMinutes()
    ).getTime();
    const toInsert: LedgerTransaction[] = [];
    const newRules: Array<{ fromName: string; toName: string }> = [];
    const newAutoRules: Array<{
      merchantName: string;
      originalMerchantName?: string;
      amount: number;
      type: TransactionType;
      category: TransactionCategory;
    }> = [];

    validItems.forEach((item, idx) => {
      const txType: TransactionType = item.type ?? 'EXPENSE';
      const resolvedCategory = txType === 'INCOME' ? '급여/수입' : item.category;
      const isBundled = Boolean(item.groupedSources && item.groupedSources.length > 1);
      const resolvedSource = item.source ?? 'KAKAOBANK_PUSH';
      const candidate: LedgerTransaction = {
        id: `push_${Date.now()}_${idx}`,
        title: item.merchant,
        amount: item.amount,
        type: txType,
        category: resolvedCategory,
        timestampMillis: item.timestampMillis ?? fallbackBaseTime + idx * 1000,
        source: resolvedSource,
        dedupKey: item.dedupKey,
        mergedDedupKeys: item.mergedDedupKeys,
        memo: isBundled
          ? '카카오뱅크 + 삼성페이 묶음 등록'
          : resolvedSource === 'SAMSUNG_PAY'
            ? '삼성페이 자동 감지 등록'
            : '카카오뱅크 자동 승인 등록',
      };
      if (!isDuplicateTransaction(transactions, candidate)) {
        toInsert.push(candidate);
      }
      const fromName = (item.originalMerchant ?? item.merchant).trim();
      const toName = item.merchant.trim();
      if (item.rememberMapping && fromName && toName && fromName !== toName) {
        newRules.push({ fromName, toName });
      }
      if (item.autoRegister && item.amount > 0) {
        newAutoRules.push({
          merchantName: toName || fromName,
          originalMerchantName: fromName,
          amount: item.amount,
          type: txType,
          category: resolvedCategory,
        });
      }
    });

    if (newRules.length > 0) {
      setMerchantMappings((prev) =>
        newRules.reduce((acc, r) => upsertMerchantMapping(acc, r.fromName, r.toName), prev)
      );
    }
    if (newAutoRules.length > 0) {
      void requestAndroidNotificationPermission();
      setAutoRegisterRules((prev) =>
        newAutoRules.reduce((acc, r) => upsertAutoRegisterRule(acc, r), prev)
      );
    }

    if (toInsert.length > 0) {
      setTransactions((prev) => [...toInsert, ...prev]);
      const sum = toInsert.reduce((a, b) => a + b.amount, 0);
      showToast(`${toInsert.length}건 등록 완료 (총 ${formatKrw(sum)}원)`);
    } else {
      showToast('이미 저장된 중복 알림입니다.');
    }
    const remaining = pendingItems.filter((item) => item.amount <= 0);
    setPendingItems(remaining);
    if (remaining.length === 0) {
      setShowDetectModal(false);
    }
  };

  /**
   * [고정결제 자동 등록 파이프라인]
   * 대기 중인 항목(또는 새로 수신된 알림) 중 `autoRegisterRules`의 이름·금액과 일치하는 항목을
   * 즉시 가계부에 추가하고, 토스트 대신 안드로이드 시스템 상단 알림창으로만 결과를 발송합니다.
   */
  const runAutoRegisterOnItems = useCallback(
    (itemsToInspect: PendingDetectedItem[], requestOsPermission = false) => {
      const result = processAutoRegisterPendingItems({
        pendingItems: itemsToInspect,
        rules: autoRegisterRules,
        existingTransactions: transactions,
        merchantMappings,
      });

      if (result.autoRegisteredTxs.length > 0) {
        setTransactions((prev) =>
          [...result.autoRegisteredTxs, ...prev].sort(
            (a, b) => b.timestampMillis - a.timestampMillis
          )
        );
        const nowStamp = Date.now();
        const ruleIdSet = new Set(result.matchedRuleIds);
        setAutoRegisterRules((prev) =>
          prev.map((r) =>
            ruleIdSet.has(r.id) ? { ...r, lastAutoRegisteredAt: nowStamp } : r
          )
        );

        result.autoRegisteredTxs.forEach((tx) => {
          void dispatchAndroidNotification({
            title: '고정결제 자동 등록 완료',
            body: `${tx.title} ${formatKrw(tx.amount)}원 (${tx.category}) 내역이 자동으로 가계부에 등록되었습니다.`,
            tag: `auto-register-${tx.id}`,
            requestPermissionIfDefault: requestOsPermission,
          });
        });
      }

      return result;
    },
    [autoRegisterRules, transactions, merchantMappings]
  );

  /**
   * 대기열에 고정결제 규칙과 일치하는 항목이 들어왔을 때(모달이 열려 있지 않은 상태)
   * 사용자 확인 모달을 띄우지 않고 즉시 자동 등록 + 안드로이드 시스템 알림을 발송합니다.
   */
  useEffect(() => {
    if (showDetectModal || pendingItems.length === 0) return;
    const hasEnabledRule = autoRegisterRules.some((r) => r.enabled);
    if (!hasEnabledRule) return;

    const result = runAutoRegisterOnItems(pendingItems, false);
    if (result.remainingPending.length !== pendingItems.length) {
      setPendingItems(result.remainingPending);
    }
  }, [pendingItems, autoRegisterRules, showDetectModal, runAutoRegisterOnItems]);

  /**
   * 외부 안드로이드 WebView 브리지(`window.receivePaymentNotification`) 또는
   * 모의 결제 감지 이벤트를 수신하여 고정결제 일치 시 즉시 자동 등록합니다.
   */
  const handleIncomingPaymentPayload = useCallback(
    (
      payload: {
        packageName?: string;
        notificationKey?: string;
        title: string;
        body: string;
        postTimeMillis?: number;
      },
      options?: { requestOsPermission?: boolean }
    ) => {
      const postTs = payload.postTimeMillis ?? Date.now();
      const parsed = parseKakaoBankNotification({
        packageName: payload.packageName ?? KAKAOBANK_PACKAGE,
        notificationKey: payload.notificationKey,
        title: payload.title,
        body: payload.body,
        postTimeMillis: postTs,
      });
      if (!parsed) return;

      const mappedName = resolveMappedMerchantName(parsed.title, merchantMappings);
      const d = new Date(postTs);
      const timeStr = `${String(d.getHours()).padStart(2, '0')}:${String(
        d.getMinutes()
      ).padStart(2, '0')}`;
      const resolvedCategory =
        mappedName !== parsed.title && parsed.category === '기타'
          ? inferCategory(mappedName, parsed.type)
          : parsed.category;

      const incomingItem: PendingDetectedItem = {
        id: `det_${postTs}_${Math.random().toString(36).slice(2, 6)}`,
        merchant: mappedName,
        originalMerchant: parsed.title,
        amount: parsed.amount,
        type: parsed.type,
        category: resolvedCategory,
        time: timeStr,
        timestampMillis: postTs,
        source: parsed.source === 'SAMSUNG_PAY' ? 'SAMSUNG_PAY' : 'KAKAOBANK_PUSH',
        dedupKey: parsed.dedupKey,
        needsConfirmation: parsed.needsConfirmation,
      };

      const autoResult = runAutoRegisterOnItems(
        [incomingItem],
        Boolean(options?.requestOsPermission)
      );
      if (autoResult.remainingPending.length > 0) {
        setPendingItems((prev) =>
          groupCrossAppPendingItems([...prev, ...autoResult.remainingPending])
        );
      }
    },
    [merchantMappings, runAutoRegisterOnItems]
  );

  useEffect(() => {
    const win = window as unknown as {
      receivePaymentNotification?: (payload: {
        packageName?: string;
        notificationKey?: string;
        title: string;
        body: string;
        postTimeMillis?: number;
      }) => void;
    };
    win.receivePaymentNotification = (payload) => handleIncomingPaymentPayload(payload);

    const onCustomPush = (ev: Event) => {
      const detail = (ev as CustomEvent).detail;
      if (detail && typeof detail.title === 'string') {
        handleIncomingPaymentPayload(detail);
      }
    };
    window.addEventListener('clearbalance:push', onCustomPush);
    return () => {
      delete win.receivePaymentNotification;
      window.removeEventListener('clearbalance:push', onCustomPush);
    };
  }, [handleIncomingPaymentPayload]);

  /** 설정 화면에서 특정 고정결제 규칙의 "결제 감지 -> 자동 등록 -> 안드로이드 상단 알림" 흐름을 테스트합니다. */
  const handleSimulateAutoRegisterTest = async (rule: AutoRegisterRule) => {
    await requestAndroidNotificationPermission();
    const verb = rule.type === 'INCOME' ? '입금' : '출금';
    handleIncomingPaymentPayload(
      {
        packageName: KAKAOBANK_PACKAGE,
        notificationKey: `sim_rule_${rule.id}_${Date.now()}`,
        title: `${verb} ${formatKrw(rule.amount)}원`,
        body: `체크카드(1983) ${rule.originalMerchantName || rule.merchantName}`,
        postTimeMillis: Date.now(),
      },
      { requestOsPermission: true }
    );
  };

  /**
   * 묶여 있는 교차 앱(카카오뱅크 + 삼성페이) 알림을 사용자가 원할 때 2건으로 분리합니다.
   */
  const handleUnbundlePending = (id: string) => {
    const target = pendingItems.find((p) => p.id === id);
    if (!target || !target.groupedSources || target.groupedSources.length <= 1) return;

    const separated = unbundlePendingItem(target);
    setPendingItems((prev) => {
      const next: PendingDetectedItem[] = [];
      for (const p of prev) {
        if (p.id === id) {
          next.push(...separated);
        } else {
          next.push(p);
        }
      }
      return next;
    });
    setDetectModalMode('multi');
    showToast(`묶인 결제가 ${separated.length}건으로 분리되었습니다.`);
  };

  const handleExcludePending = (id: string) => {
    const target = pendingItems.find((p) => p.id === id);
    const next = pendingItems.filter((p) => p.id !== id);
    setPendingItems(next);
    showToast(`「${target ? target.merchant : '항목'}」 1건이 제외되었습니다.`);
    if (next.length === 0) {
      setShowDetectModal(false);
    }
  };

  /**
   * [엑셀·PDF 거래 일괄 병합 + 이름 규칙 자동 치환 + 최근 불러오기 배치 추적]
   */
  const handleImportExcelTransactions = (
    imported: LedgerTransaction[],
    summary: ExcelImportSummary
  ) => {
    const fileLabel = summary.fileType === 'pdf' ? 'PDF 리포트' : '엑셀/CSV';
    const mappedImported = applyMappingsToTransactions(imported, merchantMappings);

    if (mappedImported.length > 0) {
      setTransactions((prev) =>
        [...mappedImported, ...prev].sort((a, b) => b.timestampMillis - a.timestampMillis)
      );
      setLastImportBatch({
        batchId: `imp_${Date.now()}`,
        importedIds: mappedImported.map((tx) => tx.id),
        fileName: summary.fileName ?? fileLabel,
        fileType: summary.fileType ?? 'excel',
        importedAt: Date.now(),
      });

      const hasInSelectedMonth = mappedImported.some((tx) => {
        const d = new Date(tx.timestampMillis);
        return d.getFullYear() === selectedYear && d.getMonth() + 1 === selectedMonth;
      });
      if (!hasInSelectedMonth) {
        const newest = mappedImported.reduce((a, b) =>
          b.timestampMillis > a.timestampMillis ? b : a
        );
        const d = new Date(newest.timestampMillis);
        setSelectedYear(d.getFullYear());
        setSelectedMonth(d.getMonth() + 1);
      }
      notifyAction({
        title: `${fileLabel} 불러오기 완료`,
        body: `신규 ${mappedImported.length}건을 가계부에 반영했습니다 (중복 ${summary.skippedDuplicates}건 제외).`,
        toastText: `${fileLabel} ${mappedImported.length}건 불러오기 완료 (중복 ${summary.skippedDuplicates}건 제외)`,
        requestOsPermission: true,
      });
    } else {
      notifyAction({
        title: `${fileLabel} 불러오기 확인`,
        body: `모든 거래가 이미 등록되어 있어 새로 추가된 내역이 없습니다 (중복 ${summary.skippedDuplicates}건 제외).`,
        toastText: `새로 추가할 내역이 없습니다 (중복 ${summary.skippedDuplicates}건 제외)`,
        requestOsPermission: true,
      });
    }
  };

  /** PDF 내보내기(기기 저장 또는 Gmail 전송) 완료 시 토스트 + 안드로이드 시스템 상단 알림 발송 */
  const handlePdfExportNotify = (payload: PdfExportNotifyPayload) => {
    if (payload.kind === 'gmail') {
      notifyAction({
        title: 'Gmail PDF 내보내기 완료',
        body: `${payload.toEmail ?? '내 Gmail'} 주소로 ${payload.fileName} (${payload.txCount}건, ${payload.pageCount}쪽)을 전송했습니다.`,
        toastText: `${payload.toEmail ?? 'Gmail'}로 PDF 메일을 전송했습니다.`,
        requestOsPermission: true,
      });
    } else {
      notifyAction({
        title: 'PDF 파일 내보내기 완료',
        body: `${payload.fileName} (${payload.txCount}건, ${payload.pageCount}쪽) 저장이 완료되었습니다.`,
        toastText: `${payload.fileName} (${payload.pageCount}쪽) 저장 완료`,
        requestOsPermission: true,
      });
    }
  };

  return (
    <div className="bg-[#faf8ff] dark:bg-slate-950 text-sm text-[#0f172a] dark:text-slate-100 antialiased flex flex-col min-h-screen select-none relative overflow-x-hidden max-w-md mx-auto transition-colors duration-200">
      {/* PULL TO REFRESH INDICATOR */}
      <div
        className={`fixed top-14 left-1/2 -translate-x-1/2 w-full max-w-md z-40 flex items-center justify-center pointer-events-none transition-all duration-200 ${
          ptrPhase === 'idle'
            ? '-translate-y-8 opacity-0'
            : 'translate-y-2 opacity-100'
        }`}
      >
        <div className="flex items-center gap-2 px-4 py-2 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md rounded-full shadow-lg border border-[#eaedff] dark:border-slate-700 text-[#059669] dark:text-emerald-400 text-xs font-bold">
          <span
            className={`material-symbols-outlined text-[18px] ${
              ptrPhase === 'refreshing' ? 'animate-spin-fast' : ''
            }`}
          >
            {ptrPhase === 'done'
              ? 'check_circle'
              : ptrPhase === 'refreshing'
                ? 'autorenew'
                : ptrPhase === 'ready'
                  ? 'arrow_upward'
                  : 'arrow_downward'}
          </span>
          <span>
            {ptrPhase === 'done'
              ? '동기화 완료'
              : ptrPhase === 'refreshing'
                ? '최신 금융 데이터 동기화 중...'
                : ptrPhase === 'ready'
                  ? '놓아서 새로고침'
                  : '당겨서 새로고침'}
          </span>
        </div>
      </div>

      {/* TOP HEADER */}
      <header className="fixed top-0 w-full max-w-md left-1/2 -translate-x-1/2 z-30 bg-[#faf8ff]/90 dark:bg-slate-950/90 backdrop-blur-xl shadow-xs border-b border-[#eaedff] dark:border-slate-800 transition-colors">
        <div className="h-16 w-full mx-auto px-4 flex items-center justify-between">
          <button
            type="button"
            onClick={() => setShowMonthPicker(true)}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl hover:bg-[#eaedff] dark:hover:bg-slate-800 active:scale-95 transition-all"
          >
            <span className="text-lg font-bold text-[#0f172a] dark:text-slate-100 tabular-nums">
              {selectedYear}년 {selectedMonth}월
            </span>
            <span className="material-symbols-outlined text-[#64748b] dark:text-slate-400 text-[20px]">
              keyboard_arrow_down
            </span>
          </button>

          <div className="flex items-center -mr-2">
            <button
              type="button"
              onClick={() => setShowSettings(true)}
              aria-label="설정 열기"
              title="설정"
              className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-[#475569] dark:text-slate-300 hover:bg-[#eaedff] dark:hover:bg-slate-800 active:scale-95 transition-all"
            >
              <Settings className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      {/* MAIN CONTAINER */}
      <main
        className="flex-1 w-full max-w-md mx-auto pt-16 pb-20 transition-transform duration-150"
        style={pullOffset > 0 ? { transform: `translateY(${pullOffset}px)` } : undefined}
      >
        {activeTab === 'home' && (
          <HomeView
            summary={activeSummary}
            monthlyBudget={monthlyBudget}
            pendingCount={pendingItems.length}
            firstPendingMerchant={pendingItems[0]?.merchant ?? '새 결제'}
            bannerMode={detectModalMode}
            expenseCategories={expenseCategories}
            customTags={customTags}
            waterAnimationEnabled={waterAnimationEnabled}
            onOpenDetectModal={handleOpenDetectModal}
            onOpenBudgetModal={() => setShowBudgetModal(true)}
            onOpenAddTxModal={() => setShowAddTxModal(true)}
            onOpenTxModal={(tx) => setEditingTxId(tx.id)}
            onViewHistory={() => setActiveTab('history')}
            onBatchUpdateCategory={handleBatchUpdateCategory}
            onBatchDelete={handleBatchDelete}
            onOpenMergeModal={(ids) => ids.length >= 2 && setMergeTargetIds(ids)}
            onSelectionModeChange={setIsTxSelectionMode}
            onPopulateDummyData={handlePopulateDummyData}
            batchResetSeq={batchResetSeq}
          />
        )}
        {activeTab === 'history' && (
          <HistoryView
            summary={activeSummary}
            expenseCategories={expenseCategories}
            customTags={customTags}
            onOpenAddTagModal={() => setShowAddTagModal(true)}
            onOpenTxModal={(tx) => setEditingTxId(tx.id)}
            onBatchUpdateCategory={handleBatchUpdateCategory}
            onBatchDelete={handleBatchDelete}
            onOpenMergeModal={(ids) => ids.length >= 2 && setMergeTargetIds(ids)}
            onSelectionModeChange={setIsTxSelectionMode}
            batchResetSeq={batchResetSeq}
          />
        )}
        {activeTab === 'calendar' && (
          <CalendarView
            summary={activeSummary}
            expenseCategories={expenseCategories}
            customTags={customTags}
            onSelectYearMonth={(y, m) => {
              setSelectedYear(y);
              setSelectedMonth(m);
            }}
            onOpenTxModal={(tx) => setEditingTxId(tx.id)}
            onBatchUpdateCategory={handleBatchUpdateCategory}
            onBatchDelete={handleBatchDelete}
            onOpenMergeModal={(ids) => ids.length >= 2 && setMergeTargetIds(ids)}
            onSelectionModeChange={setIsTxSelectionMode}
            batchResetSeq={batchResetSeq}
          />
        )}
        {activeTab === 'monthly' && (
          <MonthlyView
            selectedYear={selectedYear}
            selectedMonth={selectedMonth}
            trendSummaries={trendSummaries}
            activeSummary={activeSummary}
            customTags={customTags}
            onSelectYearMonth={(y, m) => {
              setSelectedYear(y);
              setSelectedMonth(m);
            }}
            onOpenTxModal={(tx) => setEditingTxId(tx.id)}
            onOpenExportPdfModal={() => setShowExportPdfModal(true)}
          />
        )}
      </main>

      {/* BOTTOM NAVIGATION BAR */}
      <nav className="fixed bottom-0 w-full max-w-md left-1/2 -translate-x-1/2 z-40 bg-[#faf8ff]/95 dark:bg-slate-950/95 backdrop-blur-xl border-t border-[#eaedff] dark:border-slate-800 shadow-sm transition-colors">
        <div className="w-full mx-auto h-16 px-4 flex items-center justify-around">
          {(
            [
              { id: 'home', icon: 'home', label: '홈' },
              { id: 'history', icon: 'receipt_long', label: '내역' },
              { id: 'calendar', icon: 'calendar_month', label: '달력' },
              { id: 'monthly', icon: 'bar_chart', label: '월별' },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex flex-col items-center justify-center min-w-[50px] min-h-[44px] gap-0.5 ${
                  active
                    ? 'text-[#059669] dark:text-emerald-400 font-bold'
                    : 'text-[#475569] dark:text-slate-400 font-medium'
                }`}
              >
                <span className="material-symbols-outlined text-[24px]">{tab.icon}</span>
                <span className="text-[11px]">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* MODALS */}
      {showMonthPicker && (
        <MonthPickerModal
          year={selectedYear}
          month={selectedMonth}
          onApply={(y, m) => {
            setSelectedYear(y);
            setSelectedMonth(m);
            setShowMonthPicker(false);
            showToast(`${y}년 ${m}월 데이터로 전환되었습니다.`);
          }}
          onClose={() => setShowMonthPicker(false)}
        />
      )}

      {editingTx && (
        <TxDetailModal
          transaction={editingTx}
          allCategories={allCategories}
          customTags={customTags}
          addedTagEvent={txModalAddedTag}
          onOpenAddTagModal={() => {
            setAddTagTargetTxEdit(true);
            setShowAddTagModal(true);
          }}
          onDeleteCustomTag={handleDeleteCustomTag}
          getTagUsageCount={getTagUsageCount}
          onAttemptDeleteDefaultTag={handleAttemptDeleteDefaultTag}
          onOpenSplitModal={(tx, currentAmount, currentTitle, currentCategory) =>
            setSplitTarget({
              kind: 'tx',
              tx,
              currentAmount,
              currentTitle,
              currentCategory,
            })
          }
          onRestoreMerged={handleRestoreMergedTx}
          isAutoRegisteredRule={Boolean(
            findMatchingAutoRegisterRule(
              {
                merchant: editingTx.title,
                amount: editingTx.amount,
                type: editingTx.type,
              },
              autoRegisterRules
            )
          )}
          onToggleAutoRegister={handleToggleTxAutoRegister}
          onSave={handleSaveTx}
          onDelete={handleDeleteTx}
          onClose={() => {
            setAddTagTargetTxEdit(false);
            setEditingTxId(null);
          }}
        />
      )}

      {showBudgetModal && (
        <QuickEditBudgetModal
          budget={monthlyBudget}
          totalExpense={activeSummary.totalExpense}
          month={selectedMonth}
          onSave={(newBudget) => {
            setMonthlyBudget(newBudget);
            setShowBudgetModal(false);
            showToast('목표 예산이 업데이트되었습니다.');
          }}
          onClose={() => setShowBudgetModal(false)}
        />
      )}

      <Suspense fallback={null}>
        {showAddTxModal && (
          <AddTxModal
            selectedYear={selectedYear}
            selectedMonth={selectedMonth}
            expenseCategories={expenseCategories}
            customTags={customTags}
            addedTagEvent={manualAddAddedTag}
            onOpenAddTagModal={() => {
              setAddTagTargetManualAdd(true);
              setShowAddTagModal(true);
            }}
            onDeleteCustomTag={handleDeleteCustomTag}
            getTagUsageCount={getTagUsageCount}
            onAttemptDeleteDefaultTag={handleAttemptDeleteDefaultTag}
            onAddTx={handleManualAddTx}
            onClose={() => {
              setAddTagTargetManualAdd(false);
              setShowAddTxModal(false);
            }}
          />
        )}

        {showDetectModal && (
          <KakaoDetectModal
            initialMode={detectModalMode}
            pendingItems={pendingItems}
            expenseCategories={expenseCategories}
            customTags={customTags}
            onExcludePending={handleExcludePending}
            onUnbundlePending={handleUnbundlePending}
            onRegisterSingle={handleRegisterSingle}
            onRegisterMulti={handleRegisterMulti}
            onUpdatePendingCategory={(id, cat) =>
              setPendingItems((prev) =>
                prev.map((p) => (p.id === id ? { ...p, category: cat } : p))
              )
            }
            onUpdatePendingAmount={(id, amt) =>
              setPendingItems((prev) =>
                prev.map((p) =>
                  p.id === id
                    ? { ...p, amount: amt, needsConfirmation: amt <= 0 ? true : false }
                    : p
                )
              )
            }
            onUpdatePendingMerchant={(id, merchant) =>
              setPendingItems((prev) =>
                prev.map((p) =>
                  p.id === id
                    ? {
                        ...p,
                        originalMerchant: p.originalMerchant ?? p.merchant,
                        merchant,
                      }
                    : p
                )
              )
            }
            onUpdatePendingRememberMapping={(id, remember) =>
              setPendingItems((prev) =>
                prev.map((p) => (p.id === id ? { ...p, rememberMapping: remember } : p))
              )
            }
            onUpdatePendingAutoRegister={(id, enabled) => {
              if (enabled) {
                void requestAndroidNotificationPermission();
              }
              setPendingItems((prev) =>
                prev.map((p) => (p.id === id ? { ...p, autoRegister: enabled } : p))
              );
            }}
            onOpenAddTagModal={(targetItemId) => {
              setAddTagTargetPendingId(targetItemId);
              setShowAddTagModal(true);
            }}
            onDeleteCustomTag={handleDeleteCustomTag}
            getTagUsageCount={getTagUsageCount}
            onAttemptDeleteDefaultTag={handleAttemptDeleteDefaultTag}
            onOpenSplitModal={(item) =>
              setSplitTarget({
                kind: 'pending',
                item,
              })
            }
            onUpdatePendingType={(id: string, nextType: TransactionType) =>
              setPendingItems((prev) =>
                prev.map((p) =>
                  p.id === id
                    ? {
                        ...p,
                        type: nextType,
                        category:
                          nextType === 'INCOME'
                            ? '급여/수입'
                            : p.category === '급여/수입'
                              ? inferCategory(p.merchant, 'EXPENSE')
                              : p.category,
                        needsConfirmation: p.amount <= 0 ? true : false,
                      }
                    : p
                )
              )
            }
            onClose={() => setShowDetectModal(false)}
          />
        )}

        {splitTarget && (
          <SplitTxModal
            originalTitle={
              splitTarget.kind === 'tx'
                ? splitTarget.currentTitle
                : splitTarget.item.merchant
            }
            totalAmount={
              splitTarget.kind === 'tx'
                ? splitTarget.currentAmount
                : splitTarget.item.amount
            }
            txType={
              splitTarget.kind === 'tx'
                ? splitTarget.tx.type
                : splitTarget.item.type ?? 'EXPENSE'
            }
            initialCategory={
              splitTarget.kind === 'tx'
                ? splitTarget.currentCategory
                : splitTarget.item.category
            }
            categories={expenseCategories}
            customTags={customTags}
            onApplySplit={handleApplySplit}
            onClose={() => setSplitTarget(null)}
          />
        )}

        {showAddTagModal && (
          <AddTagModal
            existingCategories={allCategories}
            onAddTag={(newTag) => {
              setCustomTags((prev) => [...prev, newTag]);
              if (addTagTargetPendingId) {
                setPendingItems((prev) =>
                  prev.map((p) =>
                    p.id === addTagTargetPendingId ? { ...p, category: newTag.name } : p
                  )
                );
                setAddTagTargetPendingId(null);
              }
              if (addTagTargetTxEdit) {
                setTxModalAddedTag((prev) => ({
                  name: newTag.name,
                  seq: (prev?.seq ?? 0) + 1,
                }));
                setAddTagTargetTxEdit(false);
              }
              if (addTagTargetManualAdd) {
                setManualAddAddedTag((prev) => ({
                  name: newTag.name,
                  seq: (prev?.seq ?? 0) + 1,
                }));
                setAddTagTargetManualAdd(false);
              }
              setShowAddTagModal(false);
              showToast(`「${newTag.name}」 태그가 추가되었습니다.`);
            }}
            onClose={() => {
              setAddTagTargetPendingId(null);
              setAddTagTargetTxEdit(false);
              setAddTagTargetManualAdd(false);
              setShowAddTagModal(false);
            }}
          />
        )}

        {mergeTargetIds && mergeTargetIds.length >= 2 && (
          <MergeTxModal
            transactions={transactions.filter((tx) => mergeTargetIds.includes(tx.id))}
            allCategories={allCategories}
            customTags={customTags}
            onConfirmMerge={handleConfirmMerge}
            onClose={() => setMergeTargetIds(null)}
          />
        )}

        {showSettings && (
          <SettingsModal
            darkMode={darkMode}
            onToggleDarkMode={() => setDarkMode((prev) => !prev)}
            waterAnimationEnabled={waterAnimationEnabled}
            onToggleWaterAnimation={() => setWaterAnimationEnabled((prev) => !prev)}
            autoExportConfig={autoExportConfig}
            onUpdateAutoExportConfig={setAutoExportConfig}
            connectedGoogleEmail={connectedGoogleEmail}
            onGoogleSignIn={async () => {
              try {
                const res = await googleSignInForGmail();
                const email = res.user.email ?? getConnectedGoogleEmail();
                setConnectedGoogleEmail(email);
                showToast(`${email ?? 'Google 계정'} 연결 완료 (로그아웃 전까지 유지)`);
              } catch (err) {
                showToast(
                  err instanceof Error ? err.message : 'Google 로그인에 실패했습니다.'
                );
              }
            }}
            onGoogleSignOut={async () => {
              await googleSignOut();
              setConnectedGoogleEmail(null);
              showToast('Google 계정에서 로그아웃되었습니다.');
            }}
            merchantMappings={merchantMappings}
            onAddMerchantMapping={handleAddMerchantMapping}
            onUpdateMerchantMapping={handleUpdateMerchantMapping}
            onDeleteMerchantMapping={handleDeleteMerchantMapping}
            autoRegisterRules={autoRegisterRules}
            onToggleAutoRegisterRule={handleToggleAutoRegisterRule}
            onDeleteAutoRegisterRule={handleDeleteAutoRegisterRule}
            onSimulateAutoRegisterTest={handleSimulateAutoRegisterTest}
            lastImportBatch={lastImportBatch}
            onRollbackLastImport={handleRollbackLastImport}
            onResetTransactions={handleResetTransactions}
            onPopulateDummyData={handlePopulateDummyData}
            existingTransactions={transactions}
            onImportTransactions={handleImportExcelTransactions}
            onOpenExportPdfModal={() => setShowExportPdfModal(true)}
            onToast={showToast}
            onClose={() => setShowSettings(false)}
          />
        )}

        {showExportPdfModal && (
          <ExportPdfModal
            summary={activeSummary}
            monthlyBudget={monthlyBudget}
            onToast={showToast}
            onExportNotify={handlePdfExportNotify}
            onClose={() => setShowExportPdfModal(false)}
          />
        )}
      </Suspense>

      {/* TOAST NOTIFICATION */}
      {toastMsg && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-[9999] flex items-center justify-center gap-2 px-4 py-2.5 rounded-full bg-slate-900/95 dark:bg-slate-800/95 text-white text-xs font-semibold shadow-2xl backdrop-blur-md border border-slate-700/60 max-w-[320px] whitespace-nowrap">
          <div className="w-5 h-5 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center flex-shrink-0">
            <span className="material-symbols-outlined text-[14px]">check_circle</span>
          </div>
          <span className="truncate leading-tight text-center">{toastMsg}</span>
        </div>
      )}
    </div>
  );
}
