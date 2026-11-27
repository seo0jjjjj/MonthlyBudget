/**
 * ============================================================================
 * [공용 UI] 카테고리 태그 칩 목록 및 롱프레스(꾹 누르기) 삭제 제어 (CategoryTagChips.tsx)
 * ============================================================================
 * 1. 존재 이유:
 *    거래 추가, 상세 수정, 감지 등록, 내역 분할 등 여러 모달에서 카테고리 칩을 선택하고
 *    새 태그 추가(+) 및 사용자 정의 태그 삭제 기능을 일관된 인터랙션으로 제공한다.
 * 2. 핵심 인터랙션 원리 (롱프레스 + 클릭 충돌 방지):
 *    - 칩마다 `×` 삭제 버튼을 항상 노출하면 UI가 복잡해지고 실수로 삭제하기 쉽다.
 *    - 대신 520ms 이상 꾹 눌렀을 때만 삭제 확인 모달을 띄우며,
 *      ① 손가락을 8px 이상 움직이면 스크롤 제스처로 판단해 타이머를 즉시 취소하고,
 *      ② 롱프레스 직후 손가락을 뗄 때 연이어 발생하는 `onClick`은 `longPressedRef` 플래그로 차단한다.
 *    - 이 방어 장치가 없으면 태그를 삭제하려고 꾹 누른 직후 해당 태그가 동시에 선택되어 버린다.
 * ============================================================================
 */
import { Plus } from 'lucide-react';
import React, { useRef, useState } from 'react';
import { CustomCategoryTag, TransactionCategory } from '../types/ledger';
import { rgbToCss } from '../utils/categoryIcons';

interface CategoryTagChipsProps {
  categories: TransactionCategory[];
  selectedCategory: TransactionCategory;
  customTags?: CustomCategoryTag[];
  compact?: boolean;
  onSelect: (category: TransactionCategory) => void;
  onOpenAddTagModal?: () => void;
  onDeleteCustomTag?: (tagName: string) => void;
  getTagUsageCount?: (tagName: string) => number;
  onAttemptDeleteDefaultTag?: (tagName: string) => void;
}

