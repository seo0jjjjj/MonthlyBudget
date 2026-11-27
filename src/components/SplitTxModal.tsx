/**
 * ============================================================================
 * [모달] 단일 결제 내역 세분화 (SplitTxModal.tsx)
 * ============================================================================
 * 1. 존재 이유:
 *    예를 들어 대형마트나 카페에서 한 번에 50,000원을 결제했지만 실제로는 '식비 35,000원'과
 *    '생활용품 15,000원'이 섞여 있는 경우, 총 지출 금액의 합은 그대로 유지하면서
 *    서로 다른 카테고리와 내역명으로 쪼개어 정확한 가계부 통계를 낼 수 있게 한다.
 * 2. 핵심 설계 의도 (잔여 금액 자동 정산):
 *    - 사용자가 직접 나눌 항목(예: 12,000원)만 입력하면, 차액인 나머지 금액(`remainingAmount`)은
 *      하단 전용 영역에서 이름과 카테고리만 지정해 자동으로 한 건 더 생성된다.
 *    - 또는 사용자가 여러 행을 추가해 `remainingAmount === 0`이 되도록 직접 전액 배분할 수도 있다.
 *    - 단, 분해 합계가 원래 금액을 초과(`isOver`)하거나 최종 유효 조각이 2개 미만이면 저장을 막아
 *      금액 합계 불변성(Sum Invariant)을 보장한다.
 * ============================================================================
 */
import { Plus, Split, Trash2 } from 'lucide-react';
import React, { useState } from 'react';
import {
  CustomCategoryTag,
  EXPENSE_CATEGORIES,
  TransactionCategory,
  TransactionType,
} from '../types/ledger';
import { formatKrw } from '../utils/kakaoBankParser';
import { AmountKeypadSheet } from './AmountKeypadSheet';
import { CategoryTagChips } from './CategoryTagChips';

export interface SplitPartInput {
  title: string;
  amount: number;
  category: TransactionCategory;
}

interface SplitRowState {
  key: string;
  title: string;
  amount: number;
  category: TransactionCategory;
}

interface SplitTxModalProps {
  originalTitle: string;
  totalAmount: number;
  txType: TransactionType;
  initialCategory: TransactionCategory;
  categories?: TransactionCategory[];
  customTags?: CustomCategoryTag[];
  onApplySplit: (parts: SplitPartInput[]) => void;
  onClose: () => void;
}

