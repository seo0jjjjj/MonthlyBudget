/**
 * ============================================================================
 * [모듈 개요] StitchViews — Clear Balance 4대 핵심 탭 화면 및 보조 모달 집합
 * ============================================================================
 * 1. 이 모듈이 존재하는 이유:
 *    사용자가 하단 내비게이션으로 전환하는 4개의 메인 뷰(홈, 전체 내역, 달력, 월별 추이)와
 *    해당 뷰들에서 즉시 호출되는 경량 편집 모달(거래 상세 수정, 월 선택, 예산 빠른 설정)을
 *    일관된 디자인 토큰과 props 계약 아래 모아둔 프레젠테이션 레이어입니다.
 *
 * 2. 프로그램 전체에서의 위치와 관계:
 *    - `App.tsx`가 보유한 단일 진실 공급원(`MonthlySummary`, `trendSummaries`, `monthlyBudget`)을
 *      읽기 전용 props로 내려받아 시각화합니다.
 *    - 모든 데이터 변경 요청(카테고리 수정, 삭제, 예산 변경, 분할)은 콜백을 통해 `App.tsx`로
 *      올려보내므로, 어떤 탭에서 수정하든 4개 뷰가 즉각 일관된 수치를 반영합니다.
 *
 * 3. 주요 설계 의도와 주의사항:
 *    - `HomeView`의 `SpendingRatioGauge`는 달력 경과율 기반 페이스를 계산하며,
 *      `HistoryView`는 데스크톱 마우스 드래그/휠과 모바일 터치 스와이프를 모두 지원하는
 *      가로 스크롤 칩 바를 내장하고 있습니다.
 *    - `CalendarView`와 `MonthlyView`는 `App.tsx`의 `selectedYear`/`selectedMonth`를 공유하므로
 *      월을 전환하면 모든 탭의 컨텍스트가 함께 이동합니다.
 * ============================================================================
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookmarkCheck, Check, CheckSquare, FileText, Plus, Repeat, Split } from 'lucide-react';
import {
  ALL_CATEGORIES,
  CustomCategoryTag,
  EXPENSE_CATEGORIES,
  LedgerTransaction,
  MonthlySummary,
  TransactionCategory,
} from '../types/ledger';
import { renderCategoryIcon, rgbToCss } from '../utils/categoryIcons';
import { formatKrw } from '../utils/kakaoBankParser';
import { AmountKeypadSheet } from './AmountKeypadSheet';
import { BatchSelectionBar } from './BatchSelectionBar';
import { CategoryTagChips } from './CategoryTagChips';
import { getBudgetPaceStatus, SpendingRatioGauge } from './SpendingRatioGauge';
import { useTxDragSelect } from './useTxDragSelect';

/**
 * 거래 내역 행마다 공통으로 쓰이는 카테고리 아이콘 래퍼 컴포넌트입니다.
 * 실제 아이콘 매핑과 커스텀 RGB 색상 해석은 `utils/categoryIcons.tsx`의 단일 함수에 위임합니다.
 */
export function CategoryIconSvg({
  category,
  customTags = [],
}: {
  category: TransactionCategory;
  customTags?: CustomCategoryTag[];
}) {
  return renderCategoryIcon(category, customTags);
}

/**
 * 밀리초 단위 유닉스 타임스탬프를 UI 목록에서 쓰기 좋은 `'MM-DD'`, `'HH:mm'` 문자열 쌍으로 변환합니다.
 * 두 자리 고정 폭(`padStart(2, '0')`)을 유지해 `tabular-nums`와 함께 세로 열 정렬이 흐트러지지 않게 합니다.
 */
function formatMonthDayTime(ms: number) {
  const d = new Date(ms);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return { md: `${mm}-${dd}`, hm: `${hh}:${min}` };
}

/* ==================== 1. HOME VIEW ==================== */
interface HomeViewProps {
  summary: MonthlySummary;
  monthlyBudget: number;
  pendingCount: number;
  firstPendingMerchant: string;
  bannerMode: 'single' | 'multi';
  expenseCategories?: TransactionCategory[];
  customTags?: CustomCategoryTag[];
  waterAnimationEnabled?: boolean;
  onOpenDetectModal: (mode: 'single' | 'multi') => void;
  onOpenBudgetModal: () => void;
  onOpenAddTxModal?: () => void;
  onOpenTxModal: (tx: LedgerTransaction) => void;
  onViewHistory: () => void;
  onBatchUpdateCategory?: (ids: string[], category: TransactionCategory) => void;
  onBatchDelete?: (ids: string[]) => void;
  onOpenMergeModal?: (ids: string[]) => void;
  onSelectionModeChange?: (active: boolean) => void;
  onPopulateDummyData?: () => void;
  batchResetSeq?: number;
}

/**
 * [1. 홈 대시보드 뷰 (HomeView)]
 * - 역할: 실시간 결제 감지 배너, 중앙 원형 지출 게이지(`SpendingRatioGauge`),
 *   남은 자금/예산/총 지출 벤토 카드, 최근 결제 5건 리스트(롱프레스·드래그 다중 선택 지원)를 제공합니다.
 */
