/**
 * ============================================================================
 * [모듈 개요] KakaoDetectModal — 실시간 결제 알림 대기열(Pending Queue) 승인 모달
 * ============================================================================
 * 1. 이 모듈이 존재하는 이유:
 *    카카오뱅크와 삼성페이 푸시 알림으로 포착된 미등록 결제 내역은 가맹점명·카테고리가
 *    아직 사용자 검증을 거치지 않은 임시 상태(Pending)입니다.
 *    사용자가 금액·가맹점·입출금·카테고리·분할(Split) 여부를 최종 확인한 뒤 1건 또는
 *    일괄로 확정 등록할 수 있는 관문 UI를 제공합니다.
 *
 * 2. 교차 앱 중복 묶음 및 수동 분리 원리:
 *    - 동일 결제를 카카오뱅크와 삼성페이가 동시에 알리면(같은 금액·유형, 근접 시각)
 *      임의로 하나를 지우지 않고 1개의 묶음 항목(`groupedSources`)으로 합쳐 중복 등록을 막습니다.
 *    - 만약 사용자가 실제로 두 건을 각각 등록해야 하는 상황이라면 카드 내
 *      `2건으로 분리` 버튼을 눌러 언제든 두 개의 독립 항목으로 되돌릴 수 있습니다.
 * ============================================================================
 */
import { BookmarkCheck, Check, Pencil, Repeat, Split, Trash2, Unlink2 } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import {
  CustomCategoryTag,
  EXPENSE_CATEGORIES,
  TransactionCategory,
  TransactionType,
} from '../types/ledger';
import { formatKrw, PushAppSource } from '../utils/kakaoBankParser';
import { AmountKeypadSheet } from './AmountKeypadSheet';
import { CategoryTagChips } from './CategoryTagChips';

/**
 * 카카오뱅크+삼성페이 묶음 항목 내부에 보존되는 개별 원본 알림 스냅샷입니다.
 * 사용자가 "2건으로 분리"를 눌렀을 때 원래의 두 알림 상태로 손실 없이 복원하기 위해 유지합니다.
 */
export interface PendingDetectedSourceItem {
  id: string;
  source: PushAppSource;
  merchant: string;
  amount: number;
  type?: TransactionType;
  category: TransactionCategory;
  time: string;
  timestampMillis?: number;
  dedupKey: string;
  rawLabel?: string;
}

/**
 * 실시간 알림 감지 단계에서 원장 등록을 기다리는 임시 결제 항목 모델입니다.
 */
export interface PendingDetectedItem {
  id: string;
  merchant: string;
  originalMerchant?: string;
  rememberMapping?: boolean;
  autoRegister?: boolean;
  amount: number;
  type?: TransactionType;
  category: TransactionCategory;
  time: string;
  timestampMillis?: number;
  source?: PushAppSource;
  dedupKey: string;
  mergedDedupKeys?: string[];
  groupedSources?: PendingDetectedSourceItem[];
  needsConfirmation?: boolean;
}

interface KakaoDetectModalProps {
  initialMode: 'single' | 'multi';
  pendingItems: PendingDetectedItem[];
  expenseCategories?: TransactionCategory[];
  customTags?: CustomCategoryTag[];
  onExcludePending: (id: string) => void;
  onUnbundlePending?: (id: string) => void;
  onRegisterSingle: (item: PendingDetectedItem) => void;
  onRegisterMulti: () => void;
  onUpdatePendingCategory: (id: string, cat: TransactionCategory) => void;
  onUpdatePendingAmount: (id: string, amt: number) => void;
  onUpdatePendingMerchant?: (id: string, merchant: string) => void;
  onUpdatePendingRememberMapping?: (id: string, remember: boolean) => void;
  onUpdatePendingAutoRegister?: (id: string, enabled: boolean) => void;
  onUpdatePendingType?: (id: string, type: TransactionType) => void;
  onOpenAddTagModal?: (targetItemId: string) => void;
  onDeleteCustomTag?: (tagName: string) => void;
  getTagUsageCount?: (tagName: string) => number;
  onAttemptDeleteDefaultTag?: (tagName: string) => void;
  onOpenSplitModal?: (item: PendingDetectedItem) => void;
  onClose: () => void;
}

/** 알림 앱 출처 라벨을 한국어로 반환합니다. */
function getSourceLabel(source?: PushAppSource): string {
  return source === 'SAMSUNG_PAY' ? '삼성페이' : '카카오뱅크';
}

