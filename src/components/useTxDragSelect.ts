/**
 * ============================================================================
 * [공용 훅] 거래 목록 롱프레스 및 드래그 다중 선택 훅 (useTxDragSelect.ts)
 * ============================================================================
 * 1. 이 모듈이 존재하는 이유:
 *    '홈'의 최근 결제 내역, '내역'의 전체 목록, '달력'의 선택 일자 거래 목록 모두에서
 *    항목을 꾹 누르거나(Long-press) 드래그하여 여러 건을 한 번에 선택하고 일괄 수정·삭제·합치기를
 *    수행할 수 있도록 동일한 포인터 인터랙션 엔진을 재사용하기 위함입니다.
 *
 * 2. 핵심 설계 원리 및 버그 방지 포인트:
 *    - 레이아웃 시프트(Layout Shift) 차단: 선택 모드 진입 시 뷰 상단의 헤더 영역 높이가
 *      변하면 손가락/마우스 아래의 행 위치가 밀려 드래그 범위가 어긋납니다. 뷰 측에서 동일
 *      높이 컨테이너 내부 스왑을 수행하고, 본 훅은 `[data-tx-id]` 속성과 컨테이너 경계
 *      좌표 폴백으로 드래그 중 지나가는 모든 행을 연속 범위(`[low..high]`)로 선택합니다.
 *    - 클릭 삼킴(Click Swallowing) 방지: 드래그/롱프레스 직후 발생하는 합성 `click`
 *      이벤트 1회만 `suppressNextClickRef`로 무시하고 `setTimeout(..., 0)` 다음 매크로태스크에서
 *      즉시 해제해, 이어지는 빠른 다른 행 클릭이 무시되지 않도록 합니다.
 * ============================================================================
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';

interface UseTxDragSelectOptions {
  /** 현재 화면에 렌더링된 순서대로 정렬된 거래 ID 배열 */
  orderedTxIds: string[];
  /** 선택 모드 진입/해제 시 상위(App.tsx)에 알려 Pull-to-Refresh 간섭을 차단 */
  onSelectionModeChange?: (active: boolean) => void;
  /** 외부에서 선택 모드를 강제 종료할 때 증가시키는 시퀀스/리셋 키 (예: 월/일/탭 전환) */
  resetKey?: string | number;
}

