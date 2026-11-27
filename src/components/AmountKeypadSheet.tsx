/**
 * ============================================================================
 * [공용 입력 시트] 인라인 커서 편집·단위 힌트 지원 숫자 키패드 (AmountKeypadSheet.tsx)
 * ============================================================================
 * 1. 존재 이유:
 *    모바일 기본 `<input type="number">`는 천 단위 쉼표 표시가 불가능하고, 중간 자릿수 하나만
 *    고치려 할 때 커서 위치가 튀거나 소수점/음수 키가 노출되는 불편함이 있다.
 *    따라서 가계부 금액 입력에 최적화된 전용 숫자 키패드 바텀 시트를 분리 구현했다.
 * 2. 담당 역할 및 책임:
 *    - 각 자릿수 글자 클릭 위치에 커서를 옮겨 중간 삽입·삭제 (`editState`)
 *    - `억/만/천` 한국어 금액 단위 실시간 힌트 (`formatKoreanUnitHint`)
 *    - `+ / -` 모드 전환과 빠른 금액 누적 버튼 (`+1천`, `+1만`, `+100만` 등)
 *    - 데스크톱 하드웨어 키보드(숫자, 방향키, Enter, Esc, Backspace, Delete) 동기화
 * 3. 다른 모듈과의 관계:
 *    - AddTxModal, TxDetailModal, QuickEditBudgetModal, KakaoDetectModal, SplitTxModal 모두
 *      동일한 금액 편집 UX를 얻기 위해 이 시트를 재사용한다.
 * ============================================================================
 */
import { Delete, X } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { formatKrw } from '../utils/kakaoBankParser';

interface AmountKeypadSheetProps {
  title?: string;
  initialAmount: number;
  presetMode?: 'tx' | 'budget';
  accent?: 'expense' | 'income' | 'neutral';
  helperText?: string;
  onConfirm: (amount: number) => void;
  onClose: () => void;
}

const MAX_AMOUNT = 999_999_999;

/**
 * [한국어 금액 단위 분해]
 * 사용자가 `1250000`처럼 긴 숫자를 입력할 때 자릿수 착각(0 하나 더/덜 누름)을 막기 위해
 * 억(10^8)·만(10^4)·천 단위 나머지 순으로 분해하여 `"125만 원"` 같은 직관적 힌트를 만든다.
 */
function formatKoreanUnitHint(amount: number): string {
  if (amount < 1_000) return '';
  const eok = Math.floor(amount / 100_000_000);
  const man = Math.floor((amount % 100_000_000) / 10_000);
  const rest = amount % 10_000;
  const parts: string[] = [];
  if (eok > 0) parts.push(`${formatKrw(eok)}억`);
  if (man > 0) parts.push(`${formatKrw(man)}만`);
  if (rest > 0) {
    if (rest % 1_000 === 0) {
      parts.push(`${rest / 1_000}천`);
    } else {
      parts.push(`${formatKrw(rest)}`);
    }
  }
  return `${parts.join(' ')}원`;
}

/** 문자열 숫자를 안전하게 `[0, MAX_AMOUNT]` 범위의 정수로 변환한다. */
function toSafeNumber(digits: string): number {
  if (!digits) return 0;
  const num = Number(digits);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.min(MAX_AMOUNT, Math.floor(num));
}