/** 항목별 출처 배지 UI (카카오뱅크 / 삼성페이 / 교차 앱 묶음)를 렌더링합니다. */
const SourceBadge: React.FC<{ item: PendingDetectedItem }> = ({ item }) => {
  const isBundled = Boolean(item.groupedSources && item.groupedSources.length > 1);
  if (isBundled) {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-indigo-100 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 text-[11px] font-bold flex-shrink-0">
        카카오뱅크 + 삼성페이 묶음
      </span>
    );
  }
  if (item.source === 'SAMSUNG_PAY') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-blue-100 dark:bg-blue-950/70 text-blue-700 dark:text-blue-300 text-[11px] font-bold flex-shrink-0">
        삼성페이
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-[#FEE500]/70 dark:bg-amber-900/60 text-[#191919] dark:text-amber-200 text-[11px] font-bold flex-shrink-0">
      카카오뱅크
    </span>
  );
};

export const KakaoDetectModal: React.FC<KakaoDetectModalProps> = ({
  initialMode,
  pendingItems,
  expenseCategories = EXPENSE_CATEGORIES,
  customTags = [],
  onExcludePending,
  onUnbundlePending,
  onRegisterSingle,
  onRegisterMulti,
  onUpdatePendingCategory,
  onUpdatePendingAmount,
  onUpdatePendingMerchant,
  onUpdatePendingRememberMapping,
  onUpdatePendingAutoRegister,
  onUpdatePendingType,
  onOpenAddTagModal,
  onDeleteCustomTag,
  getTagUsageCount,
  onAttemptDeleteDefaultTag,
  onOpenSplitModal,
  onClose,
}) => {
  const [mode, setMode] = useState<'single' | 'multi'>(
    pendingItems.length <= 1 ? 'single' : initialMode
  );
  const [editingMerchantId, setEditingMerchantId] = useState<string | null>(null);
  const [keypadTargetId, setKeypadTargetId] = useState<string | null>(null);
  const prevLenRef = useRef(pendingItems.length);

  /**
   * 대기 건수가 1건 이하 -> 2건 이상으로 늘어나면 자동으로 'multi' 모드로 전환합니다.
   * (예: 묶여있던 결제를 "2건으로 분리"하여 1건 -> 2건이 된 경우 즉시 2건 모두 확인 가능)
   */
  useEffect(() => {
    if (prevLenRef.current <= 1 && pendingItems.length > 1) {
      setMode('multi');
    }
    prevLenRef.current = pendingItems.length;
  }, [pendingItems.length]);

  const effectiveMode: 'single' | 'multi' =
    pendingItems.length <= 1 ? 'single' : mode;

  const firstItem = pendingItems[0];
  const multiCount = pendingItems.length;
  const pendingSum = pendingItems.reduce((a, b) => a + b.amount, 0);
  const hasSamsungPay = pendingItems.some(
    (p) =>
      p.source === 'SAMSUNG_PAY' ||
      Boolean(p.groupedSources?.some((g) => g.source === 'SAMSUNG_PAY'))
  );

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-3"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[460px] max-h-[90vh] flex flex-col bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-[#eaedff] dark:border-slate-800 overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 py-3 flex items-center justify-between border-b border-[#eaedff] dark:border-slate-800 gap-2 flex-shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <div className="relative flex items-center flex-shrink-0">
              <div className="w-8 h-8 rounded-full bg-[#FEE500] flex items-center justify-center font-bold text-xs text-[#191919] shadow-2xs">
                B
              </div>
              {hasSamsungPay && (
                <div className="w-5 h-5 -ml-2 mt-3 rounded-full bg-gradient-to-br from-blue-600 to-indigo-600 text-white text-[9px] font-bold flex items-center justify-center ring-2 ring-white dark:ring-slate-900">
                  S
                </div>
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-sm font-bold text-[#0f172a] dark:text-slate-100 whitespace-nowrap">
                  새 결제 감지 등록
                </span>
                <span className="px-2 py-0.5 rounded-full bg-[#a7f3d0]/40 dark:bg-emerald-950/70 text-[#059669] dark:text-emerald-300 text-[11px] font-bold whitespace-nowrap flex-shrink-0">
                  {effectiveMode === 'single' ? '1건' : `${multiCount}건`} 대기중
                </span>
              </div>
              <span className="text-[11px] text-[#64748b] dark:text-slate-400 block truncate whitespace-nowrap">
                카카오뱅크 · 삼성페이 실시간 결제 감지
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-shrink-0">
            <div className="flex items-center bg-[#f2f3ff] dark:bg-slate-800 rounded-lg p-0.5 border border-[#eaedff] dark:border-slate-700 flex-shrink-0">
              <button
                type="button"
                onClick={() => setMode('single')}
                className={`px-2.5 py-1 rounded text-xs font-bold whitespace-nowrap transition-colors ${
                  effectiveMode === 'single'
                    ? 'bg-[#059669] text-white shadow-xs'
                    : 'text-[#475569] dark:text-slate-300 hover:text-[#0f172a] dark:hover:text-white'
                }`}
              >
                1건
              </button>
              <button
                type="button"
                onClick={() => setMode('multi')}
                className={`px-2.5 py-1 rounded text-xs font-bold whitespace-nowrap transition-colors ${
                  effectiveMode === 'multi'
                    ? 'bg-[#059669] text-white shadow-xs'
                    : 'text-[#475569] dark:text-slate-300 hover:text-[#0f172a] dark:hover:text-white'
                }`}
              >
                {multiCount}건
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-7 h-7 rounded-full flex items-center justify-center text-[#64748b] dark:text-slate-400 hover:bg-[#eaedff] dark:hover:bg-slate-800 flex-shrink-0"
            >
              <span className="material-symbols-outlined text-[18px]">close</span>
            </button>
          </div>
        </div>

        {/* Body */}
        {pendingItems.length === 0 ? (
          <div className="p-6 text-center text-xs text-[#64748b] dark:text-slate-400">
            대기 중인 결제 감지 내역이 없습니다.
          </div>
        ) : effectiveMode === 'single' && firstItem ? (
          <div className="p-4 space-y-3.5 overflow-y-auto">
            <div className="bg-[#f2f3ff] dark:bg-slate-800/70 rounded-2xl p-4 text-center border border-[#eaedff] dark:border-slate-700">
              <div className="flex items-center justify-center gap-1.5 mb-1.5 flex-wrap">
                <SourceBadge item={firstItem} />
                {firstItem.needsConfirmation && (
                  <span className="px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 text-[10px] font-bold">
                    확인 필요
                  </span>
                )}
              </div>

              {editingMerchantId === firstItem.id && onUpdatePendingMerchant ? (
                <div className="flex items-center justify-center gap-1.5">
                  <input
                    type="text"
                    autoFocus
                    maxLength={50}
                    value={firstItem.merchant}
                    onChange={(e) => onUpdatePendingMerchant(firstItem.id, e.target.value)}
                    onBlur={() => setEditingMerchantId(null)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') setEditingMerchantId(null);
                    }}
                    className="w-56 text-center text-base font-bold text-[#0f172a] dark:text-slate-100 bg-white dark:bg-slate-900 border border-[#059669]/40 rounded-xl px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-[#059669]/50"
                  />
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => setEditingMerchantId(null)}
                    aria-label="이름 변경 완료"
                    className="w-9 h-9 rounded-xl bg-[#059669] text-white flex items-center justify-center flex-shrink-0"
                  >
                    <Check className="w-4 h-4" />
                  </button>
                </div>
              ) : onUpdatePendingMerchant ? (
                <button
                  type="button"
                  onClick={() => setEditingMerchantId(firstItem.id)}
                  title="터치하여 거래처 이름 변경"
                  aria-label="거래처 이름 변경"
                  className="inline-flex items-center justify-center gap-1.5 text-base font-bold text-[#0f172a] dark:text-slate-100 px-3 py-1.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-[#dae2fd] dark:border-slate-700 hover:border-[#059669] transition-colors"
                >
                  <span>{firstItem.merchant || '거래처 입력'}</span>
                  <Pencil className="w-3.5 h-3.5 text-[#059669] dark:text-emerald-400 flex-shrink-0" />
                </button>
              ) : (
                <span className="inline-block text-base font-bold text-[#0f172a] dark:text-slate-100 px-2 py-0.5">
                  {firstItem.merchant || '거래처 입력'}
                </span>
              )}

              {onUpdatePendingRememberMapping &&
                (editingMerchantId === firstItem.id ||
                  (firstItem.merchant.trim() !== '' &&
                    firstItem.merchant.trim() !==
                      (firstItem.originalMerchant ?? firstItem.merchant).trim())) && (
                  <div className="mt-1 flex items-center justify-center">
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() =>
                        onUpdatePendingRememberMapping(
                          firstItem.id,
                          !firstItem.rememberMapping
                        )
                      }
                      aria-pressed={Boolean(firstItem.rememberMapping)}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border transition-colors ${
                        firstItem.rememberMapping
                          ? 'bg-[#059669] border-[#059669] text-white shadow-2xs'
                          : 'bg-white dark:bg-slate-900 border-[#dae2fd] dark:border-slate-700 text-[#64748b] dark:text-slate-300 hover:border-[#059669]'
                      }`}
                    >
                      <BookmarkCheck className="w-2.5 h-2.5" />
                      <span>다음에도 기억</span>
                    </button>
                  </div>
                )}

              <div className="mt-2 mb-1 flex items-center justify-center">
                <button
                  type="button"
                  onClick={() => setKeypadTargetId(firstItem.id)}
                  title="터치하여 금액 수정"
                  className="inline-flex items-center justify-center px-4 py-1.5 rounded-2xl bg-white dark:bg-slate-900 border border-[#e11d48]/30 dark:border-rose-500/40 hover:border-[#e11d48] shadow-2xs transition-colors"
                >
                  <span className="font-bold text-2xl text-[#e11d48] dark:text-rose-400 tabular-nums">
                    {formatKrw(firstItem.amount)}
                  </span>
                  <span className="ml-1 text-sm font-bold text-[#0f172a] dark:text-slate-100">원</span>
                </button>
              </div>
              <p className="text-[11px] text-[#64748b] dark:text-slate-400">
                금액을 터치하면 키패드로 수정할 수 있습니다.
              </p>
              <div className="text-xs text-[#64748b] dark:text-slate-400 mt-1.5 tabular-nums">
                {firstItem.time} · 자동 감지
              </div>

              {/* 묶인 동일 결제 상세 안내 및 수동 분리 버튼 */}
              {firstItem.groupedSources && firstItem.groupedSources.length > 1 && (
                <div className="mt-3 p-2.5 rounded-xl bg-white/90 dark:bg-slate-900/70 border border-indigo-200 dark:border-indigo-800/60 text-left space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300">
                      동일 결제 2건 자동 묶음
                    </span>
                    {onUnbundlePending && (
                      <button
                        type="button"
                        onClick={() => onUnbundlePending(firstItem.id)}
                        className="px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/70 border border-indigo-200 dark:border-indigo-700 text-[10px] font-bold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/70 inline-flex items-center gap-1"
                      >
                        <Unlink2 className="w-3 h-3" />
                        <span>{firstItem.groupedSources.length}건으로 분리</span>
                      </button>
                    )}
                  </div>
                  <div className="space-y-1">
                    {firstItem.groupedSources.map((src) => (
                      <div
                        key={src.id}
                        className="text-[10px] text-[#475569] dark:text-slate-300 flex items-center justify-between gap-2"
                      >
                        <span className="truncate">
                          [{getSourceLabel(src.source)}] {src.rawLabel || src.merchant}
                        </span>
                        <span className="font-bold tabular-nums flex-shrink-0">
                          {formatKrw(src.amount)}원 · {src.time}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="mt-2.5 flex items-center justify-center gap-1.5 flex-wrap">
                {onUpdatePendingAutoRegister && firstItem.amount > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      onUpdatePendingAutoRegister(firstItem.id, !firstItem.autoRegister)
                    }
                    aria-pressed={Boolean(firstItem.autoRegister)}
                    title="같은 이름·금액 결제 감지 시 다음부터 자동 등록 및 상단 알림"
                    className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-[11px] font-bold border transition-colors shadow-2xs ${
                      firstItem.autoRegister
                        ? 'bg-indigo-600 border-indigo-600 text-white'
                        : 'bg-white dark:bg-slate-900 border-[#dae2fd] dark:border-slate-700 text-[#475569] dark:text-slate-300 hover:border-indigo-400'
                    }`}
                  >
                    <Repeat className="w-3 h-3" />
                    <span>다음부터 자동 등록</span>
                  </button>
                )}

                {onOpenSplitModal && firstItem.amount > 0 && (
                  <button
                    type="button"
                    onClick={() => onOpenSplitModal(firstItem)}
                    className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-white dark:bg-slate-900 border border-[#dae2fd] dark:border-slate-700 text-[#059669] dark:text-emerald-400 text-[11px] font-bold hover:bg-[#eaedff] dark:hover:bg-slate-800 transition-colors shadow-2xs"
                  >
                    <Split className="w-3 h-3" strokeWidth={2.2} />
                    <span>결제 내역 세분화 (금액 나누기)</span>
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="text-xs font-bold text-[#0f172a] dark:text-slate-100 block">
                분류 카테고리 태그 선택
              </span>
              <CategoryTagChips
                categories={expenseCategories}
                selectedCategory={firstItem.category}
                customTags={customTags}
                onSelect={(cat) => onUpdatePendingCategory(firstItem.id, cat)}
                onOpenAddTagModal={
                  onOpenAddTagModal ? () => onOpenAddTagModal(firstItem.id) : undefined
                }
                onDeleteCustomTag={onDeleteCustomTag}
                getTagUsageCount={getTagUsageCount}
                onAttemptDeleteDefaultTag={onAttemptDeleteDefaultTag}
              />
            </div>
          </div>
        ) : (
          <div className="flex-1 flex flex-col min-h-0">
            <div className="px-4 py-2.5 bg-[#f2f3ff] dark:bg-slate-800/80 flex items-center justify-between border-b border-[#eaedff] dark:border-slate-700 flex-shrink-0">
              <span className="text-xs font-bold text-[#0f172a] dark:text-slate-100">
                전체 {multiCount}건 감지됨
              </span>
              <span className="text-sm font-bold text-[#e11d48] dark:text-rose-400 tabular-nums">
                합계: {formatKrw(pendingSum)}원
              </span>
            </div>

            <div className="p-3.5 space-y-3 overflow-y-auto max-h-[56vh]">
              {pendingItems.map((item) => (
                <div
                  key={item.id}
                  className="bg-[#f2f3ff]/75 dark:bg-slate-800/75 border border-[#eaedff] dark:border-slate-700 rounded-2xl p-3.5 flex flex-col gap-2.5"
                >
                  {/* 1행: 출처 배지 · 입금/출금 · 세분화/제외 버튼 */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                      <SourceBadge item={item} />
                      {onUpdatePendingType && (
                        <button
                          type="button"
                          onClick={() =>
                            onUpdatePendingType(
                              item.id,
                              (item.type ?? 'EXPENSE') === 'INCOME' ? 'EXPENSE' : 'INCOME'
                            )
                          }
                          className={`min-h-[30px] px-2.5 py-1 rounded-lg text-xs font-bold flex-shrink-0 transition-colors ${
                            (item.type ?? 'EXPENSE') === 'INCOME'
                              ? 'bg-emerald-100 dark:bg-emerald-950/70 text-[#059669] dark:text-emerald-300'
                              : 'bg-rose-100 dark:bg-rose-950/70 text-[#e11d48] dark:text-rose-300'
                          }`}
                        >
                          {(item.type ?? 'EXPENSE') === 'INCOME' ? '입금' : '출금'}
                        </button>
                      )}
                      {item.needsConfirmation && (
                        <span className="px-2 py-1 rounded-lg bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 text-[11px] font-bold flex-shrink-0">
                          확인 필요
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1 flex-shrink-0">
                      {onOpenSplitModal && item.amount > 0 && (
                        <button
                          type="button"
                          onClick={() => onOpenSplitModal(item)}
                          title="내역 세분화"
                          aria-label="내역 세분화"
                          className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-500 dark:text-slate-300 bg-white/80 dark:bg-slate-900/70 border border-[#eaedff] dark:border-slate-700 hover:text-[#059669] dark:hover:text-emerald-400 hover:border-[#059669]/40 transition-colors"
                        >
                          <Split className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onExcludePending(item.id)}
                        title="이 항목만 제외"
                        aria-label="이 항목만 제외"
                        className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-500 dark:text-slate-300 bg-white/80 dark:bg-slate-900/70 border border-[#eaedff] dark:border-slate-700 hover:text-rose-600 dark:hover:text-rose-400 hover:border-rose-300 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* 2행: 거래처 이름 변경(연필 아이콘) & 금액 수정 버튼 */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      {editingMerchantId === item.id && onUpdatePendingMerchant ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            autoFocus
                            maxLength={50}
                            value={item.merchant}
                            onChange={(e) => onUpdatePendingMerchant(item.id, e.target.value)}
                            onBlur={() => setEditingMerchantId(null)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') setEditingMerchantId(null);
                            }}
                            className="w-full min-h-[38px] font-bold text-sm text-[#0f172a] dark:text-slate-100 bg-white dark:bg-slate-900 border border-[#059669] rounded-xl px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-[#059669]/40"
                          />
                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => setEditingMerchantId(null)}
                            aria-label="이름 변경 완료"
                            className="w-9 h-9 rounded-xl bg-[#059669] text-white flex items-center justify-center flex-shrink-0"
                          >
                            <Check className="w-4 h-4" />
                          </button>
                        </div>
                      ) : onUpdatePendingMerchant ? (
                        <button
                          type="button"
                          onClick={() => setEditingMerchantId(item.id)}
                          title="터치하여 거래처 이름 변경"
                          aria-label="거래처 이름 변경"
                          className="w-full min-h-[38px] inline-flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-[#dae2fd] dark:border-slate-700 hover:border-[#059669] text-left transition-colors"
                        >
                          <span className="font-bold text-sm text-[#0f172a] dark:text-slate-100 truncate">
                            {item.merchant || '거래처 입력'}
                          </span>
                          <Pencil className="w-3.5 h-3.5 text-[#059669] dark:text-emerald-400 flex-shrink-0" />
                        </button>
                      ) : (
                        <span className="font-bold text-sm text-[#0f172a] dark:text-slate-100 truncate block">
                          {item.merchant || '거래처 입력'}
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => setKeypadTargetId(item.id)}
                      title="터치하여 금액 수정"
                      className={`min-h-[38px] px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border font-bold text-sm tabular-nums flex-shrink-0 inline-flex items-center gap-1 transition-colors ${
                        (item.type ?? 'EXPENSE') === 'INCOME'
                          ? 'text-[#059669] dark:text-emerald-400 border-[#059669]/30 dark:border-emerald-500/40 hover:border-[#059669]'
                          : 'text-[#e11d48] dark:text-rose-400 border-[#e11d48]/30 dark:border-rose-500/40 hover:border-[#e11d48]'
                      }`}
                    >
                      <span>
                        {(item.type ?? 'EXPENSE') === 'INCOME' ? '+' : '-'}
                        {formatKrw(item.amount)}원
                      </span>
                    </button>
                  </div>

                  {/* 3행: 시각 정보 · 고정결제 자동 등록 · 다음에도 기억 토글 */}
                  <div className="text-xs text-[#64748b] dark:text-slate-400 tabular-nums flex items-center justify-between gap-2 flex-wrap">
                    <span>{item.time} · 자동 감지</span>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {onUpdatePendingAutoRegister && item.amount > 0 && (
                        <button
                          type="button"
                          onClick={() => onUpdatePendingAutoRegister(item.id, !item.autoRegister)}
                          aria-pressed={Boolean(item.autoRegister)}
                          title="같은 이름·금액 결제 감지 시 다음부터 자동 등록 및 상단 알림"
                          className={`min-h-[32px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold border transition-colors ${
                            item.autoRegister
                              ? 'bg-indigo-600 border-indigo-600 text-white'
                              : 'bg-white dark:bg-slate-900 border-[#dae2fd] dark:border-slate-700 text-[#475569] dark:text-slate-300 hover:border-indigo-400'
                          }`}
                        >
                          <Repeat className="w-3.5 h-3.5" />
                          <span>자동 등록</span>
                        </button>
                      )}
                      {onUpdatePendingRememberMapping &&
                        (editingMerchantId === item.id ||
                          (item.merchant.trim() !== '' &&
                            item.merchant.trim() !==
                              (item.originalMerchant ?? item.merchant).trim())) && (
                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() =>
                              onUpdatePendingRememberMapping(
                                item.id,
                                !item.rememberMapping
                              )
                            }
                            aria-pressed={Boolean(item.rememberMapping)}
                            className={`min-h-[32px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold border transition-colors ${
                              item.rememberMapping
                                ? 'bg-[#059669] border-[#059669] text-white'
                                : 'bg-white dark:bg-slate-900 border-[#dae2fd] dark:border-slate-700 text-[#64748b] dark:text-slate-300 hover:border-[#059669]'
                            }`}
                          >
                            <BookmarkCheck className="w-3.5 h-3.5" />
                            <span>다음에도 기억</span>
                          </button>
                        )}
                    </div>
                  </div>

                  {/* 카카오뱅크 + 삼성페이 동일 결제 묶음 내역 및 분리 버튼 */}
                  {item.groupedSources && item.groupedSources.length > 1 && (
                    <div className="p-2.5 rounded-xl bg-white/85 dark:bg-slate-900/60 border border-indigo-200/80 dark:border-indigo-800/50 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300">
                          동일 결제 중복 방지로 1건 묶음 처리됨
                        </span>
                        {onUnbundlePending && (
                          <button
                            type="button"
                            onClick={() => onUnbundlePending(item.id)}
                            className="min-h-[32px] px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/70 border border-indigo-200 dark:border-indigo-700 text-xs font-bold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/70 inline-flex items-center gap-1 flex-shrink-0"
                          >
                            <Unlink2 className="w-3.5 h-3.5" />
                            <span>{item.groupedSources.length}건으로 분리</span>
                          </button>
                        )}
                      </div>
                      {item.groupedSources.map((src) => (
                        <div
                          key={src.id}
                          className="text-[11px] text-[#475569] dark:text-slate-300 flex items-center justify-between gap-2"
                        >
                          <span className="truncate">
                            · [{getSourceLabel(src.source)}] {src.rawLabel || src.merchant}
                          </span>
                          <span className="tabular-nums flex-shrink-0">
                            {formatKrw(src.amount)}원 ({src.time})
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {(item.type ?? 'EXPENSE') === 'EXPENSE' && (
                    <div className="pt-2 border-t border-[#eaedff]/70 dark:border-slate-700 space-y-1.5">
                      <span className="text-[11px] font-bold text-[#64748b] dark:text-slate-400 block">
                        카테고리 태그
                      </span>
                      <CategoryTagChips
                        categories={expenseCategories}
                        selectedCategory={item.category}
                        customTags={customTags}
                        onSelect={(cat) => onUpdatePendingCategory(item.id, cat)}
                        onOpenAddTagModal={
                          onOpenAddTagModal ? () => onOpenAddTagModal(item.id) : undefined
                        }
                        onDeleteCustomTag={onDeleteCustomTag}
                        getTagUsageCount={getTagUsageCount}
                        onAttemptDeleteDefaultTag={onAttemptDeleteDefaultTag}
                      />
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Footer Actions */}
        <div className="px-4 py-3 bg-white dark:bg-slate-900 border-t border-[#eaedff] dark:border-slate-800 flex items-center gap-2 flex-shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-2.5 rounded-xl bg-[#eaedff] dark:bg-slate-800 text-[#475569] dark:text-slate-300 font-bold text-xs hover:bg-[#dae2fd] dark:hover:bg-slate-700 whitespace-nowrap"
          >
            전체 닫기
          </button>
          <button
            type="button"
            disabled={
              pendingItems.length === 0 ||
              (effectiveMode === 'single'
                ? (firstItem?.amount ?? 0) <= 0 || Boolean(firstItem?.needsConfirmation)
                : pendingItems.every((item) => item.amount <= 0 || Boolean(item.needsConfirmation)))
            }
            onClick={() => {
              if (effectiveMode === 'single' && firstItem) {
                onRegisterSingle(firstItem);
              } else {
                onRegisterMulti();
              }
            }}
            className="flex-[2] py-2.5 rounded-xl bg-[#059669] disabled:opacity-50 text-white font-bold text-xs hover:bg-[#047857] active:scale-95 transition-all shadow-md flex items-center justify-center gap-1 whitespace-nowrap"
          >
            <span className="material-symbols-outlined text-[16px]">add_task</span>
            <span>
              {effectiveMode === 'single'
                ? '1건 가계부 등록'
                : `${multiCount}건 일괄 가계부 등록`}
            </span>
          </button>
        </div>
      </div>

      {(() => {
        const keypadItem = pendingItems.find((p) => p.id === keypadTargetId);
        if (!keypadItem) return null;
        return (
          <AmountKeypadSheet
            title={`${keypadItem.merchant || '결제 내역'} 금액`}
            initialAmount={keypadItem.amount}
            accent={(keypadItem.type ?? 'EXPENSE') === 'INCOME' ? 'income' : 'expense'}
            onConfirm={(amt) => {
              onUpdatePendingAmount(keypadItem.id, amt);
              setKeypadTargetId(null);
            }}
            onClose={() => setKeypadTargetId(null)}
          />
        );
      })()}
    </div>
  );
};
