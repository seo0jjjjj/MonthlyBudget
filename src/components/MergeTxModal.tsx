/**
 * ============================================================================
 * [모달] 다중 선택 결제 내역 하나로 합치기 (MergeTxModal.tsx)
 * ============================================================================
 * 1. 이 모듈이 존재하는 이유:
 *    같은 자리에서 여러 번 나누어 결제했거나(예: 1차 식사 + 2차 추가 주문), 배달팁/메뉴가
 *    별도 승인된 내역 2건 이상을 드래그로 선택한 뒤 "하나의 결제"로 깔끔하게 통합할 수 있습니다.
 *
 * 2. 금액·카테고리·중복키 병합 설계:
 *    - 동일 방향(모두 지출 또는 모두 수입)이면 금액을 그대로 합산하고, 지출과 수입이 섞여
 *      있으면 순액(|지출 합 - 수입 합|)과 우세 방향을 기본값으로 제안합니다.
 *    - 통합 후에도 푸시/엑셀 중복 감지 이력이 유실되지 않도록 `App.tsx`가 원본 항목들의
 *      `dedupKey` / `mergedDedupKeys`를 모두 새 통합 항목의 `mergedDedupKeys`로 승계합니다.
 * ============================================================================
 */
import React, { useMemo, useState } from 'react';
import { GitMerge, X } from 'lucide-react';
import {
  CustomCategoryTag,
  LedgerTransaction,
  MergeTransactionsPayload,
  TransactionCategory,
  TransactionType,
} from '../types/ledger';
import { formatKrw } from '../utils/kakaoBankParser';
import { AmountKeypadSheet } from './AmountKeypadSheet';
import { CategoryTagChips } from './CategoryTagChips';

interface MergeTxModalProps {
  transactions: LedgerTransaction[];
  allCategories: TransactionCategory[];
  customTags: CustomCategoryTag[];
  onConfirmMerge: (ids: string[], payload: MergeTransactionsPayload) => void;
  onClose: () => void;
}

