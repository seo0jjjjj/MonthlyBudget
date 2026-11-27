/**
 * ============================================================================
 * [공용 UI 바] 다중 선택 일괄 작업 플로팅 액션 바 (BatchSelectionBar.tsx)
 * ============================================================================
 * 1. 이 모듈이 존재하는 이유:
 *    홈·내역·달력 어느 탭에서든 여러 거래를 롱프레스/드래그로 선택했을 때,
 *    '합치기(2건 이상)', '태그 변경', '삭제' 액션을 하단 내비게이션 바로 위에 일관된
 *    UI로 띄워 주기 위해 분리했습니다.
 * ============================================================================
 */
import React, { useEffect, useState } from 'react';
import { GitMerge, Tag, Trash2, X } from 'lucide-react';
import { CustomCategoryTag, TransactionCategory } from '../types/ledger';
import { CategoryTagChips } from './CategoryTagChips';

interface BatchSelectionBarProps {
  selectedIds: string[];
  allCategories: TransactionCategory[];
  customTags: CustomCategoryTag[];
  onMerge?: (ids: string[]) => void;
  onBatchUpdateCategory?: (ids: string[], category: TransactionCategory) => void;
  onBatchDelete?: (ids: string[]) => void;
  onExitSelectionMode: () => void;
}

export const BatchSelectionBar: React.FC<BatchSelectionBarProps> = ({
  selectedIds,
  allCategories,
  customTags,
  onMerge,
  onBatchUpdateCategory,
  onBatchDelete,
  onExitSelectionMode,
}) => {
  const [showBatchTagPicker, setShowBatchTagPicker] = useState(false);
  const [confirmBatchDelete, setConfirmBatchDelete] = useState(false);

  // 선택 건수가 0건이 되면 열려 있던 하위 확인/태그 창을 닫아 혼동을 막습니다.
  useEffect(() => {
    if (selectedIds.length === 0) {
      setShowBatchTagPicker(false);
      setConfirmBatchDelete(false);
    }
  }, [selectedIds.length]);

  const count = selectedIds.length;

  return (
    <div
      data-no-ptr="true"
      className="fixed bottom-20 left-1/2 -translate-x-1/2 w-[calc(100%-24px)] max-w-[420px] z-45 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md rounded-2xl shadow-2xl border border-[#eaedff] dark:border-slate-700 p-3 space-y-2.5"
    >
      {showBatchTagPicker && (
        <div className="p-2.5 rounded-xl bg-[#f2f3ff] dark:bg-slate-800/80 border border-[#eaedff] dark:border-slate-700 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-[#0f172a] dark:text-slate-100">
              선택한 {count}건에 적용할 태그 선택
            </span>
            <button
              type="button"
              onClick={() => setShowBatchTagPicker(false)}
              className="p-0.5 text-[#64748b] hover:text-[#0f172a] dark:hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <CategoryTagChips
            categories={allCategories}
            selectedCategory=""
            customTags={customTags}
            compact
            onSelect={(cat) => {
              if (count > 0 && onBatchUpdateCategory) {
                onBatchUpdateCategory(selectedIds, cat);
              }
              onExitSelectionMode();
            }}
          />
        </div>
      )}

      {confirmBatchDelete ? (
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold text-[#e11d48] dark:text-rose-400">
            선택한 {count}건을 삭제할까요?
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setConfirmBatchDelete(false)}
              className="px-2.5 py-1.5 rounded-lg bg-[#eaedff] dark:bg-slate-800 text-xs font-bold text-[#475569] dark:text-slate-300"
            >
              취소
            </button>
            <button
              type="button"
              onClick={() => {
                if (count > 0 && onBatchDelete) {
                  onBatchDelete(selectedIds);
                }
                onExitSelectionMode();
              }}
              className="px-3 py-1.5 rounded-lg bg-[#e11d48] text-white text-xs font-bold"
            >
              삭제 확인
            </button>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-1.5">
          {onMerge && (
            <button
              type="button"
              disabled={count < 2}
              onClick={() => {
                setShowBatchTagPicker(false);
                setConfirmBatchDelete(false);
                onMerge(selectedIds);
              }}
              className="px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800/70 disabled:opacity-40 text-amber-800 dark:text-amber-300 text-xs font-bold inline-flex items-center justify-center gap-1 whitespace-nowrap"
            >
              <GitMerge className="w-3.5 h-3.5" />
              <span>합치기</span>
            </button>
          )}
          <button
            type="button"
            disabled={count === 0}
            onClick={() => setShowBatchTagPicker((v) => !v)}
            className="flex-1 py-2 rounded-xl bg-[#059669] disabled:opacity-40 hover:bg-[#047857] text-white text-xs font-bold inline-flex items-center justify-center gap-1 whitespace-nowrap"
          >
            <Tag className="w-3.5 h-3.5" />
            <span>태그 변경 ({count})</span>
          </button>
          <button
            type="button"
            disabled={count === 0}
            onClick={() => {
              setShowBatchTagPicker(false);
              setConfirmBatchDelete(true);
            }}
            className="px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/60 disabled:opacity-40 text-[#e11d48] dark:text-rose-300 text-xs font-bold inline-flex items-center justify-center gap-1 whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>삭제</span>
          </button>
        </div>
      )}
    </div>
  );
};
