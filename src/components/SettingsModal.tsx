/**
 * ============================================================================
 * [모듈 개요] SettingsModal — 앱 환경설정, 이름 규칙, 자동 내보내기, 불러오기/롤백 및 초기화 모달
 * ============================================================================
 * 1. 이 모듈이 존재하는 이유:
 *    - 다크 테마, 중앙 원 물 애니메이션, 매월 자동 PDF 내보내기 예약 설정을 제어합니다.
 *    - "다음에도 기억"으로 저장된 거래처명 치환 규칙을 조회·수정·삭제할 수 있습니다.
 *    - 엑셀/CSV/PDF 파일을 통합 창구로 불러오고, 가장 최근 불러온 항목만 선택 롤백합니다.
 *    - 모든 결제 내역을 비우는 초기화 기능을 제공합니다.
 * ============================================================================
 */
import React, { useEffect, useRef, useState } from 'react';
import {
  BatteryCharging,
  BellRing,
  BookmarkCheck,
  CalendarClock,
  Check,
  CheckCircle2,
  Database,
  Droplets,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  Lock,
  LogOut,
  Moon,
  Pencil,
  Play,
  Plus,
  Repeat,
  RotateCcw,
  ShieldCheck,
  Sun,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  AutoExportConfig,
  AutoRegisterRule,
  LastImportBatch,
  LedgerTransaction,
  MerchantNameMapping,
} from '../types/ledger';
import {
  AndroidPermissionsSnapshot,
  dispatchAndroidNotification,
  getAndroidPermissionsSnapshot,
  openAndroidBatteryOptimizationSettings,
  openAndroidNotificationListenerSettings,
  requestAndroidNotificationPermission,
} from '../utils/androidNotification';
import type { ExcelImportSummary } from '../utils/excelImporter';
import { formatKrw } from '../utils/kakaoBankParser';

interface SettingsModalProps {
  darkMode: boolean;
  onToggleDarkMode: () => void;
  waterAnimationEnabled: boolean;
  onToggleWaterAnimation: () => void;
  autoExportConfig: AutoExportConfig;
  onUpdateAutoExportConfig: (next: AutoExportConfig) => void;
  connectedGoogleEmail: string | null;
  onGoogleSignIn: () => Promise<void>;
  onGoogleSignOut: () => Promise<void>;
  merchantMappings: MerchantNameMapping[];
  onAddMerchantMapping: (fromName: string, toName: string) => void;
  onUpdateMerchantMapping: (id: string, fromName: string, toName: string) => void;
  onDeleteMerchantMapping: (id: string) => void;
  autoRegisterRules: AutoRegisterRule[];
  onToggleAutoRegisterRule: (id: string) => void;
  onDeleteAutoRegisterRule: (id: string) => void;
  onSimulateAutoRegisterTest?: (rule: AutoRegisterRule) => void;
  lastImportBatch: LastImportBatch | null;
  onRollbackLastImport: () => void;
  onResetTransactions: () => void;
  onPopulateDummyData?: () => void;
  existingTransactions: LedgerTransaction[];
  onImportTransactions: (imported: LedgerTransaction[], summary: ExcelImportSummary) => void;
  onOpenExportPdfModal?: () => void;
  onToast?: (msg: string) => void;
  onClose: () => void;
}