export const CategoryTagChips: React.FC<CategoryTagChipsProps> = ({
  categories,
  selectedCategory,
  customTags = [],
  compact = false,
  onSelect,
  onOpenAddTagModal,
  onDeleteCustomTag,
  getTagUsageCount,
  onAttemptDeleteDefaultTag,
}) => {
  const [confirmDeleteTag, setConfirmDeleteTag] = useState<string | null>(null);
  // 타이머 ID와 제스처 상태는 화면 리렌더링을 유발할 필요가 없으므로 useRef로 관리한다.
  const timerRef = useRef<number | null>(null);
  const longPressedRef = useRef(false);
  const startPosRef = useRef<{ x: number; y: number } | null>(null);

  const customTagMap = new Map<string, CustomCategoryTag>(
    customTags.map((t) => [t.name, t])
  );

  const clearTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    startPosRef.current = null;
  };

  /**
   * 포인터를 누른 시점(마우스/터치 통합)에 520ms 롱프레스 타이머를 가동한다.
   * 기본 카테고리를 꾹 누르면 안내 토스트 콜백(`onAttemptDeleteDefaultTag`)만 호출해 안전을 지킨다.
   */
  const handlePointerDown = (
    cat: TransactionCategory,
    clientX: number,
    clientY: number
  ) => {
    clearTimer();
    longPressedRef.current = false;
    startPosRef.current = { x: clientX, y: clientY };

    timerRef.current = window.setTimeout(() => {
      longPressedRef.current = true;
      timerRef.current = null;
      if (customTagMap.has(cat)) {
        if (onDeleteCustomTag) {
          setConfirmDeleteTag(cat);
        }
      } else {
        onAttemptDeleteDefaultTag?.(cat);
      }
    }, 520);
  };

  /** 터치 스크롤이나 드래그 중 8px 이상 이동하면 의도치 않은 삭제가 실행되지 않도록 타이머를 해제한다. */
  const handlePointerMove = (clientX: number, clientY: number) => {
    if (!startPosRef.current) return;
    const dx = Math.abs(clientX - startPosRef.current.x);
    const dy = Math.abs(clientY - startPosRef.current.y);
    if (dx > 8 || dy > 8) {
      clearTimer();
    }
  };

  const handlePointerEnd = () => {
    clearTimer();
  };

  const usageCount =
    confirmDeleteTag && getTagUsageCount ? getTagUsageCount(confirmDeleteTag) : 0;

  return (
    <>
      <div className="flex flex-wrap items-center gap-1.5">
        {categories.map((cat) => {
          const active = selectedCategory === cat;
          const customTag = customTagMap.get(cat);
          const customColor = customTag ? rgbToCss(customTag.rgb) : undefined;
          const isCustom = Boolean(customTag);

          return (
            <button
              key={cat}
              type="button"
              onPointerDown={(e) => handlePointerDown(cat, e.clientX, e.clientY)}
              onPointerMove={(e) => handlePointerMove(e.clientX, e.clientY)}
              onPointerUp={handlePointerEnd}
              onPointerCancel={handlePointerEnd}
              onPointerLeave={handlePointerEnd}
              onContextMenu={(e) => {
                // 모바일 브라우저에서 롱프레스 시 OS 기본 텍스트/링크 컨텍스트 메뉴가 뜨는 것을 억제한다.
                if (isCustom) e.preventDefault();
              }}
              onClick={(e) => {
                if (longPressedRef.current) {
                  e.preventDefault();
                  e.stopPropagation();
                  longPressedRef.current = false;
                  return;
                }
                onSelect(cat);
              }}
              title={isCustom ? '눌러서 선택 · 꾹 눌러서 태그 삭제' : undefined}
              style={active && customColor ? { backgroundColor: customColor } : undefined}
              className={`select-none transition-colors inline-flex items-center gap-1.5 rounded-full ${
                compact ? 'px-2.5 py-1 text-[11px]' : 'px-3 py-1.5 text-xs'
              } ${
                active
                  ? `font-bold ${customColor ? 'text-white shadow-xs' : 'bg-[#059669] text-white shadow-xs'}`
                  : compact
                    ? 'font-medium bg-white dark:bg-slate-900 text-[#475569] dark:text-slate-300 hover:bg-[#eaedff] dark:hover:bg-slate-700 border border-[#eaedff] dark:border-slate-700'
                    : 'font-medium bg-[#eaedff] dark:bg-slate-800 text-[#0f172a] dark:text-slate-200 hover:bg-[#dae2fd] dark:hover:bg-slate-700'
              }`}
            >
              {!active && customColor && (
                <span
                  className={`${compact ? 'w-1.5 h-1.5' : 'w-2 h-2'} rounded-full flex-shrink-0`}
                  style={{ backgroundColor: customColor }}
                />
              )}
              <span>{cat}</span>
            </button>
          );
        })}

        {onOpenAddTagModal && (
          <button
            type="button"
            onClick={onOpenAddTagModal}
            title="새 카테고리 태그 추가"
            aria-label="새 카테고리 태그 추가"
            className={`${
              compact ? 'w-6 h-6' : 'w-8 h-8'
            } rounded-full border border-dashed border-[#059669]/50 dark:border-emerald-500/50 bg-[#a7f3d0]/25 dark:bg-emerald-950/50 text-[#059669] dark:text-emerald-400 hover:bg-[#a7f3d0]/50 dark:hover:bg-emerald-950/80 flex items-center justify-center transition-colors flex-shrink-0`}
          >
            <Plus className={compact ? 'w-3.5 h-3.5' : 'w-4 h-4'} strokeWidth={2.5} />
          </button>
        )}
      </div>

      {customTags.length > 0 && onDeleteCustomTag && !compact && (
        <p className="text-[10px] text-[#64748b] dark:text-slate-400 mt-1">
          추가한 태그를 꾹 누르면 삭제할 수 있습니다. (기존 내역은 &apos;기타&apos;로 이동)
        </p>
      )}

      {confirmDeleteTag && onDeleteCustomTag && (
        <div
          onClick={() => setConfirmDeleteTag(null)}
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[330px] bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-[#eaedff] dark:border-slate-700 p-4 space-y-3"
          >
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-rose-50 dark:bg-rose-950/70 text-[#e11d48] dark:text-rose-400 flex items-center justify-center flex-shrink-0">
                <span className="material-symbols-outlined text-[18px]">delete_forever</span>
              </div>
              <div>
                <h4 className="text-sm font-bold text-[#0f172a] dark:text-slate-100">
                  「{confirmDeleteTag}」 태그 삭제
                </h4>
                <p className="text-[11px] text-[#64748b] dark:text-slate-400">
                  사용자 추가 카테고리 삭제 확인
                </p>
              </div>
            </div>

            <p className="text-xs text-[#475569] dark:text-slate-300 leading-relaxed bg-[#f2f3ff] dark:bg-slate-800/80 rounded-xl p-3">
              {usageCount > 0 ? (
                <>
                  이 태그가 적용된 내역 <strong className="text-[#0f172a] dark:text-white">{usageCount}건</strong>이 있습니다.
                  태그를 삭제하면 해당 내역들은 모두 <strong className="text-[#059669] dark:text-emerald-400">&apos;기타&apos;</strong> 태그로 자동 이동됩니다.
                </>
              ) : (
                <>
                  「{confirmDeleteTag}」 태그를 삭제하시겠습니까? 삭제 후에도 기존 내역이 있으면 모두 &apos;기타&apos;로 이동됩니다.
                </>
              )}
            </p>

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmDeleteTag(null)}
                className="flex-1 py-2 rounded-xl bg-[#eaedff] dark:bg-slate-800 text-[#475569] dark:text-slate-300 font-bold text-xs hover:bg-[#dae2fd] dark:hover:bg-slate-700"
              >
                취소
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = confirmDeleteTag;
                  setConfirmDeleteTag(null);
                  onDeleteCustomTag(target);
                }}
                className="flex-1 py-2 rounded-xl bg-[#e11d48] text-white font-bold text-xs hover:bg-rose-700 shadow-sm"
              >
                삭제하기
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