export function useTxDragSelect({
  orderedTxIds,
  onSelectionModeChange,
  resetKey,
}: UseTxDragSelectOptions) {
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [isDragPainting, setIsDragPainting] = useState(false);

  const listContainerRef = useRef<HTMLDivElement | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const suppressNextClickRef = useRef(false);
  const orderedTxIdsRef = useRef<string[]>(orderedTxIds);
  orderedTxIdsRef.current = orderedTxIds;

  const pointerSelectRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    startId: string;
    isPainting: boolean;
    paintMode: 'add' | 'remove';
    baseSelected: Set<string>;
    didDragPaint: boolean;
  }>({
    active: false,
    startX: 0,
    startY: 0,
    startId: '',
    isPainting: false,
    paintMode: 'add',
    baseSelected: new Set(),
    didDragPaint: false,
  });

  const exitSelectionMode = useCallback(() => {
    setIsSelectionMode(false);
    setSelectedIds(new Set());
    setIsDragPainting(false);
  }, []);

  // 선택 모드 상태를 상위(App.tsx)에 동기화해 선택 중 Pull-to-Refresh 오작동 방지
  useEffect(() => {
    onSelectionModeChange?.(isSelectionMode);
    return () => {
      onSelectionModeChange?.(false);
    };
  }, [isSelectionMode, onSelectionModeChange]);

  // 월/일자 등 컨텍스트가 바뀌면 선택 상태를 깔끔히 초기화
  useEffect(() => {
    if (resetKey === undefined) return;
    exitSelectionMode();
  }, [resetKey, exitSelectionMode]);

  // 목록에서 삭제·합치기 등으로 사라진 ID가 선택 집합에 유령처럼 남지 않도록 정리
  useEffect(() => {
    const visibleSet = new Set(orderedTxIds);
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      let changed = false;
      const next = new Set<string>();
      prev.forEach((id) => {
        if (visibleSet.has(id)) {
          next.add(id);
        } else {
          changed = true;
        }
      });
      return changed ? next : prev;
    });
  }, [orderedTxIds]);

  /**
   * [전역 포인터 이동/종료 추적기]
   * 사용자가 행 위에서 꾹 누르거나 마우스 버튼을 누른 채 다른 행으로 드래그할 때
   * 시작 인덱스(`startIdx`)부터 현재 포인터 인덱스(`endIdx`)까지 연속 범위로 일괄 선택합니다.
   */
  useEffect(() => {
    const clearLongPressTimer = () => {
      if (longPressTimerRef.current !== null) {
        window.clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
    };

    const findTxIdAtPoint = (clientX: number, clientY: number): string | null => {
      const el = document.elementFromPoint(clientX, clientY);
      const row = el?.closest<HTMLElement>('[data-tx-id]');
      if (row?.dataset.txId) {
        const container = listContainerRef.current;
        if (!container || container.contains(row)) {
          return row.dataset.txId;
        }
      }
      const container = listContainerRef.current;
      if (!container) return null;
      const rows = container.querySelectorAll<HTMLElement>('[data-tx-id]');
      for (const r of Array.from(rows)) {
        const rect = r.getBoundingClientRect();
        if (clientY >= rect.top - 4 && clientY <= rect.bottom + 4) {
          return r.dataset.txId ?? null;
        }
      }
      return null;
    };

    const onWindowPointerMove = (e: PointerEvent) => {
      const ps = pointerSelectRef.current;
      if (!ps.active) return;

      const dist = Math.hypot(e.clientX - ps.startX, e.clientY - ps.startY);
      if (!ps.isPainting) {
        // 롱프레스 대기 중 10px 이상 이동하면 일반 스크롤 제스처로 양보
        if (dist > 10) {
          clearLongPressTimer();
          ps.active = false;
        }
        return;
      }

      const hoveredId = findTxIdAtPoint(e.clientX, e.clientY);
      if (!hoveredId) return;

      if (hoveredId !== ps.startId || dist > 6) {
        ps.didDragPaint = true;
      }

      const ids = orderedTxIdsRef.current;
      const startIdx = ids.indexOf(ps.startId);
      const endIdx = ids.indexOf(hoveredId);
      if (startIdx < 0 || endIdx < 0) return;

      const low = Math.min(startIdx, endIdx);
      const high = Math.max(startIdx, endIdx);
      const next = new Set(ps.baseSelected);
      for (let i = low; i <= high; i += 1) {
        if (ps.paintMode === 'add') {
          next.add(ids[i]);
        } else {
          next.delete(ids[i]);
        }
      }
      setSelectedIds(next);
    };

    const onWindowPointerEnd = () => {
      clearLongPressTimer();
      const ps = pointerSelectRef.current;
      if (ps.didDragPaint) {
        suppressNextClickRef.current = true;
        window.setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 0);
      }
      ps.active = false;
      ps.isPainting = false;
      ps.didDragPaint = false;
      setIsDragPainting(false);
    };

    window.addEventListener('pointermove', onWindowPointerMove);
    window.addEventListener('pointerup', onWindowPointerEnd);
    window.addEventListener('pointercancel', onWindowPointerEnd);
    return () => {
      clearLongPressTimer();
      window.removeEventListener('pointermove', onWindowPointerMove);
      window.removeEventListener('pointerup', onWindowPointerEnd);
      window.removeEventListener('pointercancel', onWindowPointerEnd);
    };
  }, []);

  const handleRowPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>, txId: string) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (longPressTimerRef.current !== null) {
        window.clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }

      const ps = pointerSelectRef.current;
      ps.active = true;
      ps.startX = e.clientX;
      ps.startY = e.clientY;
      ps.startId = txId;
      ps.didDragPaint = false;

      if (isSelectionMode) {
        const mode: 'add' | 'remove' = selectedIds.has(txId) ? 'remove' : 'add';
        ps.paintMode = mode;
        ps.baseSelected = new Set(selectedIds);
        if (e.pointerType === 'mouse') {
          ps.isPainting = true;
          setIsDragPainting(true);
        } else {
          ps.isPainting = false;
          longPressTimerRef.current = window.setTimeout(() => {
            ps.isPainting = true;
            ps.didDragPaint = true;
            setIsDragPainting(true);
            const next = new Set(ps.baseSelected);
            if (mode === 'add') next.add(txId);
            else next.delete(txId);
            setSelectedIds(next);
          }, 200);
        }
        return;
      }

      ps.isPainting = false;
      ps.paintMode = 'add';
      ps.baseSelected = new Set();
      longPressTimerRef.current = window.setTimeout(() => {
        setIsSelectionMode(true);
        ps.isPainting = true;
        ps.didDragPaint = true;
        setIsDragPainting(true);
        const next = new Set<string>([txId]);
        ps.baseSelected = new Set();
        setSelectedIds(next);
      }, 380);
    },
    [isSelectionMode, selectedIds]
  );

  const handleRowClick = useCallback(
    (txId: string, onOpenSingle: () => void) => {
      if (suppressNextClickRef.current) {
        suppressNextClickRef.current = false;
        return;
      }
      if (isSelectionMode) {
        setSelectedIds((prev) => {
          const next = new Set(prev);
          if (next.has(txId)) next.delete(txId);
          else next.add(txId);
          return next;
        });
        return;
      }
      onOpenSingle();
    },
    [isSelectionMode]
  );

  const enterSelectionMode = useCallback(() => {
    setIsSelectionMode(true);
  }, []);

  const toggleSelectAll = useCallback(() => {
    setSelectedIds((prev) => {
      if (orderedTxIdsRef.current.length > 0 && prev.size === orderedTxIdsRef.current.length) {
        return new Set();
      }
      return new Set(orderedTxIdsRef.current);
    });
  }, []);

  return {
    isSelectionMode,
    selectedIds,
    isDragPainting,
    listContainerRef,
    handleRowPointerDown,
    handleRowClick,
    enterSelectionMode,
    exitSelectionMode,
    toggleSelectAll,
  };
}