const AUTO_EXPORT_DAYS = [
  ...Array.from({ length: 28 }, (_, idx) => ({
    value: idx + 1,
    label: `매월 ${idx + 1}일`,
  })),
  { value: 31, label: '매월 말일' },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  darkMode,
  onToggleDarkMode,
  waterAnimationEnabled,
  onToggleWaterAnimation,
  autoExportConfig,
  onUpdateAutoExportConfig,
  connectedGoogleEmail,
  onGoogleSignIn,
  onGoogleSignOut,
  merchantMappings,
  onAddMerchantMapping,
  onUpdateMerchantMapping,
  onDeleteMerchantMapping,
  autoRegisterRules,
  onToggleAutoRegisterRule,
  onDeleteAutoRegisterRule,
  onSimulateAutoRegisterTest,
  lastImportBatch,
  onRollbackLastImport,
  onResetTransactions,
  onPopulateDummyData,
  existingTransactions,
  onImportTransactions,
  onOpenExportPdfModal,
  onToast,
  onClose,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [importResult, setImportResult] = useState<ExcelImportSummary | null>(null);

  // Google 계정 로그인/로그아웃 및 안드로이드 앱 필수 권한 상태
  const [isAuthBusy, setIsAuthBusy] = useState(false);
  const [androidPerms, setAndroidPerms] = useState<AndroidPermissionsSnapshot>(() =>
    getAndroidPermissionsSnapshot()
  );

  // 이름 매핑 편집 상태
  const [editingMapId, setEditingMapId] = useState<string | null>(null);
  const [editFromName, setEditFromName] = useState('');
  const [editToName, setEditToName] = useState('');
  const [showAddMapForm, setShowAddMapForm] = useState(false);
  const [newFromName, setNewFromName] = useState('');
  const [newToName, setNewToName] = useState('');

  // 결제 항목 초기화 확인 상태
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    const refreshPermissions = () => {
      setAndroidPerms(getAndroidPermissionsSnapshot());
    };
    refreshPermissions();
    window.addEventListener('focus', refreshPermissions);
    window.addEventListener('clearbalance:permissions-changed', refreshPermissions);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        refreshPermissions();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('focus', refreshPermissions);
      window.removeEventListener('clearbalance:permissions-changed', refreshPermissions);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  /** [비동기 엑셀/PDF 파일 불러오기 파이프라인] */
  const handleImport = async () => {
    if (!selectedFile || isLoading) return;
    setIsLoading(true);
    setErrorMessage(null);
    setImportResult(null);

    try {
      const { readAndImportExcelFile } = await import('../utils/excelImporter');
      const summary = await readAndImportExcelFile({
        file: selectedFile,
        password: password.trim(),
        existingTransactions,
      });

      if (summary.totalParsed === 0) {
        setErrorMessage(
          '거래 내역을 인식하지 못했습니다. 거래일시, 구분/금액, 내용 열이 포함된 카카오뱅크 엑셀 또는 월간살림 PDF 리포트인지 확인해주세요.'
        );
      } else {
        setImportResult(summary);
        onImportTransactions(summary.imported, summary);
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : '파일을 불러오지 못했습니다.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[440px] max-h-[90vh] flex flex-col bg-[#faf8ff] dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl shadow-2xl border border-[#eaedff] dark:border-slate-800 overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-4 bg-white dark:bg-slate-900 border-b border-[#eaedff] dark:border-slate-800 flex items-center justify-between flex-shrink-0">
          <div>
            <h2 className="text-base font-bold text-[#0f172a] dark:text-slate-100">설정</h2>
            <p className="text-[11px] text-[#64748b] dark:text-slate-400">
              화면 테마, 기억된 이름 규칙, 불러오기/롤백 및 초기화
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="설정 닫기"
            className="min-w-[44px] min-h-[44px] -mr-2 rounded-full flex items-center justify-center text-[#64748b] dark:text-slate-400 hover:bg-[#eaedff] dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="p-4 space-y-5 overflow-y-auto">
          {/* ==================== 섹션 1: 화면 및 애니메이션 ==================== */}
          <section aria-labelledby="settings-heading-display" className="space-y-2.5">
            <h3
              id="settings-heading-display"
              className="px-1 text-xs font-extrabold tracking-tight text-[#475569] dark:text-slate-300"
            >
              화면 및 애니메이션
            </h3>

            {/* 1. Dark Theme Toggle */}
            <div className="bg-white dark:bg-slate-800/80 rounded-2xl p-4 border border-[#eaedff] dark:border-slate-700/70 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-[#f2f3ff] dark:bg-slate-700/70 text-[#059669] dark:text-emerald-400 flex items-center justify-center flex-shrink-0">
                  {darkMode ? <Moon className="w-5 h-5" /> : <Sun className="w-5 h-5" />}
                </div>
                <div className="min-w-0">
                  <span className="text-sm font-bold text-[#0f172a] dark:text-slate-100 block">
                    다크 테마
                  </span>
                  <span className="text-[11px] text-[#64748b] dark:text-slate-400 block">
                    {darkMode ? '어두운 테마 사용 중' : '밝은 라이트 테마 사용 중'}
                  </span>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={darkMode}
                aria-label="다크 테마 전환"
                onClick={onToggleDarkMode}
                className={`relative inline-flex h-7 w-12 flex-shrink-0 cursor-pointer items-center rounded-full transition-colors duration-200 ${
                  darkMode ? 'bg-[#059669]' : 'bg-slate-300 dark:bg-slate-600'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform duration-200 ${
                    darkMode ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {/* 2. Central Gauge Water Animation Toggle */}
            <div className="bg-white dark:bg-slate-800/80 rounded-2xl p-4 border border-[#eaedff] dark:border-slate-700/70 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-[#f2f3ff] dark:bg-slate-700/70 text-[#059669] dark:text-emerald-400 flex items-center justify-center flex-shrink-0">
                  <Droplets className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <span className="text-sm font-bold text-[#0f172a] dark:text-slate-100 block">
                    중앙 원 물 애니메이션
                  </span>
                  <span className="text-[11px] text-[#64748b] dark:text-slate-400 block">
                    {waterAnimationEnabled
                      ? '물 차오름 · 예산 초과 시 물 분출 이펙트 표시 중'
                      : '기본 원형 게이지 표시 중'}
                  </span>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={waterAnimationEnabled}
                aria-label="중앙 원 물 애니메이션 전환"
                onClick={onToggleWaterAnimation}
                className={`relative inline-flex h-7 w-12 flex-shrink-0 cursor-pointer items-center rounded-full transition-colors duration-200 ${
                  waterAnimationEnabled ? 'bg-[#059669]' : 'bg-slate-300 dark:bg-slate-600'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform duration-200 ${
                    waterAnimationEnabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          </section>

          {/* ==================== 섹션 2: PDF 내보내기 및 Google 계정 ==================== */}
          <section aria-labelledby="settings-heading-export" className="space-y-2.5">
            <h3
              id="settings-heading-export"
              className="px-1 text-xs font-extrabold tracking-tight text-[#475569] dark:text-slate-300"
            >
              PDF 내보내기 및 Google 계정
            </h3>

            {/* PDF Export & Persistent OAuth Session Card */}
            <div className="bg-white dark:bg-slate-800/80 rounded-2xl p-4 border border-[#eaedff] dark:border-slate-700/70 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-[#059669] dark:text-emerald-400 flex items-center justify-center flex-shrink-0">
                    <FileText className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <span className="text-sm font-bold text-[#0f172a] dark:text-slate-100 block">
                      PDF 내보내기 · Gmail 전송
                    </span>
                    <span className="text-[11px] text-[#64748b] dark:text-slate-400 block truncate">
                      {connectedGoogleEmail
                        ? `연결된 계정: ${connectedGoogleEmail} (로그아웃 전까지 유지)`
                        : 'Google 계정을 연결하면 재로그인 없이 Gmail 발송 가능'}
                    </span>
                  </div>
                </div>

                {onOpenExportPdfModal && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenExportPdfModal();
                    }}
                    className="px-3.5 py-2 rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-xs font-bold flex-shrink-0 active:scale-95 transition-all shadow-xs whitespace-nowrap"
                  >
                    내보내기
                  </button>
                )}
              </div>

              <div className="pt-2 border-t border-[#eaedff] dark:border-slate-700/70 flex items-center justify-between gap-2">
                {connectedGoogleEmail ? (
                  <>
                    <span className="text-[11px] font-semibold text-[#059669] dark:text-emerald-400 truncate">
                      ✓ {connectedGoogleEmail} 자동 로그인 유지 중
                    </span>
                    <button
                      type="button"
                      disabled={isAuthBusy}
                      onClick={async () => {
                        setIsAuthBusy(true);
                        try {
                          await onGoogleSignOut();
                        } finally {
                          setIsAuthBusy(false);
                        }
                      }}
                      className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-[#f2f3ff] dark:bg-slate-900 text-[10px] font-bold text-[#64748b] dark:text-slate-300 hover:text-[#e11d48] inline-flex items-center gap-1 flex-shrink-0"
                    >
                      <LogOut className="w-3 h-3" />
                      <span>로그아웃</span>
                    </button>
                  </>
                ) : (
                  <>
                    <span className="text-[11px] text-[#64748b] dark:text-slate-400">
                      연결된 Google 계정 없음
                    </span>
                    <button
                      type="button"
                      disabled={isAuthBusy}
                      onClick={async () => {
                        setIsAuthBusy(true);
                        try {
                          await onGoogleSignIn();
                        } finally {
                          setIsAuthBusy(false);
                        }
                      }}
                      className="px-2.5 py-1 rounded-lg bg-[#f2f3ff] dark:bg-slate-900 border border-[#dae2fd] dark:border-slate-700 text-[11px] font-bold text-[#059669] dark:text-emerald-400 flex-shrink-0"
                    >
                      {isAuthBusy ? '연결 중...' : 'Google 로그인'}
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Monthly Auto-Export Scheduler (details visible ONLY when enabled) */}
            <div className="bg-white dark:bg-slate-800/80 rounded-2xl p-4 border border-[#eaedff] dark:border-slate-700/70 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-[#f2f3ff] dark:bg-slate-700/70 text-[#059669] dark:text-emerald-400 flex items-center justify-center flex-shrink-0">
                    <CalendarClock className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <span className="text-sm font-bold text-[#0f172a] dark:text-slate-100 block">
                      매달 자동 PDF 내보내기
                    </span>
                    <span className="text-[11px] text-[#64748b] dark:text-slate-400 block">
                      {autoExportConfig.enabled
                        ? `${
                            autoExportConfig.dayOfMonth >= 31
                              ? '매월 말일'
                              : `매월 ${autoExportConfig.dayOfMonth}일`
                          } 자동 실행 예약됨`
                        : '활성화하면 실행 날짜와 자동 저장·발송 방식을 설정할 수 있습니다'}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={autoExportConfig.enabled}
                  aria-label="매달 자동 PDF 내보내기 전환"
                  onClick={() =>
                    onUpdateAutoExportConfig({
                      ...autoExportConfig,
                      enabled: !autoExportConfig.enabled,
                    })
                  }
                  className={`relative inline-flex h-7 w-12 flex-shrink-0 cursor-pointer items-center rounded-full transition-colors duration-200 ${
                    autoExportConfig.enabled ? 'bg-[#059669]' : 'bg-slate-300 dark:bg-slate-600'
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform duration-200 ${
                      autoExportConfig.enabled ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              {autoExportConfig.enabled && (
                <div className="pt-2.5 border-t border-[#eaedff] dark:border-slate-700/70 space-y-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <label
                      htmlFor="autoExportDaySelect"
                      className="text-xs font-bold text-[#334155] dark:text-slate-200"
                    >
                      매달 실행 날짜
                    </label>
                    <select
                      id="autoExportDaySelect"
                      aria-label="매달 자동 내보내기 날짜"
                      value={autoExportConfig.dayOfMonth}
                      onChange={(e) =>
                        onUpdateAutoExportConfig({
                          ...autoExportConfig,
                          dayOfMonth: Number(e.target.value),
                        })
                      }
                      className="px-3 py-1.5 rounded-xl border border-[#dae2fd] dark:border-slate-700 bg-[#f2f3ff] dark:bg-slate-900 text-xs font-bold text-[#0f172a] dark:text-slate-100 focus:outline-none focus:border-[#059669]"
                    >
                      {AUTO_EXPORT_DAYS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="flex items-center gap-2 text-xs text-[#334155] dark:text-slate-300 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={autoExportConfig.downloadLocal}
                        onChange={(e) =>
                          onUpdateAutoExportConfig({
                            ...autoExportConfig,
                            downloadLocal: e.target.checked,
                          })
                        }
                        className="w-4 h-4 accent-[#059669] rounded"
                      />
                      <span>기기(브라우저)로 PDF 자동 저장</span>
                    </label>
                    <label className="flex items-center gap-2 text-xs text-[#334155] dark:text-slate-300 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={autoExportConfig.sendViaGmail}
                        onChange={(e) =>
                          onUpdateAutoExportConfig({
                            ...autoExportConfig,
                            sendViaGmail: e.target.checked,
                          })
                        }
                        className="w-4 h-4 accent-[#059669] rounded"
                      />
                      <span>
                        내 Gmail로 자동 발송{' '}
                        <span className="text-[11px] text-[#64748b] dark:text-slate-400">
                          ({connectedGoogleEmail ? connectedGoogleEmail : 'Google 로그인 시 동작'})
                        </span>
                      </span>
                    </label>
                  </div>

                  {autoExportConfig.lastRunYm && (
                    <p className="text-[11px] text-[#059669] dark:text-emerald-400 font-medium">
                      최근 자동 내보내기 완료 월: {autoExportConfig.lastRunYm}
                    </p>
                  )}
                </div>
              )}
            </div>
          </section>

          {/* ==================== 섹션 3: 안드로이드 필수 권한 및 알림 ==================== */}
          <section aria-labelledby="settings-heading-notifications" className="space-y-2.5">
            <h3
              id="settings-heading-notifications"
              className="px-1 text-xs font-extrabold tracking-tight text-[#475569] dark:text-slate-300"
            >
              안드로이드 필수 권한 및 알림
            </h3>

            <div className="bg-white dark:bg-slate-800/80 rounded-2xl p-4 border border-[#eaedff] dark:border-slate-700/70 divide-y divide-[#eaedff] dark:divide-slate-700/70">
              {/* 1. 결제 알림 접근 허용 (NotificationListenerService) */}
              <div className="pb-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-[#059669] dark:text-emerald-400 flex items-center justify-center flex-shrink-0">
                      <ShieldCheck className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <span className="text-sm font-bold text-[#0f172a] dark:text-slate-100 block">
                        결제 알림 접근 권한 (NotificationListener)
                      </span>
                      <span className="text-[11px] text-[#64748b] dark:text-slate-400 block">
                        카카오뱅크·삼성페이 결제 알림을 실시간으로 자동 감지
                      </span>
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold flex-shrink-0 ${
                      androidPerms.notificationListener === 'granted'
                        ? 'bg-emerald-50 dark:bg-emerald-950/60 text-[#059669] dark:text-emerald-400'
                        : androidPerms.notificationListener === 'needed'
                          ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400'
                          : 'bg-[#f2f3ff] dark:bg-slate-700 text-[#64748b] dark:text-slate-300'
                    }`}
                  >
                    {androidPerms.notificationListener === 'granted'
                      ? '허용됨'
                      : androidPerms.notificationListener === 'needed'
                        ? '허용 필요'
                        : 'APK 전용'}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const opened = openAndroidNotificationListenerSettings();
                    if (!opened) {
                      onToast?.(
                        '안드로이드 APK 설치 후 [설정 > 알림 > 알림 접근 허용 > 월간살림]에서 켤 수 있습니다.'
                      );
                    }
                  }}
                  className="w-full py-2 rounded-xl bg-[#f2f3ff] dark:bg-slate-900 border border-[#dae2fd] dark:border-slate-700 text-xs font-bold text-[#0f172a] dark:text-slate-200 hover:bg-[#eaedff] dark:hover:bg-slate-800"
                >
                  {androidPerms.notificationListener === 'granted'
                    ? '알림 접근 설정 확인'
                    : '알림 접근 권한 설정 열기'}
                </button>
              </div>

              {/* 2. 상단 알림 표시 권한 (POST_NOTIFICATIONS) */}
              <div className="py-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 flex items-center justify-center flex-shrink-0">
                      <BellRing className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <span className="text-sm font-bold text-[#0f172a] dark:text-slate-100 block">
                        상단 알림 표시 권한 (POST_NOTIFICATIONS)
                      </span>
                      <span className="text-[11px] text-[#64748b] dark:text-slate-400 block">
                        고정결제 자동 등록 및 내보내기·불러오기 결과를 상태바에 표시
                      </span>
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold flex-shrink-0 ${
                      androidPerms.postNotifications === 'granted'
                        ? 'bg-emerald-50 dark:bg-emerald-950/60 text-[#059669] dark:text-emerald-400'
                        : androidPerms.postNotifications === 'denied'
                          ? 'bg-rose-50 dark:bg-rose-950/60 text-[#e11d48] dark:text-rose-400'
                          : 'bg-[#f2f3ff] dark:bg-slate-700 text-[#64748b] dark:text-slate-300'
                    }`}
                  >
                    {androidPerms.postNotifications === 'granted'
                      ? '허용됨'
                      : androidPerms.postNotifications === 'denied'
                        ? '차단됨'
                        : androidPerms.postNotifications === 'default'
                          ? '허용 필요'
                          : '미지원'}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  {androidPerms.postNotifications !== 'granted' &&
                    androidPerms.postNotifications !== 'unsupported' && (
                      <button
                        type="button"
                        onClick={async () => {
                          const next = await requestAndroidNotificationPermission();
                          setAndroidPerms(getAndroidPermissionsSnapshot());
                          if (!androidPerms.isNativeApk) {
                            onToast?.(
                              next === 'granted'
                                ? '상단 알림 권한이 허용되었습니다.'
                                : '알림 설정에서 권한을 허용해 주세요.'
                            );
                          }
                        }}
                        className="flex-1 py-2 rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-xs font-bold"
                      >
                        알림 권한 허용
                      </button>
                    )}
                  <button
                    type="button"
                    onClick={async () => {
                      const ok = await dispatchAndroidNotification({
                        title: '월간살림 · 시스템 알림 연결됨',
                        body: '안드로이드 상단 상태바를 내려 고정결제 자동 등록 및 내보내기 알림을 받을 수 있습니다.',
                        requestPermissionIfDefault: true,
                      });
                      setAndroidPerms(getAndroidPermissionsSnapshot());
                      onToast?.(
                        ok
                          ? '안드로이드 상단 알림을 발송했습니다.'
                          : '알림 권한이 허용되어 있는지 확인해 주세요.'
                      );
                    }}
                    className="flex-1 py-2 rounded-xl bg-[#f2f3ff] dark:bg-slate-900 border border-[#dae2fd] dark:border-slate-700 text-xs font-bold text-[#0f172a] dark:text-slate-200 hover:bg-[#eaedff] dark:hover:bg-slate-800"
                  >
                    상단 알림 테스트
                  </button>
                </div>
              </div>

              {/* 3. 배터리 최적화 제외 (백그라운드 실시간 감지 유지) */}
              <div className="pt-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-sky-50 dark:bg-sky-950/50 text-sky-600 dark:text-sky-400 flex items-center justify-center flex-shrink-0">
                      <BatteryCharging className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <span className="text-sm font-bold text-[#0f172a] dark:text-slate-100 block">
                        배터리 최적화 제외 (백그라운드 유지)
                      </span>
                      <span className="text-[11px] text-[#64748b] dark:text-slate-400 block">
                        화면 꺼짐·절전 상태에서도 결제 알림 감지가 종료되지 않도록 보호
                      </span>
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold flex-shrink-0 ${
                      androidPerms.batteryOptimization === 'granted'
                        ? 'bg-emerald-50 dark:bg-emerald-950/60 text-[#059669] dark:text-emerald-400'
                        : androidPerms.batteryOptimization === 'needed'
                          ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400'
                          : 'bg-[#f2f3ff] dark:bg-slate-700 text-[#64748b] dark:text-slate-300'
                    }`}
                  >
                    {androidPerms.batteryOptimization === 'granted'
                      ? '제외됨'
                      : androidPerms.batteryOptimization === 'needed'
                        ? '해제 필요'
                        : 'APK 전용'}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const opened = openAndroidBatteryOptimizationSettings();
                    if (!opened) {
                      onToast?.(
                        '안드로이드 APK 설치 후 [앱 정보 > 배터리 > 제한 없음]으로 설정하면 백그라운드에서도 안정적으로 감지됩니다.'
                      );
                    }
                  }}
                  className="w-full py-2 rounded-xl bg-[#f2f3ff] dark:bg-slate-900 border border-[#dae2fd] dark:border-slate-700 text-xs font-bold text-[#0f172a] dark:text-slate-200 hover:bg-[#eaedff] dark:hover:bg-slate-800"
                >
                  {androidPerms.batteryOptimization === 'granted'
                    ? '배터리 최적화 상태 확인'
                    : '배터리 최적화 제외 설정'}
                </button>
              </div>
            </div>
          </section>

          {/* ==================== 섹션 4: 결제처 이름 자동 치환 ==================== */}
          <section aria-labelledby="settings-heading-mappings" className="space-y-2.5">
            <h3
              id="settings-heading-mappings"
              className="px-1 text-xs font-extrabold tracking-tight text-[#475569] dark:text-slate-300"
            >
              결제처 이름 자동 치환
            </h3>

            <div className="bg-white dark:bg-slate-800/80 rounded-2xl p-4 border border-[#eaedff] dark:border-slate-700/70 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-[#059669] dark:text-emerald-400 flex items-center justify-center flex-shrink-0">
                    <BookmarkCheck className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h4 className="text-sm font-bold text-[#0f172a] dark:text-slate-100">
                      기억된 이름 규칙 (다음에도 기억)
                    </h4>
                    <p className="text-[11px] text-[#64748b] dark:text-slate-400">
                      동일한 결제처가 뜨면 자동으로 바꿀 이름 목록 ({merchantMappings.length}개)
                    </p>
                  </div>
                </div>
              <button
                type="button"
                onClick={() => setShowAddMapForm((v) => !v)}
                className="px-2 py-1 rounded-lg bg-[#f2f3ff] dark:bg-slate-700 text-[11px] font-bold text-[#059669] dark:text-emerald-400 inline-flex items-center gap-1 flex-shrink-0"
              >
                <Plus className="w-3 h-3" />
                <span>추가</span>
              </button>
            </div>

            {showAddMapForm && (
              <div className="p-2.5 rounded-xl bg-[#f2f3ff] dark:bg-slate-900/70 border border-[#dae2fd] dark:border-slate-700 space-y-2">
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="text"
                    placeholder="원래 이름"
                    value={newFromName}
                    onChange={(e) => setNewFromName(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-[#dae2fd] dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-[#0f172a] dark:text-slate-100"
                  />
                  <input
                    type="text"
                    placeholder="바꿀 이름"
                    value={newToName}
                    onChange={(e) => setNewToName(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-[#dae2fd] dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-[#0f172a] dark:text-slate-100"
                  />
                </div>
                <div className="flex justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setShowAddMapForm(false);
                      setNewFromName('');
                      setNewToName('');
                    }}
                    className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 text-[11px] font-bold text-[#64748b]"
                  >
                    취소
                  </button>
                  <button
                    type="button"
                    disabled={!newFromName.trim() || !newToName.trim()}
                    onClick={() => {
                      onAddMerchantMapping(newFromName.trim(), newToName.trim());
                      setShowAddMapForm(false);
                      setNewFromName('');
                      setNewToName('');
                    }}
                    className="px-2.5 py-1 rounded-lg bg-[#059669] disabled:opacity-45 text-white text-[11px] font-bold"
                  >
                    규칙 저장
                  </button>
                </div>
              </div>
            )}

            {merchantMappings.length === 0 ? (
              <p className="text-[11px] text-[#64748b] dark:text-slate-400 bg-[#f2f3ff]/60 dark:bg-slate-900/50 rounded-xl p-2.5">
                결제 등록·수정 시 "다음에도 기억"을 누르면 여기에 자동 치환 규칙이 저장됩니다.
              </p>
            ) : (
              <div className="space-y-1.5 max-h-48 overflow-y-auto">
                {merchantMappings.map((m) => (
                  <div
                    key={m.id}
                    className="rounded-xl bg-[#f2f3ff]/75 dark:bg-slate-900/70 border border-[#eaedff] dark:border-slate-700 px-3 py-2"
                  >
                    {editingMapId === m.id ? (
                      <div className="space-y-1.5">
                        <div className="grid grid-cols-2 gap-1.5">
                          <input
                            type="text"
                            aria-label="원래 이름 수정"
                            value={editFromName}
                            onChange={(e) => setEditFromName(e.target.value)}
                            className="px-2 py-1 rounded-lg border border-[#059669]/40 bg-white dark:bg-slate-900 text-xs text-[#0f172a] dark:text-slate-100"
                          />
                          <input
                            type="text"
                            aria-label="변경 이름 수정"
                            value={editToName}
                            onChange={(e) => setEditToName(e.target.value)}
                            className="px-2 py-1 rounded-lg border border-[#059669]/40 bg-white dark:bg-slate-900 text-xs text-[#0f172a] dark:text-slate-100"
                          />
                        </div>
                        <div className="flex justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => setEditingMapId(null)}
                            className="px-2 py-0.5 rounded bg-white dark:bg-slate-800 text-[10px] font-bold text-[#64748b]"
                          >
                            취소
                          </button>
                          <button
                            type="button"
                            disabled={!editFromName.trim() || !editToName.trim()}
                            onClick={() => {
                              onUpdateMerchantMapping(
                                m.id,
                                editFromName.trim(),
                                editToName.trim()
                              );
                              setEditingMapId(null);
                            }}
                            className="px-2 py-0.5 rounded bg-[#059669] disabled:opacity-45 text-white text-[10px] font-bold inline-flex items-center gap-0.5"
                          >
                            <Check className="w-2.5 h-2.5" />
                            <span>저장</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0 text-xs flex items-center gap-1.5 flex-wrap">
                          <span className="text-[#475569] dark:text-slate-300 truncate max-w-[110px]">
                            {m.fromName}
                          </span>
                          <span className="text-[#059669] dark:text-emerald-400 font-bold">→</span>
                          <span className="font-bold text-[#0f172a] dark:text-slate-100 truncate max-w-[130px]">
                            {m.toName}
                          </span>
                        </div>
                        <div className="flex items-center gap-1 flex-shrink-0">
                          <button
                            type="button"
                            aria-label={`${m.fromName} 매핑 수정`}
                            onClick={() => {
                              setEditingMapId(m.id);
                              setEditFromName(m.fromName);
                              setEditToName(m.toName);
                            }}
                            className="p-1 rounded-lg text-[#64748b] hover:text-[#059669] hover:bg-white dark:hover:bg-slate-800"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={`${m.fromName} 매핑 삭제`}
                            onClick={() => onDeleteMerchantMapping(m.id)}
                            className="p-1 rounded-lg text-[#64748b] hover:text-[#e11d48] hover:bg-rose-50 dark:hover:bg-rose-950/50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 고정결제(매월 반복) 자동 등록 규칙 목록 */}
          <div className="bg-white dark:bg-slate-800/80 rounded-2xl p-4 border border-[#eaedff] dark:border-slate-700/70 space-y-3">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center flex-shrink-0">
                <Repeat className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h4 className="text-sm font-bold text-[#0f172a] dark:text-slate-100">
                  고정결제 자동 등록 규칙 ({autoRegisterRules.length}개)
                </h4>
                <p className="text-[11px] text-[#64748b] dark:text-slate-400">
                  이름·금액이 일치하는 결제 감지 시 등록 절차 없이 자동 기록 + 상단 알림
                </p>
              </div>
            </div>

            {autoRegisterRules.length === 0 ? (
              <p className="text-[11px] text-[#64748b] dark:text-slate-400 bg-[#f2f3ff]/60 dark:bg-slate-900/50 rounded-xl p-2.5 leading-relaxed">
                결제 감지 화면이나 거래 상세에서 <strong className="text-indigo-600 dark:text-indigo-400">다음부터 자동 등록</strong>을 켜두면 ChatGPT·유튜브 프리미엄 같은 정기 결제가 다음부터 자동으로 등록됩니다.
              </p>
            ) : (
              <div className="space-y-1.5 max-h-52 overflow-y-auto">
                {autoRegisterRules.map((rule) => (
                  <div
                    key={rule.id}
                    className="rounded-xl bg-[#f2f3ff]/75 dark:bg-slate-900/70 border border-[#eaedff] dark:border-slate-700 px-3 py-2 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-bold text-[#0f172a] dark:text-slate-100 truncate">
                          {rule.merchantName}
                        </span>
                        <span className="text-xs font-bold text-indigo-600 dark:text-indigo-400 tabular-nums">
                          {formatKrw(rule.amount)}원
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-800 text-[10px] font-medium text-[#475569] dark:text-slate-300">
                          {rule.category}
                        </span>
                      </div>
                      {rule.lastAutoRegisteredAt && (
                        <span className="text-[10px] text-[#059669] dark:text-emerald-400 block mt-0.5">
                          최근 자동 등록:{' '}
                          {new Date(rule.lastAutoRegisteredAt).toLocaleDateString('ko-KR')}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 flex-shrink-0">
                      {onSimulateAutoRegisterTest && rule.enabled && (
                        <button
                          type="button"
                          onClick={() => onSimulateAutoRegisterTest(rule)}
                          title="이 규칙으로 결제 감지 자동 등록 + 안드로이드 상단 알림 테스트"
                          className="px-2 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/70 border border-indigo-200 dark:border-indigo-700 text-[10px] font-bold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 inline-flex items-center gap-0.5"
                        >
                          <Play className="w-2.5 h-2.5" />
                          <span>테스트</span>
                        </button>
                      )}
                      <button
                        type="button"
                        role="switch"
                        aria-checked={rule.enabled}
                        aria-label={`${rule.merchantName} 자동 등록 전환`}
                        onClick={() => onToggleAutoRegisterRule(rule.id)}
                        className={`relative inline-flex h-6 w-10 flex-shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                          rule.enabled ? 'bg-indigo-600' : 'bg-slate-300 dark:bg-slate-600'
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                            rule.enabled ? 'translate-x-5' : 'translate-x-1'
                          }`}
                        />
                      </button>
                      <button
                        type="button"
                        aria-label={`${rule.merchantName} 자동 등록 규칙 삭제`}
                        onClick={() => onDeleteAutoRegisterRule(rule.id)}
                        className="p-1 rounded-lg text-[#64748b] hover:text-[#e11d48] hover:bg-rose-50 dark:hover:bg-rose-950/50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
          </section>

          {/* ==================== 섹션 5: 데이터 불러오기 및 초기화 ==================== */}
          <section aria-labelledby="settings-heading-data" className="space-y-2.5">
            <h3
              id="settings-heading-data"
              className="px-1 text-xs font-extrabold tracking-tight text-[#475569] dark:text-slate-300"
            >
              데이터 불러오기 및 초기화
            </h3>

            {/* Unified Excel / CSV / PDF Import + Rollback Section */}
            <div className="bg-white dark:bg-slate-800/80 rounded-2xl p-4 border border-[#eaedff] dark:border-slate-700/70 space-y-3.5">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-[#059669] dark:text-emerald-400 flex items-center justify-center flex-shrink-0">
                  <FileSpreadsheet className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-[#0f172a] dark:text-slate-100">
                    거래내역 불러오기 (엑셀 · CSV · PDF)
                  </h4>
                  <p className="text-[11px] text-[#64748b] dark:text-slate-400">
                    카카오뱅크 엑셀(.xlsx, .xls, .csv) 또는 내보낸 PDF(.pdf)
                  </p>
                </div>
              </div>

              <div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv,.pdf"
                  onChange={(e) => {
                    const file = e.target.files?.[0] ?? null;
                    setSelectedFile(file);
                    setErrorMessage(null);
                    setImportResult(null);
                  }}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full min-h-[56px] px-3.5 py-3 rounded-xl border border-dashed border-[#059669]/45 dark:border-emerald-500/40 bg-[#f2f3ff]/70 dark:bg-slate-900/60 hover:bg-[#eaedff] dark:hover:bg-slate-900 transition-colors flex items-center justify-between gap-3 text-left"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Upload className="w-4 h-4 text-[#059669] dark:text-emerald-400 flex-shrink-0" />
                    <div className="min-w-0">
                      <span className="text-xs font-bold text-[#0f172a] dark:text-slate-100 block truncate">
                        {selectedFile ? selectedFile.name : '엑셀 또는 PDF 파일 선택하기'}
                      </span>
                      <span className="text-[11px] text-[#64748b] dark:text-slate-400 block">
                        {selectedFile
                          ? `${Math.max(1, Math.round(selectedFile.size / 1024))} KB 선택됨`
                          : '터치하여 기기에서 엑셀/CSV/PDF 첨부'}
                      </span>
                    </div>
                  </div>
                  <span className="text-[11px] font-bold text-[#059669] dark:text-emerald-400 flex-shrink-0 whitespace-nowrap">
                    {selectedFile ? '변경' : '찾아보기'}
                  </span>
                </button>
              </div>

              {/* Password Input */}
              <div className="space-y-1.5">
                <label
                  htmlFor="excelPasswordInput"
                  className="text-xs font-bold text-[#0f172a] dark:text-slate-200 flex items-center gap-1.5"
                >
                  <Lock className="w-3.5 h-3.5 text-[#64748b] dark:text-slate-400" />
                  <span>파일 비밀번호</span>
                </label>
                <div className="relative">
                  <input
                    id="excelPasswordInput"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (errorMessage) setErrorMessage(null);
                    }}
                    placeholder="PDF·비암호화 엑셀은 비워두세요"
                    autoComplete="off"
                    className="w-full pl-3.5 pr-11 py-2.5 rounded-xl border border-[#dae2fd] dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-[#0f172a] dark:text-slate-100 placeholder:text-[#94a3b8] dark:placeholder:text-slate-500 focus:outline-none focus:border-[#059669] dark:focus:border-emerald-500 tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? '비밀번호 숨기기' : '비밀번호 보기'}
                    className="absolute right-1 top-1/2 -translate-y-1/2 w-9 h-9 rounded-lg flex items-center justify-center text-[#64748b] dark:text-slate-400 hover:text-[#0f172a] dark:hover:text-slate-200"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {errorMessage && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/60 text-xs text-[#e11d48] dark:text-rose-300 font-medium">
                  {errorMessage}
                </div>
              )}

              {importResult && (
                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/60 text-xs text-[#047857] dark:text-emerald-300 flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 flex-shrink-0 mt-0.5" />
                  <div>
                    <span className="font-bold block">
                      {importResult.fileType === 'pdf' ? 'PDF ' : ''}신규 {importResult.imported.length}건 불러오기 완료
                    </span>
                    <span className="text-[11px] opacity-90">
                      인식 {importResult.totalParsed}건 · 기존 내역과 중복 {importResult.skippedDuplicates}건 자동 제외
                    </span>
                  </div>
                </div>
              )}

              <button
                type="button"
                disabled={!selectedFile || isLoading}
                onClick={handleImport}
                className="w-full min-h-[44px] py-2.5 rounded-xl bg-[#059669] hover:bg-[#047857] disabled:opacity-45 text-white font-bold text-xs shadow-sm active:scale-[0.99] transition-all flex items-center justify-center gap-1.5"
              >
                {isLoading ? (
                  <span>분석 및 불러오는 중...</span>
                ) : (
                  <>
                    <Upload className="w-4 h-4" />
                    <span>파일 불러오기</span>
                  </>
                )}
              </button>

              {/* 가장 최근 불러오기만 롤백 (이후 등록된 결제는 유지) */}
              {lastImportBatch && lastImportBatch.importedIds.length > 0 && (
                <div className="p-3 rounded-xl bg-amber-50/80 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 flex items-center justify-between gap-2.5">
                  <div className="min-w-0">
                    <span className="text-xs font-bold text-amber-900 dark:text-amber-300 block truncate">
                      최근 불러오기: {lastImportBatch.fileName} ({lastImportBatch.importedIds.length}건)
                    </span>
                    <span className="text-[10px] text-amber-800/80 dark:text-amber-300/80 block">
                      불러오기 이후 새로 등록된 결제는 그대로 유지됩니다
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={onRollbackLastImport}
                    className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 text-[11px] font-bold text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50 inline-flex items-center gap-1 flex-shrink-0 whitespace-nowrap"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>최근 불러오기만 롤백</span>
                  </button>
                </div>
              )}

              <p className="text-[11px] leading-relaxed text-[#64748b] dark:text-slate-400">
                카카오뱅크·삼성페이 알림으로 이미 기록된 거래와 내보낸 PDF 내역은 일시·금액·내용을 1:1 대조해 중복 합산하지 않으며, 같은 날 같은 가맹점 재결제는 별도 내역으로 유지됩니다.
              </p>
            </div>

            {/* Populate Dummy Data for Testing */}
            {onPopulateDummyData && (
              <div className="bg-white dark:bg-slate-800/80 rounded-2xl p-4 border border-[#eaedff] dark:border-slate-700/70 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-[#059669] dark:text-emerald-400 flex items-center justify-center flex-shrink-0">
                    <Database className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <span className="text-sm font-bold text-[#0f172a] dark:text-slate-100 block">
                      테스트 더미 데이터 채우기
                    </span>
                    <span className="text-[11px] text-[#64748b] dark:text-slate-400 block">
                      샘플 거래내역과 결제 감지 대기열(ChatGPT·유튜브 등)을 추가합니다
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    onPopulateDummyData();
                    setImportResult(null);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-[#059669] dark:text-emerald-300 text-xs font-bold hover:bg-emerald-100 dark:hover:bg-emerald-900/60 flex-shrink-0 whitespace-nowrap"
                >
                  더미 데이터 넣기
                </button>
              </div>
            )}

            {/* Reset Payment Transactions */}
            <div className="bg-white dark:bg-slate-800/80 rounded-2xl p-4 border border-rose-200/80 dark:border-rose-900/60 space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-rose-50 dark:bg-rose-950/60 text-[#e11d48] dark:text-rose-400 flex items-center justify-center flex-shrink-0">
                    <Trash2 className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <span className="text-sm font-bold text-[#0f172a] dark:text-slate-100 block">
                      결제 내역 초기화
                    </span>
                    <span className="text-[11px] text-[#64748b] dark:text-slate-400 block">
                      저장된 결제 항목({existingTransactions.length}건)을 모두 비웁니다
                    </span>
                  </div>
                </div>

                {!confirmReset && (
                  <button
                    type="button"
                    disabled={existingTransactions.length === 0}
                    onClick={() => setConfirmReset(true)}
                    className="px-3 py-1.5 rounded-xl bg-rose-50 dark:bg-rose-950/60 disabled:opacity-40 text-[#e11d48] dark:text-rose-300 text-xs font-bold hover:bg-rose-100 dark:hover:bg-rose-900/50 flex-shrink-0"
                  >
                    초기화
                  </button>
                )}
              </div>

              {confirmReset && (
                <div className="p-3 rounded-xl bg-rose-50/90 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/60 space-y-2">
                  <p className="text-[11px] font-medium text-[#e11d48] dark:text-rose-300 leading-relaxed">
                    모든 결제(수입·지출) 내역 {existingTransactions.length}건을 삭제하여 초기화할까요? 목표 예산, 커스텀 태그, 기억된 이름 규칙 등 설정은 유지됩니다.
                  </p>
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmReset(false)}
                      className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 text-xs font-bold text-[#475569] dark:text-slate-300"
                    >
                      취소
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onResetTransactions();
                        setConfirmReset(false);
                        setImportResult(null);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#e11d48] hover:bg-rose-700 text-white text-xs font-bold"
                    >
                      초기화 확인
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