export const SplitTxModal: React.FC<SplitTxModalProps> = ({
  originalTitle,
  totalAmount,
  txType,
  initialCategory,
  categories = EXPENSE_CATEGORIES,
  customTags = [],
  onApplySplit,
  onClose,
}) => {
  const defaultCat: TransactionCategory =
    txType === 'INCOME' ? '급여/수입' : initialCategory;

  const [rows, setRows] = useState<SplitRowState[]>([
    {
      key: `row_${Date.now()}_0`,
      title: '',
      amount: 0,
      category: defaultCat,
    },
  ]);
  const [keypadRowKey, setKeypadRowKey] = useState<string | null>(null);
  const [remainderTitle, setRemainderTitle] = useState<string>('');
  const [remainderCategory, setRemainderCategory] =
    useState<TransactionCategory>(defaultCat);

  const enteredSum = rows.reduce((a, r) => a + r.amount, 0);
  const remainingAmount = totalAmount - enteredSum;
  const isOver = remainingAmount < 0;
  const hasPositiveSplit = rows.some((r) => r.amount > 0);
  // 잔여금이 0원일 때는 유효 금액을 가진 세부 항목이 최소 2개 이상이어야 의미 있는 분할이 된다.
  const isAllAllocated = remainingAmount === 0 && rows.filter((r) => r.amount > 0).length >= 2;
  const canSubmit = !isOver && hasPositiveSplit && (remainingAmount > 0 || isAllAllocated);

  const handleAddRow = () => {
    setRows((prev) => [
      ...prev,
      {
        key: `row_${Date.now()}_${prev.length}`,
        title: '',
        amount: 0,
        category: defaultCat,
      },
    ]);
  };

  const handleRemoveRow = (key: string) => {
    setRows((prev) => (prev.length > 1 ? prev.filter((r) => r.key !== key) : prev));
  };

  /**
   * 0원인 빈 행은 걸러내고, 남은 금액(`remainingAmount > 0`)이 있으면 잔여 항목을 마지막 조각으로
   * 자동 편입한 뒤 최소 2건 이상인지 최종 검증해 상위(`App.tsx`)에 전달한다.
   */
  const handleSubmit = () => {
    if (!canSubmit) return;
    const validParts: SplitPartInput[] = rows
      .map((r, idx) => ({
        title: r.title.trim() || `${originalTitle} (${idx + 1})`,
        amount: r.amount,
        category: txType === 'INCOME' ? '급여/수입' : r.category,
      }))
      .filter((p) => p.amount > 0);

    if (remainingAmount > 0) {
      validParts.push({
        title: remainderTitle.trim() || `${originalTitle} (잔여)`,
        amount: remainingAmount,
        category: txType === 'INCOME' ? '급여/수입' : remainderCategory,
      });
    }

    if (validParts.length < 2) return;
    onApplySplit(validParts);
  };

  const availableCats: TransactionCategory[] =
    txType === 'INCOME' ? ['급여/수입', ...categories] : categories;
  const activeKeypadRow = rows.find((r) => r.key === keypadRowKey) ?? null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-xs p-3"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[430px] max-h-[90vh] flex flex-col bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-[#eaedff] dark:border-slate-800 overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 py-3 flex items-center justify-between border-b border-[#eaedff] dark:border-slate-800 flex-shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-[#059669] dark:text-emerald-400 flex items-center justify-center flex-shrink-0">
              <Split className="w-4 h-4" strokeWidth={2.2} />
            </div>
            <div className="min-w-0">
              <span className="text-sm font-bold text-[#0f172a] dark:text-slate-100 block truncate">
                결제 내역 세분화
              </span>
              <span className="text-[11px] text-[#64748b] dark:text-slate-400 block truncate">
                {originalTitle} · 총 {formatKrw(totalAmount)}원 나누기
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full flex items-center justify-center text-[#64748b] dark:text-slate-400 hover:bg-[#eaedff] dark:hover:bg-slate-800 flex-shrink-0"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        {/* Body */}
        <div className="p-4 space-y-3 overflow-y-auto">
          {/* Summary Bar */}
          <div className="bg-[#f2f3ff] dark:bg-slate-800/80 rounded-2xl p-3 border border-[#eaedff] dark:border-slate-700 flex items-center justify-between text-xs tabular-nums">
            <div>
              <span className="text-[#64748b] dark:text-slate-400 block text-[11px]">원래 금액</span>
              <span className="font-bold text-[#0f172a] dark:text-slate-100 text-sm">
                {formatKrw(totalAmount)}원
              </span>
            </div>
            <div className="text-center">
              <span className="text-[#64748b] dark:text-slate-400 block text-[11px]">분해 입력</span>
              <span className="font-bold text-[#059669] dark:text-emerald-400 text-sm">
                {formatKrw(enteredSum)}원
              </span>
            </div>
            <div className="text-right">
              <span className="text-[#64748b] dark:text-slate-400 block text-[11px]">남은 금액</span>
              <span
                className={`font-bold text-sm ${
                  isOver
                    ? 'text-[#e11d48] dark:text-rose-400'
                    : remainingAmount === 0
                      ? 'text-[#059669] dark:text-emerald-400'
                      : 'text-amber-600 dark:text-amber-400'
                }`}
              >
                {formatKrw(remainingAmount)}원
              </span>
            </div>
          </div>

          {/* Explicit split rows */}
          <div className="space-y-2.5">
            {rows.map((row, idx) => (
              <div
                key={row.key}
                className="bg-white dark:bg-slate-800/50 rounded-2xl p-3 border border-[#dae2fd] dark:border-slate-700 space-y-2"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-[#059669] dark:text-emerald-400">
                    세부 항목 #{idx + 1}
                  </span>
                  {rows.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveRow(row.key)}
                      className="text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 p-0.5 rounded"
                      title="항목 삭제"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-5 gap-2">
                  <input
                    type="text"
                    maxLength={40}
                    value={row.title}
                    onChange={(e) =>
                      setRows((prev) =>
                        prev.map((item) =>
                          item.key === row.key ? { ...item, title: e.target.value } : item
                        )
                      )
                    }
                    placeholder="예: 아메리카노"
                    className="col-span-3 px-2.5 py-2 rounded-xl border border-[#dae2fd] dark:border-slate-700 bg-[#faf8ff] dark:bg-slate-900 text-xs font-semibold text-[#0f172a] dark:text-slate-100 placeholder:text-[#94a3b8] focus:outline-none focus:border-[#059669]"
                  />
                  <button
                    type="button"
                    onClick={() => setKeypadRowKey(row.key)}
                    className="col-span-2 px-2.5 py-2 rounded-xl border border-[#dae2fd] dark:border-slate-700 bg-[#faf8ff] dark:bg-slate-900 hover:border-[#059669] text-right flex items-center justify-end gap-0.5 tabular-nums transition-colors"
                  >
                    <span
                      className={`text-xs font-bold ${
                        row.amount > 0
                          ? 'text-[#0f172a] dark:text-slate-100'
                          : 'text-[#94a3b8] dark:text-slate-500'
                      }`}
                    >
                      {row.amount > 0 ? formatKrw(row.amount) : '금액 입력'}
                    </span>
                    {row.amount > 0 && (
                      <span className="text-[11px] font-bold text-[#64748b] dark:text-slate-400">
                        원
                      </span>
                    )}
                  </button>
                </div>

                <CategoryTagChips
                  categories={availableCats}
                  selectedCategory={row.category}
                  customTags={customTags}
                  compact
                  onSelect={(cat) =>
                    setRows((prev) =>
                      prev.map((item) =>
                        item.key === row.key ? { ...item, category: cat } : item
                      )
                    )
                  }
                />
              </div>
            ))}

            <button
              type="button"
              onClick={handleAddRow}
              className="w-full py-2 rounded-xl border border-dashed border-[#059669]/40 dark:border-emerald-500/40 bg-[#a7f3d0]/15 dark:bg-emerald-950/30 text-[#059669] dark:text-emerald-400 text-xs font-bold hover:bg-[#a7f3d0]/30 transition-colors flex items-center justify-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" strokeWidth={2.5} />
              <span>세부 항목 더 나누기</span>
            </button>
          </div>

          {/* Remaining Amount Prompt */}
          {isOver ? (
            <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800/60 text-xs font-semibold text-[#e11d48] dark:text-rose-300">
              입력한 합계가 원래 금액({formatKrw(totalAmount)}원)을{' '}
              {formatKrw(Math.abs(remainingAmount))}원 초과했습니다. 금액을 줄여 주세요.
            </div>
          ) : remainingAmount > 0 ? (
            <div className="bg-amber-50/80 dark:bg-amber-950/30 rounded-2xl p-3 border border-amber-200 dark:border-amber-800/60 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-amber-800 dark:text-amber-300">
                  남은 {formatKrw(remainingAmount)}원은 무엇으로 등록할까요?
                </span>
                <span className="px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-200 text-[11px] font-bold tabular-nums">
                  {formatKrw(remainingAmount)}원
                </span>
              </div>

              <input
                type="text"
                maxLength={40}
                value={remainderTitle}
                onChange={(e) => setRemainderTitle(e.target.value)}
                placeholder={`예: 디저트, 샌드위치 (미입력 시 '${originalTitle} (잔여)')`}
                className="w-full px-2.5 py-2 rounded-xl border border-amber-200 dark:border-amber-700/60 bg-white dark:bg-slate-900 text-xs font-semibold text-[#0f172a] dark:text-slate-100 placeholder:text-[#94a3b8] focus:outline-none focus:border-[#059669]"
              />

              <CategoryTagChips
                categories={availableCats}
                selectedCategory={remainderCategory}
                customTags={customTags}
                compact
                onSelect={setRemainderCategory}
              />
            </div>
          ) : (
            <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/60 text-xs font-semibold text-[#059669] dark:text-emerald-300 text-center">
              총 {formatKrw(totalAmount)}원이 모두 분배되었습니다.
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-3 bg-white dark:bg-slate-900 border-t border-[#eaedff] dark:border-slate-800 flex items-center gap-2 flex-shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-2.5 rounded-xl bg-[#eaedff] dark:bg-slate-800 text-[#475569] dark:text-slate-300 font-bold text-xs hover:bg-[#dae2fd] dark:hover:bg-slate-700"
          >
            취소
          </button>
          <button
            type="button"
            disabled={!canSubmit}
            onClick={handleSubmit}
            className="flex-[2] py-2.5 rounded-xl bg-[#059669] disabled:opacity-45 text-white font-bold text-xs hover:bg-[#047857] active:scale-95 transition-all shadow-md"
          >
            세분화 저장하기
          </button>
        </div>
      </div>

      {activeKeypadRow && (
        <AmountKeypadSheet
          title={activeKeypadRow.title.trim() ? `${activeKeypadRow.title.trim()} 금액` : '세부 항목 금액'}
          initialAmount={activeKeypadRow.amount}
          accent={txType === 'INCOME' ? 'income' : 'expense'}
          helperText={`원래 결제 금액 ${formatKrw(totalAmount)}원`}
          onConfirm={(val) => {
            setRows((prev) =>
              prev.map((item) =>
                item.key === activeKeypadRow.key ? { ...item, amount: val } : item
              )
            );
            setKeypadRowKey(null);
          }}
          onClose={() => setKeypadRowKey(null)}
        />
      )}
    </div>
  );
};
