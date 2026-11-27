/**
 * ============================================================================
 * [모달] 지출·수입 수동 내역 추가 (AddTxModal.tsx)
 * ============================================================================
 * 1. 존재 이유:
 *    카카오뱅크 푸시 알림이나 엑셀로 수집되지 않은 현금 결제, 타행 계좌, 용돈 수입 등을
 *    사용자가 직접 입력할 수 있도록 지원한다.
 * 2. 담당 역할 및 책임:
 *    - 현재 앱에서 보고 있는 연/월(`selectedYear`, `selectedMonth`)에 맞춘 기본 날짜 자동 계산
 *    - 지출 ↔ 수입 유형 전환 시 대표 카테고리(`식비` ↔ `급여/수입`) 자동 스위치
 *    - 하위에서 새 커스텀 태그가 추가되거나 삭제되었을 때 선택 카테고리를 즉시 동기화
 * 3. 다른 모듈과의 관계:
 *    - AmountKeypadSheet: 금액 터치 시 커서 키패드 시트 호출
 *    - CategoryTagChips: 카테고리 칩 선택·추가·삭제 UI 위임
 * ============================================================================
 */
import React, { useEffect, useRef, useState } from 'react';
import {
  ALL_CATEGORIES,
  CustomCategoryTag,
  TransactionCategory,
  TransactionType,
} from '../types/ledger';
import { formatKrw } from '../utils/kakaoBankParser';
import { AmountKeypadSheet } from './AmountKeypadSheet';
import { CategoryTagChips } from './CategoryTagChips';

interface AddTxModalProps {
  selectedYear: number;
  selectedMonth: number;
  expenseCategories: TransactionCategory[];
  customTags?: CustomCategoryTag[];
  addedTagEvent?: { name: string; seq: number } | null;
  onOpenAddTagModal?: () => void;
  onDeleteCustomTag?: (tagName: string) => void;
  getTagUsageCount?: (tagName: string) => number;
  onAttemptDeleteDefaultTag?: (tagName: string) => void;
  onAddTx: (params: {
    title: string;
    amount: number;
    type: TransactionType;
    category: TransactionCategory;
    timestampMillis: number;
    memo?: string;
  }) => void;
  onClose: () => void;
}