export const MergeTxModal: React.FC<MergeTxModalProps> = ({
  transactions,
  allCategories,
  customTags,
  onConfirmMerge,
  onClose,
}) => {
  const initialStats = useMemo(() => {
    const expenseSum = transactions
      .filter((t) => t.type === 'EXPENSE')
      .reduce((acc, t) => acc + t.amount, 0);
    const incomeSum = transactions
      .filter((t) => t.type === 'INCOME')
      .reduce((acc, t) => acc + t.amount, 0);
    const allSameType = transactions.every((t) => t.type === transactions[0]?.type);

    const defaultType: TransactionType = allSameType
      ? transactions[0]?.type ?? 'EXPENSE'
      : expenseSum >= incomeSum
        ? 'EXPENSE'
        : 'INCOME';

    const defaultAmount = allSameType
      ? expenseSum + incomeSum
      : Math.abs(expenseSum - incomeSum);

    const sortedByAmount = [...transactions].sort((a, b) => b.amount - a.amount);
    const topTx = sortedByAmount[0];
    const uniqueTitles = Array.from(new Set(transactions.map((t) => t.title.trim()).filter(Boolean)));
    const defaultTitle =
      uniqueTitles.length === 1
        ? uniqueTitles[0]
        : topTx
          ? `${topTx.title} 외 ${transactions.length - 1}건`
          : `통합 결제 ${transactions.length}건`;

    const defaultCategory: TransactionCategory =
      defaultType === 'INCOME'
        ? '급여/수입'
        : topTx && topTx.category !== '급여/수입'
          ? topTx.category
          : '기타';

    const newestTs = Math.max(...transactions.map((t) => t.timestampMillis));
    const summaryMemo = `합치기(${transactions.length}건): ${transactions
      .slice(0, 4)
      .map((t) => `${t.title} ${formatKrw(t.amount)}원`)
      .join(' + ')}${transactions.length > 4 ? ` 외 ${transactions.length - 4}건` : ''}`;

    return {
      defaultType,
      defaultAmount,
      defaultTitle,
      defaultCategory,
      newestTs,
      summaryMemo,
    };
  }, [transactions]);

  const [title, setTitle] = useState(initialStats.defaultTitle);
  const [txType, setTxType] = useState<TransactionType>(initialStats.defaultType);
  const [amount, setAmount] = useState<number>(initialStats.defaultAmount);
  const [category, setCategory] = useState<TransactionCategory>(initialStats.defaultCategory);
  const [memo, setMemo] = useState(initialStats.summaryMemo);
  const [showAmountKeypad, setShowAmountKeypad] = useState(false);

  const canSubmit = transactions.length >= 2 && title.trim().length > 0 && amount > 0;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[420px] max-h-[90vh] flex flex-col bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl shadow-2xl border border-[#eaedff] dark:border-slate-800 overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[#eaedff] dark:border-slate-800 flex items-center justify-between flex-shrink-0">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 flex items-center justify-center">
              <GitMerge className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[#0f172a] dark:text-slate-100">
                {transactions.length}건 하나로 합치기
              </h2>
              <p className="text-[11px] text-[#64748b] dark:text-slate-400">
                선택한 내역들을 단일 결제로 통합합니다
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="합치기 닫기"
            className="w-8 h-8 rounded-full flex items-center justify-center text-[#64748b] dark:text-slate-400 hover:bg-[#eaedff] dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 space-y-3.5 overflow-y-auto">
          {/* 합쳐질 항목 미리보기 */}
          <div className="rounded-2xl bg-[#f2f3ff] dark:bg-slate-800/70 border border-[#eaedff] dark:border-slate-700/70 p-3 space-y-1.5">
            <span className="text-[11px] font-bold text-[#475569] dark:text-slate-300 block">
              통합 대상 내역 ({transactions.length}건)
            </span>
            <div className="max-h-28 overflow-y-auto divide-y divide-[#eaedff] dark:divide-slate-700/60">
              {transactions.map((t) => (
                <div
                  key={t.id}
                  className="py-1 flex items-center justify-between gap-2 text-xs"
                >
                  <span className="truncate font-medium text-[#0f172a] dark:text-slate-200">
                    {t.title}
                  </span>
                  <span
                    className={`font-bold tabular-nums flex-shrink-0 ${
                      t.type === 'INCOME'
                        ? 'text-[#059669] dark:text-emerald-400'
                        : 'text-[#e11d48] dark:text-rose-400'
                    }`}
                  >
                    {t.type === 'INCOME' ? '+' : '-'}
                    {formatKrw(t.amount)}원
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* 구분 & 합산 금액 */}
          <div className="rounded-2xl bg-emerald-50/60 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-800/50 p-3.5 text-center space-y-2">
            <div className="inline-flex rounded-xl bg-white dark:bg-slate-900 p-0.5 border border-[#dae2fd] dark:border-slate-700">
              <button
                type="button"
                onClick={() => setTxType('EXPENSE')}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition-colors ${
                  txType === 'EXPENSE'
                    ? 'bg-[#e11d48] text-white'
                    : 'text-[#64748b] dark:text-slate-300'
                }`}
              >
                지출
              </button>
              <button
                type="button"
                onClick={() => {
                  setTxType('INCOME');
                  setCategory('급여/수입');
                }}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition-colors ${
                  txType === 'INCOME'
                    ? 'bg-[#059669] text-white'
                    : 'text-[#64748b] dark:text-slate-300'
                }`}
              >
                수입
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowAmountKeypad(true)}
              className={`block mx-auto text-2xl font-bold tabular-nums px-3 py-0.5 rounded-xl hover:bg-white/70 dark:hover:bg-slate-800 transition-colors ${
                txType === 'INCOME'
                  ? 'text-[#059669] dark:text-emerald-400'
                  : 'text-[#e11d48] dark:text-rose-400'
              }`}
            >
              {txType === 'INCOME' ? '+' : '-'}
              {formatKrw(amount)}원
            </button>
            <span className="text-[10px] text-[#64748b] dark:text-slate-400 block">
              합산 금액을 터치해 직접 조정할 수 있습니다
            </span>
          </div>

          {/* 통합 결제 이름 */}
          <div className="space-y-1">
            <label
              htmlFor="mergeTitleInput"
              className="text-xs font-bold text-[#0f172a] dark:text-slate-100 block"
            >
              통합 결제 이름
            </label>
            <input
              id="mergeTitleInput"
              type="text"
              maxLength={60}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="예: 회식 1차+2차 통합"
              className="w-full px-3 py-2 rounded-xl border border-[#dae2fd] dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-[#0f172a] dark:text-slate-100 focus:outline-none focus:border-[#059669]"
            />
          </div>

          {/* 카테고리 선택 */}
          <div className="space-y-1.5">
            <span className="text-xs font-bold text-[#0f172a] dark:text-slate-100 block">
              통합 카테고리
            </span>
            <CategoryTagChips
              categories={allCategories}
              selectedCategory={category}
              customTags={customTags}
              onSelect={setCategory}
            />
          </div>

          {/* 메모 */}
          <div className="space-y-1">
            <label
              htmlFor="mergeMemoInput"
              className="text-xs font-bold text-[#0f172a] dark:text-slate-100 block"
            >
              메모
            </label>
            <textarea
              id="mergeMemoInput"
              rows={2}
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-[#dae2fd] dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-[#0f172a] dark:text-slate-100 focus:outline-none focus:border-[#059669] resize-none"
            />
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-[#eaedff] dark:border-slate-800 flex items-center gap-2 flex-shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-2.5 rounded-xl bg-[#eaedff] dark:bg-slate-800 text-[#475569] dark:text-slate-300 text-xs font-bold"
          >
            취소
          </button>
          <button
            type="button"
            disabled={!canSubmit}
            onClick={() =>
              onConfirmMerge(
                transactions.map((t) => t.id),
                {
                  title: title.trim(),
                  amount,
                  type: txType,
                  category,
                  timestampMillis: initialStats.newestTs,
                  memo: memo.trim() || undefined,
                }
              )
            }
            className="flex-[2] py-2.5 rounded-xl bg-[#059669] hover:bg-[#047857] disabled:opacity-45 text-white text-xs font-bold inline-flex items-center justify-center shadow-sm"
          >
            <span>하나로 합치기</span>
          </button>
        </div>
      </div>

      {showAmountKeypad && (
        <AmountKeypadSheet
          title="합친 금액 수정"
          initialAmount={amount}
          accent={txType === 'INCOME' ? 'income' : 'expense'}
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