export const AmountKeypadSheet: React.FC<AmountKeypadSheetProps> = ({
  title = '금액 입력',
  initialAmount,
  presetMode = 'tx',
  accent = 'neutral',
  helperText,
  onConfirm,
  onClose,
}) => {
  const initialClamped = Math.max(0, Math.min(MAX_AMOUNT, Math.floor(initialAmount || 0)));
  const initialStr = initialClamped > 0 ? String(initialClamped) : '';

  /*
   * [원자적(Atomic) 상태 결합 설계]
   * `digits` 문자열과 `cursorPos` 인덱스를 별도 `useState`로 쪼개면 두 상태가 비동기적으로
   * 어긋나거나 `useCallback` 의존성이 복잡해져 커서가 잘못된 인덱스를 가리킬 수 있다.
   * 하나의 객체 `{ digits, cursorPos }`로 묶어 함수형 업데이터 `setEditState(prev => ...)` 안에서
   * 문자열 변경과 커서 이동을 단일 트랜잭션처럼 원자적으로 처리한다.
   */
  const [editState, setEditState] = useState<{ digits: string; cursorPos: number }>({
    digits: initialStr,
    cursorPos: initialStr.length,
  });

  const { digits, cursorPos } = editState;
  const numericAmount = toSafeNumber(digits);

  const setCursorPos = useCallback((updater: number | ((prev: number, len: number) => number)) => {
    setEditState((prev) => {
      const nextPos =
        typeof updater === 'function' ? updater(prev.cursorPos, prev.digits.length) : updater;
      const clamped = Math.max(0, Math.min(nextPos, prev.digits.length));
      if (clamped === prev.cursorPos) return prev;
      return { ...prev, cursorPos: clamped };
    });
  }, []);

  /** 현재 커서 위치(`cursorPos`)에 숫자(`0`~`9`, `00`)를 삽입하고 MAX_AMOUNT 상한을 검사한다. */
  const insertAtCursor = useCallback((text: string) => {
    setEditState((prev) => {
      const safePos = Math.max(0, Math.min(prev.cursorPos, prev.digits.length));
      // 빈 상태에서 '0'이나 '00'을 먼저 눌러 불필요한 선행 0이 쌓이는 것을 막는다.
      if (!prev.digits && (text === '0' || text === '00')) {
        return prev;
      }
      const nextDigits = prev.digits.slice(0, safePos) + text + prev.digits.slice(safePos);
      const nextNum = Number(nextDigits);
      if (!Number.isFinite(nextNum) || nextNum > MAX_AMOUNT) return prev;
      return {
        digits: nextDigits,
        cursorPos: safePos + text.length,
      };
    });
  }, []);

  /** 커서 바로 앞의 한 글자를 지우고 커서를 한 칸 왼쪽으로 이동시킨다. */
  const backspaceAtCursor = useCallback(() => {
    setEditState((prev) => {
      const safePos = Math.max(0, Math.min(prev.cursorPos, prev.digits.length));
      if (safePos === 0 || prev.digits.length === 0) return prev;
      const nextDigits = prev.digits.slice(0, safePos - 1) + prev.digits.slice(safePos);
      return {
        digits: nextDigits,
        cursorPos: safePos - 1,
      };
    });
  }, []);

  /** 하드웨어 키보드의 Delete 키에 대응해 커서 바로 뒤의 글자를 삭제한다. */
  const deleteForwardAtCursor = useCallback(() => {
    setEditState((prev) => {
      const safePos = Math.max(0, Math.min(prev.cursorPos, prev.digits.length));
      if (safePos >= prev.digits.length || prev.digits.length === 0) return prev;
      return {
        digits: prev.digits.slice(0, safePos) + prev.digits.slice(safePos + 1),
        cursorPos: safePos,
      };
    });
  }, []);

  const [quickOp, setQuickOp] = useState<'add' | 'sub'>('add');

  const applyQuickAmount = (absDelta: number) => {
    const signedDelta = quickOp === 'sub' ? -absDelta : absDelta;
    setEditState((prev) => {
      const current = toSafeNumber(prev.digits);
      const nextNum = Math.max(0, Math.min(MAX_AMOUNT, current + signedDelta));
      const nextStr = nextNum > 0 ? String(nextNum) : '';
      return {
        digits: nextStr,
        cursorPos: nextStr.length,
      };
    });
  };

  const resetAmount = () => {
    setEditState({ digits: '', cursorPos: 0 });
  };

  // 데스크톱 환경에서도 마우스 클릭 외에 물리 키보드 숫자·방향키·Enter·Esc 입력이 자연스럽게 동작하도록 바인딩한다.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        insertAtCursor(e.key);
      } else if (e.key === '+') {
        e.preventDefault();
        setQuickOp('add');
      } else if (e.key === '-') {
        e.preventDefault();
        setQuickOp('sub');
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        backspaceAtCursor();
      } else if (e.key === 'Delete') {
        e.preventDefault();
        deleteForwardAtCursor();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setCursorPos((p) => p - 1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setCursorPos((p) => p + 1);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        onConfirm(numericAmount);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    numericAmount,
    insertAtCursor,
    backspaceAtCursor,
    deleteForwardAtCursor,
    setCursorPos,
    onConfirm,
    onClose,
  ]);

  const quickButtons =
    presetMode === 'budget'
      ? [
          { unit: '1만', value: 10_000 },
          { unit: '10만', value: 100_000 },
          { unit: '50만', value: 500_000 },
          { unit: '100만', value: 1_000_000 },
        ]
      : [
          { unit: '1천', value: 1_000 },
          { unit: '5천', value: 5_000 },
          { unit: '1만', value: 10_000 },
          { unit: '5만', value: 50_000 },
        ];

  const amountColorClass =
    accent === 'expense'
      ? 'text-[#e11d48] dark:text-rose-400'
      : accent === 'income'
        ? 'text-[#059669] dark:text-emerald-400'
        : 'text-[#0f172a] dark:text-slate-100';

  const caretBgClass =
    accent === 'expense'
      ? 'bg-[#e11d48] dark:bg-rose-400'
      : 'bg-[#059669] dark:bg-emerald-400';

  const koreanUnitHint = formatKoreanUnitHint(numericAmount);
  const clampedCursor = Math.max(0, Math.min(cursorPos, digits.length));

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[440px] bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl shadow-2xl border border-[#eaedff] dark:border-slate-800 p-4 pb-5 space-y-3"
      >
        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <span className="text-base font-bold text-[#0f172a] dark:text-slate-100 block">
              {title}
            </span>
            {helperText && (
              <span className="text-xs text-[#64748b] dark:text-slate-400 block mt-0.5">
                {helperText}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="w-9 h-9 rounded-full flex items-center justify-center text-[#64748b] dark:text-slate-400 hover:bg-[#eaedff] dark:hover:bg-slate-800"
          >
            <span className="material-symbols-outlined text-[22px]">close</span>
          </button>
        </div>

        {/* Interactive Cursor Amount Display */}
        <div className="relative bg-[#f2f3ff] dark:bg-slate-800/80 rounded-2xl px-11 py-3 border border-[#eaedff] dark:border-slate-700 min-h-[72px] flex flex-col items-center justify-center">
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setCursorPos(digits.length);
              }
            }}
            className={`w-full flex items-center justify-center text-3xl font-extrabold tracking-tight tabular-nums select-none cursor-text leading-tight ${amountColorClass}`}
          >
            {digits.length === 0 ? (
              <span
                onClick={() => setCursorPos(0)}
                className="inline-flex items-center"
              >
                <span>0</span>
                <span className={`inline-block w-[2.5px] h-7 ml-0.5 rounded-full animate-caret-blink ${caretBgClass}`} />
              </span>
            ) : (
              <span className="inline-flex items-center flex-wrap justify-center">
                <span
                  onClick={() => setCursorPos(0)}
                  className="inline-block w-2 h-8 cursor-text"
                />
                {digits.split('').map((ch, idx) => {
                  // 3자리마다 쉼표를 표시하되, 실제 커서 인덱스(`idx`)는 쉼표를 제외한 순수 숫자 문자열 기준으로 계산한다.
                  const showComma = idx > 0 && (digits.length - idx) % 3 === 0;
                  const isCaretBefore = clampedCursor === idx;
                  const isTargetToDelete = clampedCursor === idx + 1;

                  return (
                    <React.Fragment key={idx}>
                      {showComma && (
                        <span
                          onClick={() => setCursorPos(idx)}
                          className="px-[0.5px] opacity-80"
                        >
                          ,
                        </span>
                      )}
                      {isCaretBefore && (
                        <span
                          className={`inline-block w-[2.5px] h-7 mx-[0.5px] rounded-full animate-caret-blink ${caretBgClass}`}
                        />
                      )}
                      <span
                        onClick={(e) => {
                          // 각 숫자 글자의 왼쪽 절반을 터치하면 글자 앞(`idx`), 오른쪽 절반이면 글자 뒤(`idx + 1`)로
                          // 커서를 배치해 실제 텍스트 에디터와 동일한 직관적 커서 이동을 구현한다.
                          const rect = e.currentTarget.getBoundingClientRect();
                          const isLeftHalf = e.clientX < rect.left + rect.width / 2;
                          setCursorPos(isLeftHalf ? idx : idx + 1);
                        }}
                        className={`px-[1px] rounded-md transition-colors cursor-pointer ${
                          isTargetToDelete
                            ? 'bg-black/[0.06] dark:bg-white/[0.10]'
                            : 'hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
                        }`}
                      >
                        {ch}
                      </span>
                    </React.Fragment>
                  );
                })}
                {clampedCursor === digits.length && (
                  <span
                    className={`inline-block w-[2.5px] h-7 ml-[0.5px] rounded-full animate-caret-blink ${caretBgClass}`}
                  />
                )}
              </span>
            )}
            <span
              onClick={() => setCursorPos(digits.length)}
              className="text-base font-bold text-[#0f172a] dark:text-slate-200 ml-1 cursor-pointer"
            >
              원
            </span>
          </div>

          {koreanUnitHint && (
            <span className="mt-0.5 text-center text-xs font-semibold text-[#64748b] dark:text-slate-400 tabular-nums">
              {koreanUnitHint}
            </span>
          )}

          {digits.length > 0 && (
            <button
              type="button"
              onClick={resetAmount}
              aria-label="금액 전체 지우기"
              className="absolute right-3 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-[#dae2fd] dark:bg-slate-700 text-[#475569] dark:text-slate-200 hover:bg-rose-100 hover:text-[#e11d48] dark:hover:bg-rose-950 dark:hover:text-rose-300 flex items-center justify-center active:scale-90 transition-all"
            >
              <X className="w-4 h-4" strokeWidth={2.6} />
            </button>
          )}
        </div>

        {/* Single-Row Quick Adjust: Wide Single-Tap [+ / -] Switch + 4 Preset Buttons */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setQuickOp((prev) => (prev === 'add' ? 'sub' : 'add'))}
            aria-label={quickOp === 'add' ? '빼기 모드로 전환' : '더하기 모드로 전환'}
            aria-pressed={quickOp === 'sub'}
            className="relative w-[68px] h-[42px] p-1 rounded-xl bg-[#f2f3ff] dark:bg-slate-800 border border-[#dae2fd] dark:border-slate-700 grid grid-cols-2 items-center flex-shrink-0 active:scale-95 transition-transform"
          >
            <span
              className={`h-full rounded-lg text-base font-extrabold flex items-center justify-center transition-all ${
                quickOp === 'add'
                  ? 'bg-[#059669] text-white shadow-xs'
                  : 'text-[#94a3b8] dark:text-slate-500'
              }`}
            >
              +
            </span>
            <span
              className={`h-full rounded-lg text-base font-extrabold flex items-center justify-center transition-all ${
                quickOp === 'sub'
                  ? 'bg-[#e11d48] text-white shadow-xs'
                  : 'text-[#94a3b8] dark:text-slate-500'
              }`}
            >
              −
            </span>
          </button>

          <div className="flex-1 grid grid-cols-4 gap-1.5">
            {quickButtons.map((btn) => {
              const isSub = quickOp === 'sub';
              const disabled = isSub && numericAmount === 0;
              return (
                <button
                  key={btn.unit}
                  type="button"
                  disabled={disabled}
                  onClick={() => applyQuickAmount(btn.value)}
                  className={`h-[42px] rounded-xl text-[13px] font-bold active:scale-95 transition-all tabular-nums whitespace-nowrap disabled:opacity-40 ${
                    isSub
                      ? 'bg-rose-50 dark:bg-rose-950/50 text-[#e11d48] dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-950'
                      : 'bg-[#eaedff] dark:bg-slate-800 text-[#0f172a] dark:text-slate-200 hover:bg-[#dae2fd] dark:hover:bg-slate-700'
                  }`}
                >
                  {isSub ? `-${btn.unit}` : `+${btn.unit}`}
                </button>
              );
            })}
          </div>
        </div>

        {/* 3x4 Numeric Keypad */}
        <div className="grid grid-cols-3 gap-2 select-none">
          {(['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const).map((digit) => (
            <button
              key={digit}
              type="button"
              onClick={() => insertAtCursor(digit)}
              className="h-12 rounded-2xl bg-[#faf8ff] dark:bg-slate-800/70 border border-[#eaedff] dark:border-slate-700/80 text-lg font-bold text-[#0f172a] dark:text-slate-100 hover:bg-[#eaedff] dark:hover:bg-slate-800 active:scale-95 transition-all tabular-nums"
            >
              {digit}
            </button>
          ))}
          <button
            type="button"
            onClick={() => insertAtCursor('00')}
            className="h-12 rounded-2xl bg-[#faf8ff] dark:bg-slate-800/70 border border-[#eaedff] dark:border-slate-700/80 text-base font-bold text-[#0f172a] dark:text-slate-100 hover:bg-[#eaedff] dark:hover:bg-slate-800 active:scale-95 transition-all tabular-nums"
          >
            00
          </button>
          <button
            type="button"
            onClick={() => insertAtCursor('0')}
            className="h-12 rounded-2xl bg-[#faf8ff] dark:bg-slate-800/70 border border-[#eaedff] dark:border-slate-700/80 text-lg font-bold text-[#0f172a] dark:text-slate-100 hover:bg-[#eaedff] dark:hover:bg-slate-800 active:scale-95 transition-all tabular-nums"
          >
            0
          </button>
          <button
            type="button"
            onClick={backspaceAtCursor}
            aria-label="커서 앞 숫자 지우기"
            className="h-12 rounded-2xl bg-[#f2f3ff] dark:bg-slate-800 border border-[#eaedff] dark:border-slate-700/80 flex items-center justify-center text-[#475569] dark:text-slate-200 hover:bg-[#dae2fd] dark:hover:bg-slate-700 active:scale-95 transition-all"
          >
            <Delete className="w-5 h-5" strokeWidth={2.2} />
          </button>
        </div>

        {/* Confirm Action */}
        <button
          type="button"
          onClick={() => onConfirm(numericAmount)}
          className="w-full py-3 rounded-2xl bg-[#059669] text-white font-bold text-sm hover:bg-[#047857] active:scale-[0.99] transition-all shadow-md"
        >
          {formatKrw(numericAmount)}원 입력 완료
        </button>
      </div>
    </div>
  );
};