export const HomeView: React.FC<HomeViewProps> = ({
  summary,
  monthlyBudget,
  pendingCount,
  firstPendingMerchant,
  bannerMode,
  expenseCategories = EXPENSE_CATEGORIES,
  customTags = [],
  waterAnimationEnabled = false,
  onOpenDetectModal,
  onOpenBudgetModal,
  onOpenAddTxModal,
  onOpenTxModal,
  onViewHistory,
  onBatchUpdateCategory,
  onBatchDelete,
  onOpenMergeModal,
  onSelectionModeChange,
  onPopulateDummyData,
  batchResetSeq = 0,
}) => {
  const hasBudget = monthlyBudget > 0;
  // 중앙 원형 게이지와 동일한 페이스 판정 함수를 호출하여 상태 배지의 일관성을 보장합니다.
  const { status: paceStatus } = getBudgetPaceStatus({
    year: summary.year,
    month: summary.month,
    totalExpense: summary.totalExpense,
    totalBudget: monthlyBudget,
  });
  const isOver = paceStatus === 'over';
  const isCaution = paceStatus === 'caution';
  const remainingBudget = monthlyBudget - summary.totalExpense;
  const budgetPct = hasBudget ? ((summary.totalExpense / monthlyBudget) * 100).toFixed(1) : '0.0';
  // 대기 건수가 1건 이하일 때는 배너 내부의 모드 토글과 무관하게 'single' 동작으로 강제 정규화합니다.
  const effectiveBannerMode: 'single' | 'multi' = pendingCount <= 1 ? 'single' : bannerMode;

  const recentTransactions = useMemo(
    () => summary.transactions.slice(0, 5),
    [summary.transactions]
  );
  const recentTxIds = useMemo(
    () => recentTransactions.map((t) => t.id),
    [recentTransactions]
  );
  const {
    isSelectionMode,
    selectedIds,
    isDragPainting,
    listContainerRef,
    handleRowPointerDown,
    handleRowClick,
    enterSelectionMode,
    exitSelectionMode,
    toggleSelectAll,
  } = useTxDragSelect({
    orderedTxIds: recentTxIds,
    onSelectionModeChange,
    resetKey: `${summary.year}-${summary.month}-${batchResetSeq}`,
  });

  const allBatchCategories: TransactionCategory[] = [...expenseCategories, '급여/수입'];

  return (
    <div className={`w-full px-4 py-3 space-y-3.5 ${isSelectionMode ? 'pb-32' : ''}`}>
      {/* KakaoBank Detection Banner (Exact Stitch match) */}
      {pendingCount > 0 && (
        <div
          onClick={() => onOpenDetectModal(effectiveBannerMode)}
          className="bg-gradient-to-r from-amber-50 to-emerald-50 dark:from-amber-950/50 dark:to-emerald-950/50 border border-amber-300 dark:border-amber-700/60 rounded-2xl p-3 flex items-center justify-between shadow-xs cursor-pointer hover:shadow-sm transition-all gap-2"
        >
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <div className="w-9 h-9 rounded-full bg-[#FEE500] text-[#191919] font-bold text-xs flex items-center justify-center flex-shrink-0 shadow-xs">
              B
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="font-bold text-xs text-[#0f172a] dark:text-slate-100 truncate">
                  새 결제 {pendingCount}건 감지됨
                </span>
                <span className="w-2 h-2 rounded-full bg-[#e11d48] animate-ping flex-shrink-0" />
              </div>
              <p className="text-xs text-[#475569] dark:text-slate-300 truncate">
                {pendingCount > 1
                  ? `${firstPendingMerchant} 외 ${pendingCount - 1}건 · 자동 수집`
                  : `${firstPendingMerchant} · 자동 수집`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-shrink-0">
            <div className="flex items-center bg-white dark:bg-slate-900 rounded-lg p-0.5 border border-[#cbd5e1]/60 dark:border-slate-700 flex-shrink-0">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenDetectModal('single');
                }}
                className={`px-2 py-0.5 text-xs font-bold rounded transition-colors ${
                  effectiveBannerMode === 'single'
                    ? 'bg-[#059669] text-white shadow-xs'
                    : 'text-[#475569] dark:text-slate-300 hover:text-[#0f172a] dark:hover:text-white'
                }`}
              >
                1건
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenDetectModal('multi');
                }}
                className={`px-2 py-0.5 text-xs font-bold rounded transition-colors ${
                  effectiveBannerMode === 'multi'
                    ? 'bg-[#059669] text-white shadow-xs'
                    : 'text-[#475569] dark:text-slate-300 hover:text-[#0f172a] dark:hover:text-white'
                }`}
              >
                {pendingCount}건
              </button>
            </div>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenDetectModal(effectiveBannerMode);
              }}
              className="px-3 py-1.5 rounded-xl bg-[#059669] text-white text-xs font-bold active:scale-95 transition-all shadow-xs flex-shrink-0 whitespace-nowrap"
            >
              등록하기
            </button>
          </div>
        </div>
      )}

      {/* Centerpiece Donut Chart Card */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 shadow-xs border border-[#eaedff] dark:border-slate-800 flex flex-col items-center">
        <div className="w-full flex items-center justify-between mb-1">
          <span className="text-base font-bold text-[#0f172a] dark:text-slate-100">
            {summary.month}월 지출 현황
          </span>
          {onOpenAddTxModal && (
            <button
              type="button"
              onClick={onOpenAddTxModal}
              className="px-2.5 py-1 rounded-full text-xs font-bold bg-[#059669] text-white hover:bg-[#047857] active:scale-95 transition-all shadow-xs inline-flex items-center gap-1 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" strokeWidth={2.5} />
              <span>내역 추가</span>
            </button>
          )}
        </div>

        <SpendingRatioGauge
          year={summary.year}
          month={summary.month}
          totalExpense={summary.totalExpense}
          totalBudget={monthlyBudget}
          waterAnimationEnabled={waterAnimationEnabled}
          onClick={onOpenBudgetModal}
        />

        <div className="w-full pt-3 mt-1 flex items-center justify-between text-xs text-[#475569] dark:text-slate-400 border-t border-[#eaedff] dark:border-slate-800">
          <div className="tabular-nums">
            남은 예산{' '}
            <strong
              className={`font-bold ${
                remainingBudget < 0
                  ? 'text-[#e11d48] dark:text-rose-400'
                  : 'text-[#059669] dark:text-emerald-400'
              }`}
            >
              {remainingBudget < 0 ? '-' : ''}
              {formatKrw(Math.abs(remainingBudget))}원
            </strong>
          </div>
          <span className="text-[#64748b] dark:text-slate-400 tabular-nums">
            목표 예산 {formatKrw(monthlyBudget)}원 ({budgetPct}%)
          </span>
        </div>
      </div>

      {/* Bento Stats Card */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-3.5 shadow-xs border border-[#eaedff] dark:border-slate-800 space-y-2.5">
        <div
          onClick={onOpenBudgetModal}
          className="flex items-center justify-between p-3 bg-[#f2f3ff] dark:bg-slate-800/80 rounded-xl cursor-pointer hover:bg-[#eaedff]/80 dark:hover:bg-slate-800 active:scale-[0.99] transition-all"
        >
          <div>
            <span className="text-xs text-[#475569] dark:text-slate-300 flex items-center gap-1">
              <span className="material-symbols-outlined text-[#059669] dark:text-emerald-400 text-[15px]">
                account_balance
              </span>
              남은 자금 (여유금)
            </span>
            <div
              className={`text-xl font-bold tracking-tight mt-0.5 tabular-nums ${
                remainingBudget < 0
                  ? 'text-[#e11d48] dark:text-rose-400'
                  : 'text-[#059669] dark:text-emerald-400'
              }`}
            >
              {remainingBudget >= 0 ? '+' : '-'}
              {formatKrw(Math.abs(remainingBudget))}
              <span className="text-xs font-normal text-[#0f172a] dark:text-slate-200">원</span>
            </div>
          </div>
          <span
            className={`text-xs font-bold px-2 py-0.5 rounded-full ${
              isOver
                ? 'text-[#e11d48] dark:text-rose-300 bg-rose-100 dark:bg-rose-950/70'
                : isCaution
                  ? 'text-yellow-700 dark:text-yellow-300 bg-yellow-100 dark:bg-yellow-950/70'
                  : 'text-[#059669] dark:text-emerald-300 bg-[#a7f3d0]/40 dark:bg-emerald-950/70'
            }`}
          >
            {!hasBudget ? '예산 미설정' : isOver ? '초과 지출' : isCaution ? '지출 주의' : '안정 권역'}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div
            onClick={onOpenBudgetModal}
            className="p-2.5 bg-[#f2f3ff]/60 dark:bg-slate-800/60 rounded-xl border border-[#eaedff] dark:border-slate-700/70 cursor-pointer hover:border-[#059669]/40 transition-colors"
          >
            <span className="text-xs text-[#475569] dark:text-slate-300 font-semibold flex items-center gap-1">
              <span className="material-symbols-outlined text-[#059669] dark:text-emerald-400 text-[14px]">
                savings
              </span>
              이번 달 예산
            </span>
            <div className="text-base font-bold text-[#0f172a] dark:text-slate-100 mt-1 tabular-nums">
              {formatKrw(monthlyBudget)}원
            </div>
          </div>
          <div className="p-2.5 bg-[#f2f3ff]/60 dark:bg-slate-800/60 rounded-xl border border-[#eaedff] dark:border-slate-700/70">
            <span className="text-xs text-[#475569] dark:text-slate-300 font-semibold flex items-center gap-1">
              <span className="material-symbols-outlined text-[#e11d48] dark:text-rose-400 text-[14px]">
                arrow_upward
              </span>
              총 지출
            </span>
            <div className="text-base font-bold text-[#0f172a] dark:text-slate-100 mt-1 tabular-nums">
              {formatKrw(summary.totalExpense)}원
            </div>
          </div>
        </div>
      </div>

      {/* Recent Transactions List (supports long-press & drag multi-select) */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 shadow-xs border border-[#eaedff] dark:border-slate-800">
        {isSelectionMode ? (
          <div
            data-no-ptr="true"
            className="flex items-center justify-between mb-2 min-h-[32px] gap-2"
          >
            <span className="text-xs font-bold text-[#059669] dark:text-emerald-400 tabular-nums">
              {selectedIds.size}건 선택됨 · 드래그 선택
            </span>
            <div className="flex items-center gap-1.5 flex-shrink-0">
              <button
                type="button"
                onClick={toggleSelectAll}
                className="px-2 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-700 text-[11px] font-bold text-[#059669] dark:text-emerald-300"
              >
                {recentTxIds.length > 0 && selectedIds.size === recentTxIds.length
                  ? '전체 해제'
                  : '전체 선택'}
              </button>
              <button
                type="button"
                onClick={exitSelectionMode}
                className="px-2 py-1 rounded-lg bg-[#f2f3ff] dark:bg-slate-800 border border-[#dae2fd] dark:border-slate-700 text-[11px] font-bold text-[#64748b] dark:text-slate-300"
              >
                취소
              </button>
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between mb-2 min-h-[32px] gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-base font-bold text-[#0f172a] dark:text-slate-100 flex items-center gap-1.5 whitespace-nowrap">
                <span className="material-symbols-outlined text-[#059669] dark:text-emerald-400 text-[18px]">
                  receipt_long
                </span>
                최근 결제 내역
              </span>
              {recentTransactions.length > 0 && (
                <button
                  type="button"
                  onClick={enterSelectionMode}
                  className="px-2 py-0.5 rounded-md text-[10px] font-bold border bg-[#f2f3ff] dark:bg-slate-800 border-[#dae2fd] dark:border-slate-700 text-[#475569] dark:text-slate-300 inline-flex items-center gap-1 flex-shrink-0"
                >
                  <CheckSquare className="w-3 h-3" />
                  <span>다중 선택</span>
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={onViewHistory}
              className="text-xs font-bold text-[#059669] dark:text-emerald-400 flex items-center no-underline hover:opacity-80 transition-opacity flex-shrink-0"
            >
              자세히보기 <span className="material-symbols-outlined text-[16px]">chevron_right</span>
            </button>
          </div>
        )}

        <div
          ref={listContainerRef}
          className={`divide-y divide-[#eaedff] dark:divide-slate-800 select-none ${
            isDragPainting ? 'touch-none' : ''
          }`}
        >
          {recentTransactions.length === 0 ? (
            <div className="py-6 text-center space-y-2.5">
              <p className="text-xs text-[#64748b] dark:text-slate-400">
                이번 달 기록된 거래가 없습니다.
              </p>
              {onPopulateDummyData && (
                <button
                  type="button"
                  onClick={onPopulateDummyData}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-xs font-bold text-[#059669] dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 transition-colors"
                >
                  <span className="material-symbols-outlined text-[16px]">database</span>
                  <span>테스트용 더미 데이터 채우기</span>
                </button>
              )}
            </div>
          ) : (
            recentTransactions.map((tx) => {
              const { md, hm } = formatMonthDayTime(tx.timestampMillis);
              const isIncome = tx.type === 'INCOME';
              const isSelected = isSelectionMode && selectedIds.has(tx.id);
              return (
                <div
                  key={tx.id}
                  data-tx-id={tx.id}
                  onPointerDown={(e) => handleRowPointerDown(e, tx.id)}
                  onContextMenu={(e) => e.preventDefault()}
                  onClick={() => handleRowClick(tx.id, () => onOpenTxModal(tx))}
                  className={`flex items-center justify-between py-2.5 cursor-pointer rounded-xl px-2 -mx-2 transition-colors select-none ${
                    isSelected
                      ? 'bg-emerald-50 dark:bg-emerald-950/60 ring-1 ring-[#059669]/50'
                      : 'hover:bg-[#eaedff]/60 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    {isSelectionMode && (
                      <div
                        className={`w-5 h-5 rounded-md flex items-center justify-center border flex-shrink-0 transition-colors ${
                          isSelected
                            ? 'bg-[#059669] border-[#059669] text-white'
                            : 'bg-white dark:bg-slate-900 border-[#cbd5e1] dark:border-slate-600'
                        }`}
                      >
                        {isSelected && <Check className="w-3.5 h-3.5" strokeWidth={3} />}
                      </div>
                    )}
                    <div className="w-9 h-9 rounded-xl bg-[#f2f3ff] dark:bg-slate-800 border border-[#eaedff] dark:border-slate-700 flex items-center justify-center flex-shrink-0">
                      <CategoryIconSvg category={tx.category} customTags={customTags} />
                    </div>
                    <div className="flex flex-col min-w-0 flex-1">
                      <span className="text-xs font-bold text-[#0f172a] dark:text-slate-100 truncate">
                        {tx.title}
                      </span>
                      <span className="text-[11px] text-[#475569] dark:text-slate-400 truncate tabular-nums">
                        {md} {hm}
                      </span>
                      {tx.memo && (
                        <div className="flex items-center gap-1 text-[11px] text-slate-400 dark:text-slate-500 truncate max-w-[210px] mt-0.5">
                          <span className="inline-flex items-center justify-center text-slate-400/85 dark:text-slate-500 flex-shrink-0">
                            <svg
                              className="w-3 h-3"
                              viewBox="0 0 16 16"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="1.5"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            >
                              <path d="M3.5 2.5h9a1 1 0 0 1 1 1v6.6a1 1 0 0 1-.29.71l-2.4 2.4a1 1 0 0 1-.71.29H3.5a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1Z" />
                              <path d="M9.5 13.5v-3a.5.5 0 0 1 .5-.5h3" />
                              <path d="M5.5 6h5M5.5 8.5h3" />
                            </svg>
                          </span>
                          <span className="truncate">{tx.memo}</span>
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-col items-end text-right flex-shrink-0 ml-2">
                    <span className="text-[11px] text-[#475569] dark:text-slate-400 font-medium">
                      {tx.category}
                    </span>
                    <span
                      className={`text-xs font-bold tabular-nums ${
                        isIncome
                          ? 'text-[#059669] dark:text-emerald-400'
                          : 'text-[#0f172a] dark:text-slate-100'
                      }`}
                    >
                      {isIncome ? '+' : '-'}
                      {formatKrw(tx.amount)}원
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {isSelectionMode && (
        <BatchSelectionBar
          selectedIds={Array.from(selectedIds)}
          allCategories={allBatchCategories}
          customTags={customTags}
          onMerge={onOpenMergeModal}
          onBatchUpdateCategory={onBatchUpdateCategory}
          onBatchDelete={onBatchDelete}
          onExitSelectionMode={exitSelectionMode}
        />
      )}
    </div>
  );
};

/* ==================== 2. HISTORY VIEW ==================== */
interface HistoryViewProps {
  summary: MonthlySummary;
  expenseCategories?: TransactionCategory[];
  customTags?: CustomCategoryTag[];
  onOpenAddTagModal?: () => void;
  onOpenTxModal: (tx: LedgerTransaction) => void;
  onBatchUpdateCategory?: (ids: string[], category: TransactionCategory) => void;
  onBatchDelete?: (ids: string[]) => void;
  onOpenMergeModal?: (ids: string[]) => void;
  onSelectionModeChange?: (active: boolean) => void;
  batchResetSeq?: number;
}

/**
 * [2. 전체 내역 뷰 (HistoryView)]
 * - 역할: 선택한 월의 전체 거래를 날짜별 카드('M월 D일')로 그룹화해 보여주며,
 *   꾹 누르기(롱프레스) 또는 드래그 다중 선택으로 여러 항목의 합치기·태그 변경·일괄 삭제를 지원합니다.
 */
export const HistoryView: React.FC<HistoryViewProps> = ({
  summary,
  expenseCategories = EXPENSE_CATEGORIES,
  customTags = [],
  onOpenAddTagModal,
  onOpenTxModal,
  onBatchUpdateCategory,
  onBatchDelete,
  onOpenMergeModal,
  onSelectionModeChange,
  batchResetSeq = 0,
}) => {
  const [selectedCat, setSelectedCat] = useState<'all' | TransactionCategory>('all');
  const chipBarRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{ isDown: boolean; startX: number; scrollLeft: number; didDrag: boolean }>({
    isDown: false,
    startX: 0,
    scrollLeft: 0,
    didDrag: false,
  });

  /**
   * [전역 마우스 드래그 스크롤 리스너]
   */
  useEffect(() => {
    const onWindowMouseMove = (e: MouseEvent) => {
      const st = dragStateRef.current;
      const el = chipBarRef.current;
      if (!st.isDown || !el) return;
      const dx = e.clientX - st.startX;
      if (Math.abs(dx) > 4) {
        st.didDrag = true;
      }
      el.scrollLeft = st.scrollLeft - dx;
    };

    const onWindowMouseUp = () => {
      if (dragStateRef.current.isDown) {
        dragStateRef.current.isDown = false;
      }
    };

    window.addEventListener('mousemove', onWindowMouseMove);
    window.addEventListener('mouseup', onWindowMouseUp);
    return () => {
      window.removeEventListener('mousemove', onWindowMouseMove);
      window.removeEventListener('mouseup', onWindowMouseUp);
    };
  }, []);

  const filtered = useMemo(
    () =>
      selectedCat === 'all'
        ? summary.transactions
        : summary.transactions.filter((t) => t.category === selectedCat),
    [selectedCat, summary.transactions]
  );

  const orderedTxIds = useMemo(() => filtered.map((t) => t.id), [filtered]);
  const {
    isSelectionMode,
    selectedIds,
    isDragPainting,
    listContainerRef,
    handleRowPointerDown,
    handleRowClick,
    enterSelectionMode,
    exitSelectionMode,
    toggleSelectAll,
  } = useTxDragSelect({
    orderedTxIds,
    onSelectionModeChange,
    resetKey: `${summary.year}-${summary.month}-${batchResetSeq}`,
  });

  const totalFilteredExpense = filtered
    .filter((t) => t.type === 'EXPENSE')
    .reduce((acc, t) => acc + t.amount, 0);

  const grouped = new Map<string, LedgerTransaction[]>();
  for (const tx of filtered) {
    const d = new Date(tx.timestampMillis);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate()
    ).padStart(2, '0')}`;
    const arr = grouped.get(key) ?? [];
    arr.push(tx);
    grouped.set(key, arr);
  }

  const allBatchCategories: TransactionCategory[] = [...expenseCategories, '급여/수입'];

  return (
    <div className={`w-full px-4 py-3 space-y-3 ${isSelectionMode ? 'pb-32' : ''}`}>
      {isSelectionMode ? (
        <div
          data-no-ptr="true"
          className="bg-emerald-50/95 dark:bg-emerald-950/60 rounded-2xl p-4 shadow-xs border border-emerald-200 dark:border-emerald-800/60 flex items-center justify-between gap-2 min-h-[78px]"
        >
          <div className="min-w-0">
            <span className="text-xs font-bold text-[#059669] dark:text-emerald-400 block">
              다중 선택 모드 · 탭 또는 드래그로 선택
            </span>
            <span className="text-xl font-bold text-[#047857] dark:text-emerald-200 tabular-nums">
              {selectedIds.size}건 선택됨
            </span>
          </div>
          <div className="flex items-center gap-1.5 flex-shrink-0">
            <button
              type="button"
              onClick={toggleSelectAll}
              className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-700 text-xs font-bold text-[#059669] dark:text-emerald-300 whitespace-nowrap"
            >
              {orderedTxIds.length > 0 && selectedIds.size === orderedTxIds.length
                ? '전체 해제'
                : '전체 선택'}
            </button>
            <button
              type="button"
              onClick={exitSelectionMode}
              className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-[#64748b] dark:text-slate-300 whitespace-nowrap"
            >
              취소
            </button>
          </div>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 shadow-xs border border-[#eaedff] dark:border-slate-800 flex items-center justify-between gap-2 min-h-[78px]">
          <div>
            <span className="text-xs text-[#475569] dark:text-slate-400 block">
              {summary.month}월 총 거래 건
            </span>
            <div className="flex items-center gap-2">
              <span className="text-xl font-bold text-[#0f172a] dark:text-slate-100 tabular-nums">
                총 {filtered.length}건
              </span>
              {filtered.length > 0 && (
                <button
                  type="button"
                  onClick={enterSelectionMode}
                  className="px-2 py-0.5 rounded-md text-[10px] font-bold border transition-colors inline-flex items-center gap-1 bg-[#f2f3ff] dark:bg-slate-800 border-[#dae2fd] dark:border-slate-700 text-[#475569] dark:text-slate-300"
                >
                  <CheckSquare className="w-3 h-3" />
                  <span>다중 선택</span>
                </button>
              )}
            </div>
          </div>
          <div className="text-right">
            <span className="text-xs text-[#64748b] dark:text-slate-400 block">지출 합계</span>
            <span className="text-xl font-bold text-[#e11d48] dark:text-rose-400 tabular-nums">
              {formatKrw(totalFilteredExpense)}원
            </span>
          </div>
        </div>
      )}

      <div
        ref={chipBarRef}
        onMouseDown={(e) => {
          e.stopPropagation();
          const el = chipBarRef.current;
          if (!el) return;
          dragStateRef.current = {
            isDown: true,
            startX: e.clientX,
            scrollLeft: el.scrollLeft,
            didDrag: false,
          };
        }}
        onTouchStart={(e) => e.stopPropagation()}
        onWheel={(e) => {
          const el = chipBarRef.current;
          if (!el || el.scrollWidth <= el.clientWidth) return;
          if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
            el.scrollLeft += e.deltaY;
          }
        }}
        className="flex items-center gap-1.5 overflow-x-auto pb-1 text-nowrap touch-pan-x select-none cursor-grab active:cursor-grabbing"
      >
        {(['all', ...expenseCategories] as const).map((cat) => {
          const active = selectedCat === cat;
          const customTag = cat === 'all' ? undefined : customTags.find((t) => t.name === cat);
          const customColor = customTag ? rgbToCss(customTag.rgb) : undefined;
          return (
            <button
              key={cat}
              type="button"
              onClick={(e) => {
                if (dragStateRef.current.didDrag) {
                  e.preventDefault();
                  dragStateRef.current.didDrag = false;
                  return;
                }
                setSelectedCat(active && cat !== 'all' ? 'all' : cat);
              }}
              style={active && customColor ? { backgroundColor: customColor } : undefined}
              className={`flex-shrink-0 whitespace-nowrap px-3 py-1 rounded-full text-xs transition-colors inline-flex items-center gap-1.5 ${
                active
                  ? `font-bold ${customColor ? 'text-white shadow-xs' : 'bg-[#059669] text-white shadow-xs'}`
                  : 'font-medium bg-white dark:bg-slate-900 text-[#475569] dark:text-slate-300 border border-[#eaedff] dark:border-slate-800 hover:bg-[#eaedff] dark:hover:bg-slate-800'
              }`}
            >
              {!active && customColor && (
                <span
                  className="w-2 h-2 rounded-full flex-shrink-0"
                  style={{ backgroundColor: customColor }}
                />
              )}
              <span>{cat === 'all' ? '전체' : cat}</span>
            </button>
          );
        })}
        {onOpenAddTagModal && (
          <button
            type="button"
            onClick={(e) => {
              if (dragStateRef.current.didDrag) {
                e.preventDefault();
                dragStateRef.current.didDrag = false;
                return;
              }
              onOpenAddTagModal();
            }}
            title="새 카테고리 태그 추가"
            aria-label="새 카테고리 태그 추가"
            className="flex-shrink-0 whitespace-nowrap w-7 h-7 rounded-full border border-dashed border-[#059669]/50 dark:border-emerald-500/50 bg-[#a7f3d0]/25 dark:bg-emerald-950/50 text-[#059669] dark:text-emerald-400 hover:bg-[#a7f3d0]/50 dark:hover:bg-emerald-950/80 flex items-center justify-center transition-colors"
          >
            <Plus className="w-3.5 h-3.5" strokeWidth={2.5} />
          </button>
        )}
      </div>

      <div
        ref={listContainerRef}
        className={`space-y-3 select-none ${isDragPainting ? 'touch-none' : ''}`}
      >
        {Array.from(grouped.entries()).map(([dateKey, items]) => {
          const [, m, d] = dateKey.split('-').map(Number);
          const groupSum = items
            .filter((t) => t.type === 'EXPENSE')
            .reduce((acc, t) => acc + t.amount, 0);

          return (
            <div
              key={dateKey}
              className="bg-white dark:bg-slate-900 rounded-2xl p-3.5 shadow-xs border border-[#eaedff] dark:border-slate-800"
            >
              <div className="flex items-center justify-between pb-1.5 mb-2 border-b border-[#eaedff] dark:border-slate-800">
                <span className="text-xs font-bold text-[#0f172a] dark:text-slate-100 tabular-nums">
                  {m}월 {d}일
                </span>
                <span className="text-[11px] text-[#64748b] dark:text-slate-400 tabular-nums">
                  총 {formatKrw(groupSum)}원
                </span>
              </div>
              <div className="space-y-2">
                {items.map((tx) => {
                  const { hm } = formatMonthDayTime(tx.timestampMillis);
                  const isIncome = tx.type === 'INCOME';
                  const isSelected = isSelectionMode && selectedIds.has(tx.id);
                  return (
                    <div
                      key={tx.id}
                      data-tx-id={tx.id}
                      onPointerDown={(e) => handleRowPointerDown(e, tx.id)}
                      onContextMenu={(e) => e.preventDefault()}
                      onClick={() => handleRowClick(tx.id, () => onOpenTxModal(tx))}
                      className={`flex items-center justify-between py-1.5 cursor-pointer rounded-xl px-1.5 -mx-1.5 transition-colors select-none ${
                        isSelected
                          ? 'bg-emerald-50 dark:bg-emerald-950/60 ring-1 ring-[#059669]/50'
                          : 'hover:bg-[#eaedff]/60 dark:hover:bg-slate-800/70'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        {isSelectionMode && (
                          <div
                            className={`w-5 h-5 rounded-md flex items-center justify-center border flex-shrink-0 transition-colors ${
                              isSelected
                                ? 'bg-[#059669] border-[#059669] text-white'
                                : 'bg-white dark:bg-slate-900 border-[#cbd5e1] dark:border-slate-600'
                            }`}
                          >
                            {isSelected && <Check className="w-3.5 h-3.5" strokeWidth={3} />}
                          </div>
                        )}
                        <div className="w-8 h-8 rounded-lg bg-[#eaedff] dark:bg-slate-800 flex items-center justify-center flex-shrink-0">
                          <CategoryIconSvg category={tx.category} customTags={customTags} />
                        </div>
                        <div className="flex flex-col min-w-0 flex-1">
                          <span className="text-xs font-bold text-[#0f172a] dark:text-slate-100 truncate">
                            {tx.title}
                          </span>
                          <span className="text-[11px] text-[#475569] dark:text-slate-400 tabular-nums">
                            {hm} · {tx.category}
                          </span>
                        </div>
                      </div>
                      <span
                        className={`text-xs font-bold tabular-nums ml-2 ${
                          isIncome
                            ? 'text-[#059669] dark:text-emerald-400'
                            : 'text-[#e11d48] dark:text-rose-400'
                        }`}
                      >
                        {isIncome ? '+' : '-'}
                        {formatKrw(tx.amount)}원
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      <div className="text-center py-2 text-xs text-[#64748b] dark:text-slate-400">
        항목을 꾹 누르거나 드래그해 여러 건을 선택해 합치기·태그 변경·삭제할 수 있습니다.
      </div>

      {/* 다중 선택 일괄 수정 플로팅 바 */}
      {isSelectionMode && (
        <BatchSelectionBar
          selectedIds={Array.from(selectedIds)}
          allCategories={allBatchCategories}
          customTags={customTags}
          onMerge={onOpenMergeModal}
          onBatchUpdateCategory={onBatchUpdateCategory}
          onBatchDelete={onBatchDelete}
          onExitSelectionMode={exitSelectionMode}
        />
      )}
    </div>
  );
};

/* ==================== 3. CALENDAR VIEW ==================== */
/**
 * 좁은 달력 셀(7열 그리드) 안에 일별 지출 합계를 찌그러짐 없이 표기하기 위한 축약 포맷터입니다.
 * 10,000원 이상은 '만' 단위, 그 미만은 '천' 단위로 축약하고 정수부로 딱 떨어지면 소수점(.0)을 생략합니다.
 */
function formatCompactKrw(amt: number): string {
  if (amt >= 10000) {
    const man = amt / 10000;
    return (man % 1 === 0 ? man.toFixed(0) : man.toFixed(1)) + '만';
  }
  const cheon = amt / 1000;
  return (cheon % 1 === 0 ? cheon.toFixed(0) : cheon.toFixed(1)) + '천';
}

interface CalendarViewProps {
  summary: MonthlySummary;
  expenseCategories?: TransactionCategory[];
  customTags?: CustomCategoryTag[];
  onSelectYearMonth?: (year: number, month: number) => void;
  onOpenTxModal: (tx: LedgerTransaction) => void;
  onBatchUpdateCategory?: (ids: string[], category: TransactionCategory) => void;
  onBatchDelete?: (ids: string[]) => void;
  onOpenMergeModal?: (ids: string[]) => void;
  onSelectionModeChange?: (active: boolean) => void;
  batchResetSeq?: number;
}

/**
 * [3. 달력 뷰 (CalendarView)]
 * - 역할: 7열 월간 달력 셀마다 일일 지출액을 축약 표시하고, 날짜 선택 시 하단에 해당 일자의
 *   상세 거래 목록(롱프레스·드래그 다중 선택 지원)을 띄웁니다.
 */
export const CalendarView: React.FC<CalendarViewProps> = ({
  summary,
  expenseCategories = EXPENSE_CATEGORIES,
  customTags = [],
  onSelectYearMonth,
  onOpenTxModal,
  onBatchUpdateCategory,
  onBatchDelete,
  onOpenMergeModal,
  onSelectionModeChange,
  batchResetSeq = 0,
}) => {
  // 초기 선택일: 현재 보고 있는 달이 "오늘"이 속한 달이면 오늘 날짜를, 과거/미래 달이면 1일을 기본 선택합니다.
  const [selectedDay, setSelectedDay] = useState<number>(() => {
    const today = new Date();
    if (today.getFullYear() === summary.year && today.getMonth() + 1 === summary.month) {
      return today.getDate();
    }
    return 1;
  });

  // `new Date(year, month - 1, 1).getDay()`: 해당 월 1일의 요일(일=0 ~ 토=6)로, 앞쪽 빈 칸 개수를 결정합니다.
  const firstDayOffset = new Date(summary.year, summary.month - 1, 1).getDay();
  // `new Date(year, month, 0)`: 다음 달 0일 = 이번 달의 마지막 날이므로 말일(28~31)을 정확히 계산합니다.
  const daysInMonth = new Date(summary.year, summary.month, 0).getDate();

  useEffect(() => {
    const today = new Date();
    if (today.getFullYear() === summary.year && today.getMonth() + 1 === summary.month) {
      setSelectedDay(today.getDate());
    } else {
      setSelectedDay((prev) => Math.min(prev, daysInMonth));
    }
  }, [summary.year, summary.month, daysInMonth]);

  // 일(day)별 거래 목록과 지출 합계를 O(N) 한 번의 순회로 사전 인덱싱하여 각 셀 렌더링 비용을 O(1)로 낮춥니다.
  const dayMap = new Map<number, LedgerTransaction[]>();
  const dayExpenseMap = new Map<number, number>();
  for (const tx of summary.transactions) {
    const day = new Date(tx.timestampMillis).getDate();
    const list = dayMap.get(day) ?? [];
    list.push(tx);
    dayMap.set(day, list);
    if (tx.type === 'EXPENSE') {
      dayExpenseMap.set(day, (dayExpenseMap.get(day) ?? 0) + tx.amount);
    }
  }

  const selectedItems = dayMap.get(selectedDay) ?? [];
  const selectedDayExpense = dayExpenseMap.get(selectedDay) ?? 0;
  const selectedDayTxIds = useMemo(() => selectedItems.map((t) => t.id), [selectedItems]);

  const {
    isSelectionMode,
    selectedIds,
    isDragPainting,
    listContainerRef,
    handleRowPointerDown,
    handleRowClick,
    enterSelectionMode,
    exitSelectionMode,
    toggleSelectAll,
  } = useTxDragSelect({
    orderedTxIds: selectedDayTxIds,
    onSelectionModeChange,
    resetKey: `${summary.year}-${summary.month}-${selectedDay}-${batchResetSeq}`,
  });

  const allBatchCategories: TransactionCategory[] = [...expenseCategories, '급여/수입'];

  return (
    <div className={`w-full px-4 py-3 space-y-3 ${isSelectionMode ? 'pb-32' : ''}`}>
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 shadow-xs border border-[#eaedff] dark:border-slate-800">
        <div className="flex items-center justify-center gap-4 mb-3">
          <button
            type="button"
            onClick={() => {
              const prevMonth = summary.month === 1 ? 12 : summary.month - 1;
              const prevYear = summary.month === 1 ? summary.year - 1 : summary.year;
              onSelectYearMonth?.(prevYear, prevMonth);
            }}
            aria-label="이전 달"
            className="w-8 h-8 flex items-center justify-center rounded-full text-[#475569] dark:text-slate-300 hover:bg-[#eaedff] dark:hover:bg-slate-800 active:scale-95 transition-all"
          >
            <span className="material-symbols-outlined text-[20px]">chevron_left</span>
          </button>
          <span className="min-w-[48px] text-center text-base font-bold text-[#0f172a] dark:text-slate-100 tabular-nums">
            {summary.month}월
          </span>
          <button
            type="button"
            onClick={() => {
              const nextMonth = summary.month === 12 ? 1 : summary.month + 1;
              const nextYear = summary.month === 12 ? summary.year + 1 : summary.year;
              onSelectYearMonth?.(nextYear, nextMonth);
            }}
            aria-label="다음 달"
            className="w-8 h-8 flex items-center justify-center rounded-full text-[#475569] dark:text-slate-300 hover:bg-[#eaedff] dark:hover:bg-slate-800 active:scale-95 transition-all"
          >
            <span className="material-symbols-outlined text-[20px]">chevron_right</span>
          </button>
        </div>

        <div className="grid grid-cols-7 text-center text-xs text-[#64748b] dark:text-slate-400 font-semibold mb-1.5">
          <span className="text-[#e11d48] dark:text-rose-400">일</span>
          <span>월</span>
          <span>화</span>
          <span>수</span>
          <span>목</span>
          <span>금</span>
          <span>토</span>
        </div>

        <div className="grid grid-cols-7 gap-1 text-center text-xs">
          {Array.from({ length: firstDayOffset }).map((_, i) => (
            <div key={`blank-${i}`} className="h-12" />
          ))}
          {Array.from({ length: daysInMonth }).map((_, i) => {
            const day = i + 1;
            const exp = dayExpenseMap.get(day) ?? 0;
            const isSel = day === selectedDay;
            return (
              <button
                key={day}
                type="button"
                onClick={() => setSelectedDay(day)}
                className={`h-12 p-1 rounded-xl flex flex-col items-center justify-between transition-all ${
                  isSel
                    ? 'bg-[#059669] text-white font-bold shadow-xs'
                    : 'hover:bg-[#eaedff] dark:hover:bg-slate-800 text-[#0f172a] dark:text-slate-200'
                }`}
              >
                <span className="text-[11px] tabular-nums">{day}</span>
                {exp > 0 ? (
                  <>
                    <span
                      className={`text-[9px] font-bold tabular-nums ${
                        isSel ? 'text-white' : 'text-[#e11d48] dark:text-rose-400'
                      }`}
                    >
                      -{formatCompactKrw(exp)}
                    </span>
                    <span
                      className={`w-1.5 h-1.5 rounded-full mb-0.5 ${
                        isSel ? 'bg-white' : 'bg-[#e11d48] dark:bg-rose-400'
                      }`}
                    />
                  </>
                ) : (
                  <span className="h-3" />
                )}
              </button>
            );
          })}
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 shadow-xs border border-[#eaedff] dark:border-slate-800">
        {isSelectionMode ? (
          <div
            data-no-ptr="true"
            className="flex items-center justify-between pb-2 mb-2 border-b border-[#eaedff] dark:border-slate-800 min-h-[52px] gap-2"
          >
            <div>
              <span className="text-sm font-bold text-[#059669] dark:text-emerald-400 tabular-nums block">
                {selectedIds.size}건 선택됨
              </span>
              <span className="text-[11px] text-[#64748b] dark:text-slate-400 block">
                탭 또는 드래그해 여러 건 선택
              </span>
            </div>
            <div className="flex items-center gap-1.5 flex-shrink-0">
              <button
                type="button"
                onClick={toggleSelectAll}
                className="px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-700 text-[11px] font-bold text-[#059669] dark:text-emerald-300"
              >
                {selectedDayTxIds.length > 0 && selectedIds.size === selectedDayTxIds.length
                  ? '전체 해제'
                  : '전체 선택'}
              </button>
              <button
                type="button"
                onClick={exitSelectionMode}
                className="px-2.5 py-1 rounded-lg bg-[#f2f3ff] dark:bg-slate-800 border border-[#dae2fd] dark:border-slate-700 text-[11px] font-bold text-[#64748b] dark:text-slate-300"
              >
                취소
              </button>
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between pb-2 mb-2 border-b border-[#eaedff] dark:border-slate-800 min-h-[52px] gap-2">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-base font-bold text-[#0f172a] dark:text-slate-100">
                  {summary.month}월 {selectedDay}일
                </span>
                {selectedItems.length > 0 && (
                  <button
                    type="button"
                    onClick={enterSelectionMode}
                    className="px-2 py-0.5 rounded-md text-[10px] font-bold border bg-[#f2f3ff] dark:bg-slate-800 border-[#dae2fd] dark:border-slate-700 text-[#475569] dark:text-slate-300 inline-flex items-center gap-1"
                  >
                    <CheckSquare className="w-3 h-3" />
                    <span>다중 선택</span>
                  </button>
                )}
              </div>
              <span className="text-xs text-[#64748b] dark:text-slate-400 block">
                선택한 일자의 소비 내역
              </span>
            </div>
            <span className="text-base font-bold text-[#e11d48] dark:text-rose-400 tabular-nums">
              -{formatKrw(selectedDayExpense)}원
            </span>
          </div>
        )}

        {selectedItems.length === 0 ? (
          <div className="py-4 text-center text-xs text-[#64748b] dark:text-slate-400">
            해당 날짜에는 지출 내역이 없습니다.
          </div>
        ) : (
          <div
            ref={listContainerRef}
            className={`divide-y divide-[#eaedff] dark:divide-slate-800 select-none ${
              isDragPainting ? 'touch-none' : ''
            }`}
          >
            {selectedItems.map((tx) => {
              const { hm } = formatMonthDayTime(tx.timestampMillis);
              const isIncome = tx.type === 'INCOME';
              const isSelected = isSelectionMode && selectedIds.has(tx.id);
              return (
                <div
                  key={tx.id}
                  data-tx-id={tx.id}
                  onPointerDown={(e) => handleRowPointerDown(e, tx.id)}
                  onContextMenu={(e) => e.preventDefault()}
                  onClick={() => handleRowClick(tx.id, () => onOpenTxModal(tx))}
                  className={`flex items-center justify-between py-2 cursor-pointer rounded-xl px-1.5 -mx-1.5 transition-colors select-none ${
                    isSelected
                      ? 'bg-emerald-50 dark:bg-emerald-950/60 ring-1 ring-[#059669]/50'
                      : 'hover:bg-[#eaedff]/60 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    {isSelectionMode && (
                      <div
                        className={`w-5 h-5 rounded-md flex items-center justify-center border flex-shrink-0 transition-colors ${
                          isSelected
                            ? 'bg-[#059669] border-[#059669] text-white'
                            : 'bg-white dark:bg-slate-900 border-[#cbd5e1] dark:border-slate-600'
                        }`}
                      >
                        {isSelected && <Check className="w-3.5 h-3.5" strokeWidth={3} />}
                      </div>
                    )}
                    <div className="w-7 h-7 rounded-lg bg-[#eaedff] dark:bg-slate-800 flex items-center justify-center flex-shrink-0">
                      <CategoryIconSvg category={tx.category} customTags={customTags} />
                    </div>
                    <div className="flex flex-col min-w-0 flex-1">
                      <span className="text-xs font-bold text-[#0f172a] dark:text-slate-100 truncate">
                        {tx.title}
                      </span>
                      <span className="text-[11px] text-[#64748b] dark:text-slate-400 truncate">
                        {hm} · {tx.category}
                        {tx.memo ? ` · ${tx.memo}` : ''}
                      </span>
                    </div>
                  </div>
                  <span
                    className={`text-xs font-bold tabular-nums ml-2 ${
                      isIncome
                        ? 'text-[#059669] dark:text-emerald-400'
                        : 'text-[#e11d48] dark:text-rose-400'
                    }`}
                  >
                    {isIncome ? '+' : '-'}
                    {formatKrw(tx.amount)}원
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {isSelectionMode && (
        <BatchSelectionBar
          selectedIds={Array.from(selectedIds)}
          allCategories={allBatchCategories}
          customTags={customTags}
          onMerge={onOpenMergeModal}
          onBatchUpdateCategory={onBatchUpdateCategory}
          onBatchDelete={onBatchDelete}
          onExitSelectionMode={exitSelectionMode}
        />
      )}
    </div>
  );
};

/* ==================== 4. MONTHLY BREAKDOWN VIEW (screen_16347c3d.png) ==================== */
interface MonthlyViewProps {
  selectedYear: number;
  selectedMonth: number;
  trendSummaries: MonthlySummary[];
  activeSummary: MonthlySummary;
  customTags?: CustomCategoryTag[];
  onSelectYearMonth: (year: number, month: number) => void;
  onOpenTxModal: (tx: LedgerTransaction) => void;
  onOpenExportPdfModal?: () => void;
}

/**
 * [4. 월별 분석 뷰 (MonthlyView)]
 * - 역할: 최근 6개월 지출 막대 그래프, 전월 대비 증감 비교, 펼침식 요약 테이블(Accordion),
 *   카테고리별 도넛 차트 및 점유율 바를 제공합니다.
 */
export const MonthlyView: React.FC<MonthlyViewProps> = ({
  selectedYear,
  selectedMonth,
  trendSummaries,
  activeSummary,
  customTags = [],
  onSelectYearMonth,
  onOpenTxModal,
  onOpenExportPdfModal,
}) => {
  const [showAllTable, setShowAllTable] = useState(false);

  // 막대 그래프 상단 천장값(Ceiling): 6개월 중 최대 지출액을 기준으로 비율을 계산하되,
  // 지출이 모두 0원일 때 0으로 나누기(`0 / 0 = NaN`)를 막기 위해 최소 바닥값 `100_000`원을 보장합니다.
  const ceiling = Math.max(...trendSummaries.map((s) => s.totalExpense), 100_000);
  const currentIdx = trendSummaries.findIndex(
    (s) => s.year === selectedYear && s.month === selectedMonth
  );
  // 6개월 시계열 배열에서 바로 앞 인덱스(`currentIdx - 1`)를 전월 데이터로 참조합니다.
  const prevSummary = currentIdx > 0 ? trendSummaries[currentIdx - 1] : null;

  // 미니 도넛 SVG 원호 계산: 반지름 r=38 기준 전체 원둘레(2πr ≈ 238.76) 중
  // 1위 카테고리 점유율(pct%)만큼 채워지도록 `strokeDashoffset`을 역산합니다.
  const topCategory = activeSummary.categoryBreakdown[0];
  const miniCircumference = 2 * Math.PI * 38; // ~238.76
  const miniOffset = topCategory
    ? miniCircumference * (1 - topCategory.pct / 100)
    : miniCircumference;

  return (
    <div className="w-full px-4 py-3 space-y-3">
      {/* Card 1: Monthly Bar Chart */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 shadow-xs border border-[#eaedff] dark:border-slate-800">
        <div className="flex items-center justify-between mb-2">
          <span className="text-base font-bold text-[#0f172a] dark:text-slate-100 flex items-center gap-1.5">
            <span className="material-symbols-outlined text-[#059669] dark:text-emerald-400 text-[20px]">
              bar_chart
            </span>
            월별 지출 추이
          </span>
          <div className="flex items-center gap-1.5">
            {onOpenExportPdfModal && (
              <button
                type="button"
                onClick={onOpenExportPdfModal}
                className="px-2.5 py-1 rounded-full text-xs font-semibold text-[#0f172a] dark:text-slate-200 bg-[#f2f3ff] dark:bg-slate-800 hover:bg-[#eaedff] dark:hover:bg-slate-700 border border-[#dae2fd] dark:border-slate-700 flex items-center gap-1 transition-all active:scale-95"
              >
                <FileText className="w-3.5 h-3.5 text-[#059669] dark:text-emerald-400" />
                <span>PDF</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowAllTable((v) => !v)}
              className="px-2.5 py-1 rounded-full text-xs font-semibold text-[#059669] dark:text-emerald-300 bg-[#a7f3d0]/40 dark:bg-emerald-950/60 hover:bg-[#a7f3d0]/70 dark:hover:bg-emerald-950/90 border border-[#059669]/20 dark:border-emerald-700/40 flex items-center gap-1 transition-all active:scale-95"
            >
              <span className="material-symbols-outlined text-[14px]">view_list</span>
              <span>{showAllTable ? '차트보기' : '전체보기'}</span>
            </button>
          </div>
        </div>

        <div className="h-44 flex items-end justify-between pt-6 px-1 gap-2 border-b border-[#eaedff] dark:border-slate-800 pb-2">
          {trendSummaries.map((m) => {
            const isSelected = m.year === selectedYear && m.month === selectedMonth;
            const heightPct = Math.max(8, Math.round((m.totalExpense / ceiling) * 100));
            const manText = `${Math.round(m.totalExpense / 10000)}만`;
            return (
              <button
                key={`${m.year}-${m.month}`}
                type="button"
                onClick={() => onSelectYearMonth(m.year, m.month)}
                className="flex-1 flex flex-col items-center justify-end h-full cursor-pointer transition-all active:scale-95"
              >
                <span
                  className={`text-[10px] mb-1 tabular-nums ${
                    isSelected
                      ? 'text-[#059669] dark:text-emerald-400 font-bold'
                      : 'text-[#64748b] dark:text-slate-400'
                  }`}
                >
                  {manText}
                </span>
                <div className="w-full flex items-end justify-center h-28">
                  <div
                    className={`w-full max-w-[32px] rounded-t-lg transition-all duration-500 ${
                      isSelected
                        ? 'bg-[#059669] shadow-sm ring-2 ring-[#a7f3d0] dark:ring-emerald-700 ring-offset-1 dark:ring-offset-slate-900'
                        : 'bg-[#dae2fd] dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600'
                    }`}
                    style={{ height: `${heightPct}%` }}
                  />
                </div>
                <span
                  className={`text-[11px] mt-1.5 tabular-nums ${
                    isSelected
                      ? 'text-[#059669] dark:text-emerald-400 font-bold'
                      : 'text-[#64748b] dark:text-slate-400 font-medium'
                  }`}
                >
                  {m.month}월
                </span>
              </button>
            );
          })}
        </div>

        <div className="pt-2.5 flex items-center justify-between text-xs">
          <span className="text-[#475569] dark:text-slate-400 font-medium">
            {prevSummary ? `${prevSummary.month}월 대비` : '전월 비교'}
          </span>
          {prevSummary ? (
            (() => {
              const diff = prevSummary.totalExpense - activeSummary.totalExpense;
              const saved = diff >= 0;
              return (
                <span
                  className={`font-bold flex items-center gap-0.5 tabular-nums ${
                    saved
                      ? 'text-[#059669] dark:text-emerald-400'
                      : 'text-[#e11d48] dark:text-rose-400'
                  }`}
                >
                  <span className="material-symbols-outlined text-[15px]">
                    {saved ? 'trending_down' : 'trending_up'}
                  </span>
                  <span>
                    {formatKrw(Math.abs(diff))}원 {saved ? '절약' : '초과 지출'}
                  </span>
                </span>
              );
            })()
          ) : (
            <span className="text-[#64748b] dark:text-slate-400 font-semibold">기준월</span>
          )}
        </div>
      </div>

      {/* Accordion Table */}
      {showAllTable && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 shadow-xs border border-[#eaedff] dark:border-slate-800 space-y-2.5">
          <div className="flex items-center justify-between pb-1.5 border-b border-[#eaedff] dark:border-slate-800">
            <span className="text-xs font-bold text-[#0f172a] dark:text-slate-100">
              월별 전체 지출 내역 요약
            </span>
            <span className="text-[11px] text-[#64748b] dark:text-slate-400">최근 6개월</span>
          </div>
          <div className="divide-y divide-[#eaedff] dark:divide-slate-800 text-xs">
            {[...trendSummaries].reverse().map((m) => {
              const isCur = m.year === selectedYear && m.month === selectedMonth;
              const topCatName = m.categoryBreakdown[0]?.category ?? '-';
              return (
                <div
                  key={`row-${m.year}-${m.month}`}
                  onClick={() => onSelectYearMonth(m.year, m.month)}
                  className={`py-2 flex items-center justify-between cursor-pointer hover:bg-[#eaedff]/50 dark:hover:bg-slate-800/60 px-2 rounded-lg ${
                    isCur ? 'bg-[#a7f3d0]/20 dark:bg-emerald-950/50 font-bold' : ''
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span
                      className={`w-2 h-2 rounded-full ${
                        isCur ? 'bg-[#059669]' : 'bg-[#cbd5e1] dark:bg-slate-600'
                      }`}
                    />
                    <span className="text-[#0f172a] dark:text-slate-100">
                      {m.year}년 {m.month}월
                    </span>
                  </div>
                  <div className="text-right tabular-nums">
                    <span className="text-[#0f172a] dark:text-slate-100 font-semibold">
                      {formatKrw(m.totalExpense)}원
                    </span>
                    <span className="text-[10px] text-[#64748b] dark:text-slate-400 block">
                      1위 {topCatName}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Card 2: Category Breakdown & Mini Donut */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 shadow-xs border border-[#eaedff] dark:border-slate-800 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <span className="text-base font-bold text-[#0f172a] dark:text-slate-100 block">
              {activeSummary.month}월 주요 카테고리 점유율
            </span>
            <span className="text-xs text-[#64748b] dark:text-slate-400">
              총 지출 및 카테고리 구성비
            </span>
          </div>
          <span className="text-base font-bold text-[#e11d48] dark:text-rose-400 tabular-nums">
            총 {formatKrw(activeSummary.totalExpense)}원
          </span>
        </div>

        {activeSummary.categoryBreakdown.length === 0 ? (
          <div className="py-6 text-center text-xs text-[#64748b] dark:text-slate-400">
            표시할 지출 내역이 없습니다.
          </div>
        ) : (
          <>
            <div className="flex items-center justify-center gap-4 py-2 bg-[#f2f3ff] dark:bg-slate-800/70 rounded-xl p-3">
              <div className="relative w-24 h-24 flex items-center justify-center flex-shrink-0">
                <svg className="w-full h-full -rotate-90 transform" viewBox="0 0 100 100">
                  <circle
                    cx="50"
                    cy="50"
                    fill="transparent"
                    r="38"
                    className="stroke-[#dae2fd] dark:stroke-slate-700"
                    strokeWidth="10"
                  />
                  <circle
                    className="transition-all duration-700"
                    cx="50"
                    cy="50"
                    fill="transparent"
                    r="38"
                    stroke="#059669"
                    strokeDasharray={miniCircumference.toFixed(1)}
                    strokeDashoffset={miniOffset.toFixed(1)}
                    strokeLinecap="round"
                    strokeWidth="10"
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-1">
                  <span className="text-[10px] text-[#64748b] dark:text-slate-400 truncate max-w-[70px]">
                    1위 {topCategory.category}
                  </span>
                  <span className="text-xs font-bold text-[#059669] dark:text-emerald-400 tabular-nums">
                    {topCategory.pct}%
                  </span>
                </div>
              </div>

              <div className="flex-1 flex flex-col justify-center space-y-1 text-xs">
                {activeSummary.categoryBreakdown.slice(0, 4).map((item) => (
                  <div key={item.category} className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <span
                        className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                        style={{ backgroundColor: item.color }}
                      />
                      <span className="text-[#0f172a] dark:text-slate-200">{item.category}</span>
                    </span>
                    <span className="font-bold text-[#0f172a] dark:text-slate-100 tabular-nums">
                      {item.pct}%
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2.5 pt-1">
              {activeSummary.categoryBreakdown.map((item) => (
                <div key={item.category}>
                  <div className="flex justify-between text-xs font-semibold mb-1">
                    <span className="text-[#0f172a] dark:text-slate-200">{item.category}</span>
                    <span className="text-[#059669] dark:text-emerald-400 font-bold tabular-nums">
                      {item.pct}% ({formatKrw(item.amount)}원)
                    </span>
                  </div>
                  <div className="w-full bg-[#eaedff] dark:bg-slate-800 rounded-full h-2 overflow-hidden">
                    <div
                      className="h-2 rounded-full transition-all duration-500"
                      style={{
                        width: `${Math.max(item.pct, 3)}%`,
                        backgroundColor: item.color,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Selected Month Transactions (tap to edit category & recalculate both screens) */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 shadow-xs border border-[#eaedff] dark:border-slate-800">
        <div className="flex items-center justify-between mb-2">
          <span className="text-sm font-bold text-[#0f172a] dark:text-slate-100">
            {activeSummary.month}월 상세 거래 내역
          </span>
          <span className="text-[11px] text-[#64748b] dark:text-slate-400">
            누르면 카테고리 수정
          </span>
        </div>
        <div className="divide-y divide-[#eaedff] dark:divide-slate-800">
          {activeSummary.transactions.length === 0 ? (
            <div className="py-4 text-center text-xs text-[#64748b] dark:text-slate-400">
              해당 월의 거래 내역이 없습니다.
            </div>
          ) : (
            activeSummary.transactions.map((tx) => {
              const { md, hm } = formatMonthDayTime(tx.timestampMillis);
              const isIncome = tx.type === 'INCOME';
              return (
                <div
                  key={tx.id}
                  onClick={() => onOpenTxModal(tx)}
                  className="flex items-center justify-between py-2 cursor-pointer hover:bg-[#eaedff]/60 dark:hover:bg-slate-800/70 rounded-xl px-1.5 -mx-1.5 transition-colors"
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <div className="w-8 h-8 rounded-lg bg-[#eaedff] dark:bg-slate-800 flex items-center justify-center flex-shrink-0">
                      <CategoryIconSvg category={tx.category} customTags={customTags} />
                    </div>
                    <div className="flex flex-col min-w-0 flex-1">
                      <span className="text-xs font-bold text-[#0f172a] dark:text-slate-100 truncate">
                        {tx.title}
                      </span>
                      <span className="text-[11px] text-[#475569] dark:text-slate-400 tabular-nums">
                        {md} {hm} · {tx.category}
                      </span>
                    </div>
                  </div>
                  <span
                    className={`text-xs font-bold tabular-nums ml-2 ${
                      isIncome
                        ? 'text-[#059669] dark:text-emerald-400'
                        : 'text-[#e11d48] dark:text-rose-400'
                    }`}
                  >
                    {isIncome ? '+' : '-'}
                    {formatKrw(tx.amount)}원
                  </span>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

/* ==================== MODALS ==================== */

interface TxDetailModalProps {
  transaction: LedgerTransaction;
  allCategories?: TransactionCategory[];
  customTags?: CustomCategoryTag[];
  addedTagEvent?: { name: string; seq: number } | null;
  onOpenAddTagModal?: () => void;
  onDeleteCustomTag?: (tagName: string) => void;
  getTagUsageCount?: (tagName: string) => number;
  onAttemptDeleteDefaultTag?: (tagName: string) => void;
  onOpenSplitModal?: (
    tx: LedgerTransaction,
    currentAmount: number,
    currentTitle: string,
    currentCategory: TransactionCategory
  ) => void;
  onRestoreMerged?: (txId: string) => void;
  isAutoRegisteredRule?: boolean;
  onToggleAutoRegister?: (
    tx: LedgerTransaction,
    enabled: boolean,
    currentTitle: string,
    currentAmount: number,
    currentCategory: TransactionCategory
  ) => void;
  onSave: (
    id: string,
    title: string,
    amount: number,
    category: TransactionCategory,
    memo: string,
    rememberMapping?: boolean
  ) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}

/**
 * [보조 모달 1: TxDetailModal — 기존 거래 상세 조회 및 수정/삭제/세분화 모달]
 * - 이미 원장에 저장된 거래의 이름, 금액, 카테고리, 메모를 편집하거나 삭제합니다.
 * - 이름을 바꿀 때 작은 "다음에도 기억" 버튼을 켜 두면 이후 동일 거래처가 감지될 때 자동 치환됩니다.
 */
export const TxDetailModal: React.FC<TxDetailModalProps> = ({
  transaction,
  allCategories = ALL_CATEGORIES,
  customTags = [],
  addedTagEvent,
  onOpenAddTagModal,
  onDeleteCustomTag,
  getTagUsageCount,
  onAttemptDeleteDefaultTag,
  onOpenSplitModal,
  onRestoreMerged,
  isAutoRegisteredRule = false,
  onToggleAutoRegister,
  onSave,
  onDelete,
  onClose,
}) => {
  const [titleInput, setTitleInput] = useState<string>(transaction.title);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [rememberMapping, setRememberMapping] = useState(false);
  const [amount, setAmount] = useState<number>(transaction.amount);
  const [showAmountKeypad, setShowAmountKeypad] = useState(false);
  const [category, setCategory] = useState<TransactionCategory>(transaction.category);
  const [memo, setMemo] = useState(transaction.memo ?? '');
  // 모달이 마운트될 때 이미 존재하던 과거 `addedTagEvent.seq`를 재처리하지 않도록
  // 초기값으로 현재 `seq`를 기록해 두는 시퀀스 가드입니다.
  const handledTagSeqRef = useRef<number>(addedTagEvent?.seq ?? 0);

  useEffect(() => {
    if (addedTagEvent && addedTagEvent.seq > handledTagSeqRef.current) {
      handledTagSeqRef.current = addedTagEvent.seq;
      setCategory(addedTagEvent.name);
    }
  }, [addedTagEvent]);

  // 현재 선택 중이던 커스텀 태그가 방금 삭제되어 `allCategories` 목록에서 사라진 경우,
  // 존재하지 않는 고아 카테고리를 저장하지 않도록 안전 폴백('기타')으로 자동 전환합니다.
  useEffect(() => {
    if (!allCategories.includes(category)) {
      setCategory('기타');
    }
  }, [allCategories, category]);

  const isIncome = transaction.type === 'INCOME';
  const currentAmount = amount;
  // 사용자가 제목을 전부 지운 채 저장하더라도 빈 문자열이 저장되지 않고 기존 제목을 유지합니다.
  const resolvedTitle = titleInput.trim() || transaction.title;
  const d = new Date(transaction.timestampMillis);
  const dtStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(
    d.getMinutes()
  ).padStart(2, '0')}`;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[400px] max-h-[90vh] flex flex-col bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-[#eaedff] dark:border-slate-800 p-5"
      >
        <div className="flex items-center justify-between pb-2.5 border-b border-[#eaedff] dark:border-slate-800 flex-shrink-0">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-[#059669] dark:text-emerald-400 flex items-center justify-center">
              <CategoryIconSvg category={category} customTags={customTags} />
            </div>
            <span className="text-base font-bold text-[#0f172a] dark:text-slate-100">
              지출 상세 &amp; 카테고리 수정
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full flex items-center justify-center text-[#64748b] dark:text-slate-400 hover:bg-[#eaedff] dark:hover:bg-slate-800"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        <div className="py-3.5 space-y-3 overflow-y-auto">
          <div className="bg-[#f2f3ff] dark:bg-slate-800/70 rounded-2xl p-3.5 text-center">
            {isEditingTitle ? (
              <div className="mb-1 flex items-center justify-center">
                <input
                  type="text"
                  autoFocus
                  maxLength={50}
                  value={titleInput}
                  onChange={(e) => setTitleInput(e.target.value)}
                  onBlur={() => {
                    if (!titleInput.trim()) setTitleInput(transaction.title);
                    setIsEditingTitle(false);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === 'Escape') {
                      if (!titleInput.trim()) setTitleInput(transaction.title);
                      setIsEditingTitle(false);
                    }
                  }}
                  className="w-56 text-center font-bold text-base text-[#0f172a] dark:text-slate-100 bg-white dark:bg-slate-900 border border-[#059669]/40 rounded-lg px-2 py-0.5 focus:outline-none focus:ring-2 focus:ring-[#059669]/50"
                />
              </div>
            ) : (
              <span
                onClick={() => setIsEditingTitle(true)}
                title="터치하여 내역 이름 수정"
                className="font-bold text-base text-[#0f172a] dark:text-slate-100 inline-block px-2 py-0.5 rounded-lg cursor-text hover:bg-white/70 dark:hover:bg-slate-700/60 transition-colors"
              >
                {resolvedTitle}
              </span>
            )}
            {(isEditingTitle ||
              resolvedTitle.trim() !== transaction.title.trim()) && (
              <div className="mt-1 flex items-center justify-center">
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setRememberMapping((v) => !v)}
                  aria-pressed={rememberMapping}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border transition-colors ${
                    rememberMapping
                      ? 'bg-[#059669] border-[#059669] text-white shadow-2xs'
                      : 'bg-white dark:bg-slate-900 border-[#dae2fd] dark:border-slate-700 text-[#64748b] dark:text-slate-300 hover:border-[#059669]'
                  }`}
                >
                  <BookmarkCheck className="w-2.5 h-2.5" />
                  <span>다음에도 기억</span>
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={() => setShowAmountKeypad(true)}
              title="터치하여 금액 수정"
              className={`text-2xl font-bold tracking-tight block mx-auto mt-1 px-3 py-0.5 rounded-xl tabular-nums hover:bg-white/70 dark:hover:bg-slate-700/60 transition-colors ${
                isIncome
                  ? 'text-[#059669] dark:text-emerald-400'
                  : 'text-[#e11d48] dark:text-rose-400'
              }`}
            >
              {isIncome ? '+' : '-'}
              {formatKrw(currentAmount)}원
            </button>
            <div className="flex items-center justify-center gap-2 mt-1.5 text-xs text-[#64748b] dark:text-slate-400 tabular-nums">
              <span>{dtStr}</span>
              <span>·</span>
              <span className="font-medium text-[#475569] dark:text-slate-300">{category}</span>
            </div>

            {(() => {
              const mergedCount = transaction.mergedOriginals?.length ?? 0;
              const isMergedTx = mergedCount >= 2;
              if (isMergedTx && onRestoreMerged) {
                return (
                  <div className="mt-2.5 flex flex-col items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onRestoreMerged(transaction.id)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-amber-50 dark:bg-amber-950/60 border border-amber-300/80 dark:border-amber-700/70 text-amber-800 dark:text-amber-300 text-xs font-bold hover:bg-amber-100 dark:hover:bg-amber-900/60 transition-colors shadow-2xs"
                    >
                      <Split className="w-3.5 h-3.5" strokeWidth={2.2} />
                      <span>결제 내역 세분화 (합친 {mergedCount}건 원복)</span>
                    </button>
                    <span className="text-[10px] text-[#64748b] dark:text-slate-400">
                      누르면 하나로 합치기 전 {mergedCount}건의 내역으로 되돌아갑니다
                    </span>
                  </div>
                );
              }
              if (onOpenSplitModal && currentAmount > 0) {
                return (
                  <button
                    type="button"
                    onClick={() => onOpenSplitModal(transaction, currentAmount, resolvedTitle, category)}
                    className="mt-2.5 inline-flex items-center gap-1 px-3 py-1 rounded-full bg-white dark:bg-slate-900 border border-[#dae2fd] dark:border-slate-700 text-[#059669] dark:text-emerald-400 text-[11px] font-bold hover:bg-[#eaedff] dark:hover:bg-slate-800 transition-colors shadow-2xs"
                  >
                    <Split className="w-3 h-3" strokeWidth={2.2} />
                    <span>결제 내역 세분화 (금액 나누기)</span>
                  </button>
                );
              }
              return null;
            })()}

            {onToggleAutoRegister && currentAmount > 0 && (
              <div className="mt-2 flex items-center justify-center">
                <button
                  type="button"
                  onClick={() =>
                    onToggleAutoRegister(
                      transaction,
                      !isAutoRegisteredRule,
                      resolvedTitle,
                      currentAmount,
                      category
                    )
                  }
                  aria-pressed={isAutoRegisteredRule}
                  className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-[11px] font-bold border transition-colors ${
                    isAutoRegisteredRule
                      ? 'bg-indigo-600 border-indigo-600 text-white shadow-2xs'
                      : 'bg-white dark:bg-slate-900 border-[#dae2fd] dark:border-slate-700 text-[#475569] dark:text-slate-300 hover:border-indigo-400'
                  }`}
                >
                  <Repeat className="w-3 h-3" />
                  <span>
                    {isAutoRegisteredRule
                      ? '고정결제 자동 등록 중'
                      : '같은 결제 감지 시 다음부터 자동 등록'}
                  </span>
                </button>
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <span className="block text-xs font-bold text-[#0f172a] dark:text-slate-100">
              카테고리 변경
            </span>
            <CategoryTagChips
              categories={allCategories}
              selectedCategory={category}
              customTags={customTags}
              onSelect={setCategory}
              onOpenAddTagModal={onOpenAddTagModal}
              onDeleteCustomTag={onDeleteCustomTag}
              getTagUsageCount={getTagUsageCount}
              onAttemptDeleteDefaultTag={onAttemptDeleteDefaultTag}
            />
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-bold text-[#0f172a] dark:text-slate-100 flex items-center gap-1">
              <span className="material-symbols-outlined text-[15px] text-[#059669] dark:text-emerald-400">
                edit_note
              </span>
              지출 메모
            </label>
            <textarea
              rows={2}
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              placeholder="예: 직장 동료 점심 더치페이"
              className="w-full px-3 py-2 rounded-xl border border-[#dae2fd] dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-[#0f172a] dark:text-slate-100 placeholder:text-[#64748b] dark:placeholder:text-slate-500 focus:outline-none focus:border-[#059669] resize-none"
            />
          </div>
        </div>

        <div className="flex items-center gap-2 pt-2 border-t border-[#eaedff] dark:border-slate-800">
          <button
            type="button"
            onClick={() => onDelete(transaction.id)}
            className="px-3 py-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/60 text-[#e11d48] dark:text-rose-300 font-bold text-xs hover:bg-rose-100 dark:hover:bg-rose-950"
          >
            삭제
          </button>
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-2.5 rounded-xl bg-[#eaedff] dark:bg-slate-800 text-[#475569] dark:text-slate-300 font-bold text-xs hover:bg-[#dae2fd] dark:hover:bg-slate-700"
          >
            닫기
          </button>
          <button
            type="button"
            onClick={() =>
              onSave(
                transaction.id,
                resolvedTitle,
                currentAmount,
                category,
                memo.trim(),
                rememberMapping
              )
            }
            className="flex-[2] py-2.5 rounded-xl bg-[#059669] text-white font-bold text-xs hover:bg-[#047857] shadow-md flex items-center justify-center gap-1"
          >
            <span className="material-symbols-outlined text-[16px]">check</span>
            <span>저장</span>
          </button>
        </div>
      </div>

      {showAmountKeypad && (
        <AmountKeypadSheet
          title={`${resolvedTitle} 금액 수정`}
          initialAmount={currentAmount}
          accent={isIncome ? 'income' : 'expense'}
          onConfirm={(val) => {
            setAmount(val);
            setShowAmountKeypad(false);
          }}
          onClose={() => setShowAmountKeypad(false)}
        />
      )}
    </div>
  );
};

interface MonthPickerModalProps {
  year: number;
  month: number;
  onApply: (year: number, month: number) => void;
  onClose: () => void;
}

/**
 * [보조 모달 2: MonthPickerModal — 연/월 빠른 이동 피커]
 * - 임시 상태(`tempYear`, `tempMonth`)를 두어 사용자가 연도를 넘기다가 '취소/닫기'를 누르더라도
 *   전역 `selectedYear`/`selectedMonth`가 오염되지 않고 '선택 완료' 시점에만 일괄 커밋합니다.
 */
export const MonthPickerModal: React.FC<MonthPickerModalProps> = ({
  year,
  month,
  onApply,
  onClose,
}) => {
  const [tempYear, setTempYear] = useState(year);
  const [tempMonth, setTempMonth] = useState(month);

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[440px] bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl shadow-2xl border border-[#eaedff] dark:border-slate-800 p-5"
      >
        <div className="flex items-center justify-between pb-3 border-b border-[#eaedff] dark:border-slate-800">
          <span className="text-base font-bold text-[#0f172a] dark:text-slate-100 flex items-center gap-1.5">
            <span className="material-symbols-outlined text-[#059669] dark:text-emerald-400 text-[20px]">
              calendar_month
            </span>
            조회 월 선택
          </span>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full flex items-center justify-center text-[#64748b] dark:text-slate-400 hover:bg-[#eaedff] dark:hover:bg-slate-800"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        <div className="flex items-center justify-center gap-4 my-3.5 py-1 bg-[#f2f3ff] dark:bg-slate-800 rounded-xl">
          <button
            type="button"
            onClick={() => setTempYear((y) => y - 1)}
            className="w-8 h-8 flex items-center justify-center rounded-full text-[#0f172a] dark:text-slate-200 hover:bg-[#eaedff] dark:hover:bg-slate-700"
          >
            <span className="material-symbols-outlined text-[18px]">chevron_left</span>
          </button>
          <span className="font-bold text-base text-[#0f172a] dark:text-slate-100 tabular-nums">
            {tempYear}년
          </span>
          <button
            type="button"
            onClick={() => setTempYear((y) => y + 1)}
            className="w-8 h-8 flex items-center justify-center rounded-full text-[#0f172a] dark:text-slate-200 hover:bg-[#eaedff] dark:hover:bg-slate-700"
          >
            <span className="material-symbols-outlined text-[18px]">chevron_right</span>
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2 my-2">
          {Array.from({ length: 12 }).map((_, i) => {
            const m = i + 1;
            const active = m === tempMonth;
            return (
              <button
                key={m}
                type="button"
                onClick={() => setTempMonth(m)}
                className={`py-3 rounded-xl text-center text-xs transition-all ${
                  active
                    ? 'bg-[#059669] text-white font-bold shadow-xs'
                    : 'bg-[#f2f3ff] dark:bg-slate-800 text-[#0f172a] dark:text-slate-200 hover:bg-[#dae2fd] dark:hover:bg-slate-700 font-medium'
                }`}
              >
                {m}월
              </button>
            );
          })}
        </div>

        <div className="pt-3">
          <button
            type="button"
            onClick={() => onApply(tempYear, tempMonth)}
            className="w-full py-2.5 rounded-xl bg-[#059669] text-white font-bold text-sm hover:bg-[#047857] shadow-md"
          >
            선택 완료
          </button>
        </div>
      </div>
    </div>
  );
};

interface QuickEditBudgetModalProps {
  budget: number;
  totalExpense: number;
  month?: number;
  onSave: (newBudget: number) => void;
  onClose: () => void;
}

/**
 * [보조 모달 3: QuickEditBudgetModal — 월 목표 예산 빠른 설정 모달]
 * - 현재 지출 대비 예산 게이지(프로그레스 바)를 함께 표시하여 예산을 늘리거나 줄일 때
 *   사용률(%)과 여유 예산이 얼마나 달라지는지 즉각 체감할 수 있습니다.
 */
export const QuickEditBudgetModal: React.FC<QuickEditBudgetModalProps> = ({
  budget,
  totalExpense,
  month,
  onSave,
  onClose,
}) => {
  const [budgetAmount, setBudgetAmount] = useState<number>(budget);
  const [showAmountKeypad, setShowAmountKeypad] = useState(false);

  const prevPct = budget > 0 ? Math.round((totalExpense / budget) * 100) : totalExpense > 0 ? 100 : 0;
  const nextPct =
    budgetAmount > 0 ? Math.round((totalExpense / budgetAmount) * 100) : totalExpense > 0 ? 100 : 0;
  const prevFillWidth =
    budget > 0 ? Math.min(100, (totalExpense / budget) * 100) : totalExpense > 0 ? 100 : 0;
  const nextFillWidth =
    budgetAmount > 0
      ? Math.min(100, (totalExpense / budgetAmount) * 100)
      : totalExpense > 0
        ? 100
        : 0;
  const budgetDiff = budgetAmount - budget;
  const remainingNext = budgetAmount - totalExpense;
  const isOver = budgetAmount > 0 ? totalExpense > budgetAmount : totalExpense > 0;
  const barColorClass = isOver
    ? 'bg-gradient-to-r from-[#e11d48] to-rose-400'
    : nextPct >= 80
      ? 'bg-gradient-to-r from-amber-500 to-amber-400'
      : 'bg-gradient-to-r from-[#059669] to-emerald-400';

  const adjustBudget = (delta: number) => {
    setBudgetAmount((prev) => Math.max(0, prev + delta));
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[400px] bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-[#eaedff] dark:border-slate-800 p-5"
      >
        <div className="flex items-center justify-between pb-3 border-b border-[#eaedff] dark:border-slate-800">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-[#059669] dark:text-emerald-400 flex items-center justify-center">
              <span className="material-symbols-outlined text-[18px]">savings</span>
            </div>
            <span className="text-base font-bold text-[#0f172a] dark:text-slate-100">
              {month ? `${month}월 목표 예산 설정` : '이번 달 목표 예산 설정'}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full flex items-center justify-center text-[#64748b] dark:text-slate-400 hover:bg-[#eaedff] dark:hover:bg-slate-800"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        <div className="py-4 space-y-3.5">
          {/* 현재 게이지 & 예산 변경 미리보기 프로그레스 바 */}
          <div className="rounded-2xl bg-[#f2f3ff]/80 dark:bg-slate-800/75 border border-[#eaedff] dark:border-slate-700 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#0f172a] dark:text-slate-100">
                현재 지출 대비 예산 게이지
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-bold tabular-nums ${
                  isOver
                    ? 'bg-rose-100 dark:bg-rose-950/70 text-[#e11d48] dark:text-rose-300'
                    : nextPct >= 80
                      ? 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300'
                      : 'bg-emerald-100 dark:bg-emerald-950/70 text-[#059669] dark:text-emerald-300'
                }`}
              >
                {budgetDiff !== 0 ? `${prevPct}% → ${nextPct}%` : `${nextPct}% 사용`}
              </span>
            </div>

            {/* 프로그레스 바 트랙 */}
            <div
              role="progressbar"
              aria-valuenow={nextPct}
              aria-valuemin={0}
              aria-valuemax={100}
              className="relative h-4 w-full rounded-full bg-white dark:bg-slate-900 border border-[#dae2fd] dark:border-slate-700 overflow-hidden"
            >
              <div
                className={`h-full rounded-full transition-all duration-300 ${barColorClass}`}
                style={{ width: `${nextFillWidth}%` }}
              />
              {budgetDiff !== 0 && budget > 0 && (
                <div
                  title={`기존 예산 사용률 (${prevPct}%)`}
                  className="absolute top-0 bottom-0 w-0.5 bg-[#0f172a]/60 dark:bg-white/70"
                  style={{ left: `calc(${Math.min(99, prevFillWidth)}% - 1px)` }}
                />
              )}
            </div>

            <div className="flex items-center justify-between text-[11px] text-[#475569] dark:text-slate-300 tabular-nums">
              <span>지출 {formatKrw(totalExpense)}원</span>
              <span className="font-bold text-[#0f172a] dark:text-slate-100">
                목표 {formatKrw(budgetAmount)}원
              </span>
            </div>

            <div className="pt-2 border-t border-[#eaedff] dark:border-slate-700/70 flex items-center justify-between gap-2 text-[11px]">
              <span className="text-[#64748b] dark:text-slate-400">
                남은 여유 예산:{' '}
                <strong
                  className={
                    remainingNext >= 0
                      ? 'text-[#059669] dark:text-emerald-400'
                      : 'text-[#e11d48] dark:text-rose-400'
                  }
                >
                  {remainingNext >= 0
                    ? `${formatKrw(remainingNext)}원`
                    : `${formatKrw(Math.abs(remainingNext))}원 초과`}
                </strong>
              </span>

              {budgetDiff !== 0 && (
                <span
                  className={`font-bold tabular-nums px-2 py-0.5 rounded-md ${
                    budgetDiff > 0
                      ? 'bg-emerald-50 dark:bg-emerald-950/60 text-[#059669] dark:text-emerald-300'
                      : 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                  }`}
                >
                  {budgetDiff > 0
                    ? `+${formatKrw(budgetDiff)}원 늘어남`
                    : `-${formatKrw(Math.abs(budgetDiff))}원 줄어듦`}
                </span>
              )}
            </div>
          </div>

          <div>
            <span className="block text-xs font-bold text-[#0f172a] dark:text-slate-100 mb-1.5">
              목표 예산 금액
            </span>
            <button
              type="button"
              onClick={() => setShowAmountKeypad(true)}
              aria-label="목표 예산 금액 수정"
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#dae2fd] dark:border-slate-700 bg-[#f2f3ff]/70 dark:bg-slate-800 flex items-center justify-between hover:border-[#059669] transition-colors"
            >
              <span className="material-symbols-outlined text-[16px] text-[#64748b] dark:text-slate-400">
                dialpad
              </span>
              <span className="text-lg font-bold text-[#0f172a] dark:text-slate-100 tabular-nums text-right">
                {formatKrw(budgetAmount)}
                <span className="text-xs font-bold text-[#64748b] dark:text-slate-400 ml-1">
                  원
                </span>
              </span>
            </button>

            {/* 바로 늘리고 줄이며 게이지 변화를 확인하는 빠른 조정 버튼 */}
            <div className="grid grid-cols-4 gap-1.5 mt-2">
              {[
                { label: '-10만', delta: -100_000 },
                { label: '-5만', delta: -50_000 },
                { label: '+5만', delta: 50_000 },
                { label: '+10만', delta: 100_000 },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => adjustBudget(preset.delta)}
                  className={`py-2 rounded-xl text-xs font-bold border transition-colors ${
                    preset.delta < 0
                      ? 'bg-white dark:bg-slate-800 border-[#dae2fd] dark:border-slate-700 text-[#64748b] dark:text-slate-300 hover:border-rose-300'
                      : 'bg-emerald-50/70 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/60 text-[#059669] dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 pt-2 border-t border-[#eaedff] dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-2.5 rounded-xl bg-[#eaedff] dark:bg-slate-800 text-[#475569] dark:text-slate-300 font-bold text-xs hover:bg-[#dae2fd] dark:hover:bg-slate-700 active:scale-95 transition-all"
          >
            취소
          </button>
          <button
            type="button"
            onClick={() => onSave(budgetAmount)}
            className="flex-[2] py-2.5 rounded-xl bg-[#059669] text-white font-bold text-xs hover:bg-[#047857] active:scale-95 transition-all shadow-md flex items-center justify-center gap-1"
          >
            <span className="material-symbols-outlined text-[16px]">check</span>
            <span>예산 저장</span>
          </button>
        </div>
      </div>

      {showAmountKeypad && (
        <AmountKeypadSheet
          title="이번 달 목표 예산"
          initialAmount={budgetAmount}
          presetMode="budget"
          accent="income"
          onConfirm={(val) => {
            setBudgetAmount(val);
            setShowAmountKeypad(false);
          }}
          onClose={() => setShowAmountKeypad(false)}
        />
      )}
    </div>
  );
};