export const AddTxModal: React.FC<AddTxModalProps> = ({
  selectedYear,
  selectedMonth,
  expenseCategories,
  customTags = [],
  addedTagEvent,
  onOpenAddTagModal,
  onDeleteCustomTag,
  getTagUsageCount,
  onAttemptDeleteDefaultTag,
  onAddTx,
  onClose,
}) => {
  const now = new Date();
  // 사용자가 과거/미래 월(예: 2월)을 보며 '내역 추가'를 눌렀을 때 오늘이 31일이면 2월 31일이 되는
  // 달력 오버플로를 막기 위해 `Math.min(오늘 일자, 선택 월의 마지막 일자)`로 안전하게 클램핑한다.
  const daysInSelected = new Date(selectedYear, selectedMonth, 0).getDate();
  const defaultDay =
    now.getFullYear() === selectedYear && now.getMonth() + 1 === selectedMonth
      ? now.getDate()
      : Math.min(now.getDate(), daysInSelected);
  const defaultDateStr = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}-${String(
    defaultDay
  ).padStart(2, '0')}`;
  const defaultTimeStr = `${String(now.getHours()).padStart(2, '0')}:${String(
    now.getMinutes()
  ).padStart(2, '0')}`;

  const [txType, setTxType] = useState<TransactionType>('EXPENSE');
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState<number>(0);
  const [showAmountKeypad, setShowAmountKeypad] = useState(false);
  const [category, setCategory] = useState<TransactionCategory>('식비');
  const [dateStr, setDateStr] = useState(defaultDateStr);
  // 시간은 필수 입력이 아닌 선택(옵션) 항목이므로 기본값을 비워 둔다.
  const [timeStr, setTimeStr] = useState('');
  const [memo, setMemo] = useState('');

  /*
   * `handledTagSeqRef` 패턴 사용 이유:
   * 이전에 다른 모달에서 태그를 추가했을 때 남아 있던 `addedTagEvent`를 새 모달을 열자마자
   * 뒤늦게 재처리하는 버그를 막기 위해, 마운트 시점의 seq를 기억해 두고 그보다 큰 새 이벤트만 반영한다.
   */
  const handledTagSeqRef = useRef<number>(addedTagEvent?.seq ?? 0);
  useEffect(() => {
    if (addedTagEvent && addedTagEvent.seq > handledTagSeqRef.current) {
      handledTagSeqRef.current = addedTagEvent.seq;
      setTxType('EXPENSE');
      setCategory(addedTagEvent.name);
    }
  }, [addedTagEvent]);

  // 현재 선택 중이던 커스텀 태그를 사용자가 길게 눌러 삭제했다면 즉시 '기타'로 안전 복구한다.
  const allCategoryPool = [...expenseCategories, '급여/수입'] as TransactionCategory[];
  useEffect(() => {
    if (!allCategoryPool.includes(category) && !ALL_CATEGORIES.includes(category as never)) {
      setCategory('기타');
    }
  }, [allCategoryPool, category]);

  const canSubmit = title.trim().length > 0 && amount > 0;

  const handleTypeSwitch = (nextType: TransactionType) => {
    setTxType(nextType);
    if (nextType === 'INCOME') {
      setCategory('급여/수입');
    } else if (category === '급여/수입') {
      setCategory('식비');
    }
  };

  /** 사용자가 선택한 날짜·시각 문자열을 로컬 타임스탬프(ms)로 조합해 상위 추가 핸들러에 넘긴다. */
  const handleSubmit = () => {
    if (!canSubmit) return;
    const [y, m, d] = dateStr.split('-').map(Number);
    const hasExplicitTime = /^\d{2}:\d{2}$/.test(timeStr.trim());
    const [hh, mm] = hasExplicitTime
      ? timeStr.split(':').map(Number)
      : dateStr === defaultDateStr
        ? [now.getHours(), now.getMinutes()]
        : [12, 0];
    const ts = new Date(
      y || selectedYear,
      (m || selectedMonth) - 1,
      d || 1,
      Number.isFinite(hh) ? hh : 12,
      Number.isFinite(mm) ? mm : 0,
      0
    ).getTime();

    onAddTx({
      title: title.trim(),
      amount,
      type: txType,
      category: txType === 'INCOME' ? category : category === '급여/수입' ? '기타' : category,
      timestampMillis: ts,
      memo: memo.trim() || undefined,
    });
  };

  const visibleCategories: TransactionCategory[] =
    txType === 'INCOME' ? ['급여/수입', ...expenseCategories] : expenseCategories;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-3"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[410px] max-h-[90vh] flex flex-col bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-[#eaedff] dark:border-slate-800 overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 py-3 flex items-center justify-between border-b border-[#eaedff] dark:border-slate-800 flex-shrink-0">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-[#059669] dark:text-emerald-400 flex items-center justify-center">
              <span className="material-symbols-outlined text-[18px]">edit_calendar</span>
            </div>
            <div>
              <span className="text-base font-bold text-[#0f172a] dark:text-slate-100 block">
                직접 내역 추가
              </span>
              <span className="text-[11px] text-[#64748b] dark:text-slate-400 block">
                지출 또는 수입 내역을 수동으로 기록합니다
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full flex items-center justify-center text-[#64748b] dark:text-slate-400 hover:bg-[#eaedff] dark:hover:bg-slate-800"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        {/* Body */}
        <div className="p-4 space-y-3.5 overflow-y-auto">
          {/* Expense / Income Toggle */}
          <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#f2f3ff] dark:bg-slate-800 rounded-xl border border-[#eaedff] dark:border-slate-700">
            {(
              [
                { type: 'EXPENSE', label: '지출' },
                { type: 'INCOME', label: '수입' },
              ] as const
            ).map((opt) => {
              const active = txType === opt.type;
              return (
                <button
                  key={opt.type}
                  type="button"
                  onClick={() => handleTypeSwitch(opt.type)}
                  className={`py-2 rounded-lg text-xs font-bold transition-all ${
                    active
                      ? opt.type === 'EXPENSE'
                        ? 'bg-[#e11d48] text-white shadow-xs'
                        : 'bg-[#059669] text-white shadow-xs'
                      : 'text-[#64748b] dark:text-slate-400 hover:text-[#0f172a] dark:hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {/* Title & Amount */}
          <div className="space-y-2.5">
            <div>
              <label
                htmlFor="manualTxTitle"
                className="block text-xs font-bold text-[#0f172a] dark:text-slate-100 mb-1"
              >
                거래처 / 내역명
              </label>
              <input
                id="manualTxTitle"
                type="text"
                maxLength={50}
                autoFocus
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={txType === 'EXPENSE' ? '예: 점심 김치찌개, 스타벅스' : '예: 월급, 용돈, 보너스'}
                className="w-full px-3 py-2 rounded-xl border border-[#dae2fd] dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-[#0f172a] dark:text-slate-100 placeholder:text-[#94a3b8] focus:outline-none focus:border-[#059669]"
              />
            </div>

            <div>
              <span className="block text-xs font-bold text-[#0f172a] dark:text-slate-100 mb-1">
                금액
              </span>
              <button
                type="button"
                onClick={() => setShowAmountKeypad(true)}
                className={`w-full px-3 py-2.5 rounded-xl border bg-[#f2f3ff]/70 dark:bg-slate-800/80 flex items-center justify-between transition-colors ${
                  txType === 'INCOME'
                    ? 'border-[#059669]/40 hover:border-[#059669]'
                    : 'border-[#dae2fd] dark:border-slate-700 hover:border-[#e11d48]/60'
                }`}
              >
                <span
                  className={`text-lg font-bold tabular-nums ${
                    amount === 0
                      ? 'text-[#94a3b8] dark:text-slate-500'
                      : txType === 'INCOME'
                        ? 'text-[#059669] dark:text-emerald-400'
                        : 'text-[#e11d48] dark:text-rose-400'
                  }`}
                >
                  {formatKrw(amount)}
                  <span className="text-xs font-bold text-[#0f172a] dark:text-slate-200 ml-0.5">
                    원
                  </span>
                </span>
                <span className="text-[#64748b] dark:text-slate-400 flex items-center">
                  <span className="material-symbols-outlined text-[16px]">dialpad</span>
                </span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-bold text-[#475569] dark:text-slate-300 mb-1">
                  날짜
                </label>
                <input
                  type="date"
                  value={dateStr}
                  onChange={(e) => setDateStr(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-xl border border-[#dae2fd] dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-[#0f172a] dark:text-slate-100 focus:outline-none focus:border-[#059669]"
                />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[11px] font-bold text-[#475569] dark:text-slate-300">
                    시간 <span className="font-normal text-[#64748b] dark:text-slate-400">(선택)</span>
                  </label>
                  {timeStr ? (
                    <button
                      type="button"
                      onClick={() => setTimeStr('')}
                      className="text-[10px] font-bold text-[#64748b] hover:text-[#e11d48]"
                    >
                      지우기
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setTimeStr(defaultTimeStr)}
                      className="text-[10px] font-bold text-[#059669] dark:text-emerald-400"
                    >
                      현재시각
                    </button>
                  )}
                </div>
                <input
                  type="time"
                  value={timeStr}
                  onChange={(e) => setTimeStr(e.target.value)}
                  aria-label="시간 선택(옵션)"
                  className="w-full px-2.5 py-1.5 rounded-xl border border-[#dae2fd] dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-[#0f172a] dark:text-slate-100 focus:outline-none focus:border-[#059669]"
                />
              </div>
            </div>
            <p className="text-[10px] text-[#64748b] dark:text-slate-400 -mt-1">
              시간은 입력하지 않아도 날짜 기준으로 자동 기록됩니다.
            </p>
          </div>

          {/* Categories */}
          <div className="space-y-1.5">
            <span className="block text-xs font-bold text-[#0f172a] dark:text-slate-100">
              카테고리 선택
            </span>
            <CategoryTagChips
              categories={visibleCategories}
              selectedCategory={category}
              customTags={customTags}
              onSelect={setCategory}
              onOpenAddTagModal={txType === 'EXPENSE' ? onOpenAddTagModal : undefined}
              onDeleteCustomTag={onDeleteCustomTag}
              getTagUsageCount={getTagUsageCount}
              onAttemptDeleteDefaultTag={onAttemptDeleteDefaultTag}
            />
          </div>

          {/* Memo */}
          <div className="space-y-1">
            <label className="block text-xs font-bold text-[#0f172a] dark:text-slate-100">
              메모 (선택)
            </label>
            <textarea
              rows={2}
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              placeholder="예: 현금 결제, 정산 완료"
              className="w-full px-3 py-2 rounded-xl border border-[#dae2fd] dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-[#0f172a] dark:text-slate-100 placeholder:text-[#94a3b8] focus:outline-none focus:border-[#059669] resize-none"
            />
          </div>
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
            className={`flex-[2] py-2.5 rounded-xl text-white font-bold text-xs active:scale-95 transition-all shadow-md disabled:opacity-45 ${
              txType === 'INCOME'
                ? 'bg-[#059669] hover:bg-[#047857]'
                : 'bg-[#e11d48] hover:bg-rose-700'
            }`}
          >
            {txType === 'INCOME' ? '수입 추가하기' : '지출 추가하기'}
          </button>
        </div>
      </div>

      {showAmountKeypad && (
        <AmountKeypadSheet
          title={txType === 'INCOME' ? '수입 금액 입력' : '지출 금액 입력'}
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
