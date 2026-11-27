/**
 * ============================================================================
 * [모달] 사용자 정의 카테고리 태그 생성 (AddTagModal.tsx)
 * ============================================================================
 * 1. 존재 이유:
 *    기본 제공 카테고리 8종 외에 사용자가 자신만의 소비 분류(예: '반려동물', '구독료', '헬스')를
 *    자유롭게 정의하고 100여 종의 아이콘 및 RGB 색상과 함께 저장할 수 있도록 지원한다.
 * 2. 담당 역할 및 책임:
 *    - 기존 카테고리와의 중복 이름 검사 (`isDuplicate`)
 *    - RGB 슬라이더 + 숫자 입력 + 8종 원터치 프리셋 동기화 및 0~255 클램핑(`clampByte`)
 *    - `TAG_ICON_OPTIONS` 키워드 실시간 필터링 및 실시간 배지 미리보기 렌더링
 * 3. 다른 모듈과의 관계:
 *    - categoryIcons.tsx: 아이콘 목록 및 `TAG_ICON_MAP` 룩업 테이블 소비
 *    - App.tsx: `z-[60]` 계층으로 열려, 상위 모달(상세/추가/감지 모달 `z-50`) 위에도 자연스럽게 뜬다.
 * ============================================================================
 */
import React, { useMemo, useState } from 'react';
import { CustomCategoryTag, TransactionCategory } from '../types/ledger';
import { rgbToCss, TAG_ICON_MAP, TAG_ICON_OPTIONS } from '../utils/categoryIcons';

interface AddTagModalProps {
  existingCategories: TransactionCategory[];
  onAddTag: (tag: CustomCategoryTag) => void;
  onClose: () => void;
}

const RGB_QUICK_PRESETS: Array<{ r: number; g: number; b: number }> = [
  { r: 5, g: 150, b: 105 },
  { r: 225, g: 29, b: 72 },
  { r: 37, g: 99, b: 235 },
  { r: 245, g: 158, b: 11 },
  { r: 147, g: 51, b: 234 },
  { r: 20, g: 184, b: 166 },
  { r: 234, g: 88, b: 12 },
  { r: 71, g: 85, b: 105 },
];

export const AddTagModal: React.FC<AddTagModalProps> = ({
  existingCategories,
  onAddTag,
  onClose,
}) => {
  const [name, setName] = useState('');
  const [iconKey, setIconKey] = useState<string>(TAG_ICON_OPTIONS[0].key);
  const [r, setR] = useState(5);
  const [g, setG] = useState(150);
  const [b, setB] = useState(105);
  const [searchQuery, setSearchQuery] = useState('');

  const trimmedName = name.trim();
  const isDuplicate = trimmedName.length > 0 && existingCategories.includes(trimmedName);
  const canSubmit = trimmedName.length > 0 && !isDuplicate;

  // 검색어가 비어 있지 않을 때만 100+개 아이콘 배열을 필터링하며, useMemo로 RGB 슬라이더 조작 시 불필요한 재검색을 막는다.
  const filteredIcons = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return TAG_ICON_OPTIONS;
    return TAG_ICON_OPTIONS.filter(
      (item) =>
        item.label.toLowerCase().includes(q) || item.key.toLowerCase().includes(q)
    );
  }, [searchQuery]);

  const currentRgb = { r, g, b };
  const rgbString = rgbToCss(currentRgb);
  const SelectedIcon = TAG_ICON_MAP[iconKey] ?? TAG_ICON_OPTIONS[0].Icon;

  /** 숫자 직접 입력창에서 -5나 999 같은 범위 이탈 값이 들어와도 유효한 8비트(0~255) 채널 값으로 고정한다. */
  const clampByte = (val: string) => {
    const n = parseInt(val, 10);
    if (!Number.isFinite(n)) return 0;
    return Math.max(0, Math.min(255, n));
  };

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
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-[#f2f3ff] dark:bg-slate-800 border border-[#eaedff] dark:border-slate-700 flex items-center justify-center">
              <SelectedIcon className="w-4 h-4" strokeWidth={2} style={{ color: rgbString }} />
            </div>
            <div>
              <span className="text-sm font-bold text-[#0f172a] dark:text-slate-100 block">
                새 카테고리 태그 추가
              </span>
              <span className="text-[11px] text-[#64748b] dark:text-slate-400 block">
                아이콘 {TAG_ICON_OPTIONS.length}종 · RGB 색상 설정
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

        {/* Scrollable Body */}
        <div className="p-4 space-y-4 overflow-y-auto">
          {/* Tag Name + Live Preview */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label
                htmlFor="newTagNameInput"
                className="text-xs font-bold text-[#0f172a] dark:text-slate-100"
              >
                태그 이름
              </label>
              <span
                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold text-white shadow-2xs"
                style={{ backgroundColor: rgbString }}
              >
                <SelectedIcon className="w-3 h-3 text-white" strokeWidth={2.2} />
                <span>{trimmedName || '미리보기'}</span>
              </span>
            </div>
            <input
              id="newTagNameInput"
              type="text"
              maxLength={14}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="예: 반려동물, 구독료, 헬스"
              className="w-full px-3 py-2 rounded-xl border border-[#dae2fd] dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-[#0f172a] dark:text-slate-100 placeholder:text-[#94a3b8] dark:placeholder:text-slate-500 focus:outline-none focus:border-[#059669]"
            />
            {isDuplicate && (
              <p className="text-[11px] text-[#e11d48] dark:text-rose-400 font-medium">
                이미 존재하는 태그 이름입니다.
              </p>
            )}
          </div>

          {/* RGB Color Picker */}
          <div className="bg-[#f2f3ff] dark:bg-slate-800/70 rounded-2xl p-3 border border-[#eaedff] dark:border-slate-700 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[#0f172a] dark:text-slate-100">색상 설정 (RGB)</span>
              <div className="flex items-center gap-1.5">
                <span
                  className="w-4 h-4 rounded-full border border-black/10 dark:border-white/20 shadow-2xs"
                  style={{ backgroundColor: rgbString }}
                />
                <span className="text-[11px] font-bold text-[#475569] dark:text-slate-300 tabular-nums">
                  rgb({r}, {g}, {b})
                </span>
              </div>
            </div>

            <div className="space-y-1.5">
              {(
                [
                  { label: 'R', value: r, setter: setR, accent: '#e11d48', textClass: 'text-[#e11d48] dark:text-rose-400' },
                  { label: 'G', value: g, setter: setG, accent: '#059669', textClass: 'text-[#059669] dark:text-emerald-400' },
                  { label: 'B', value: b, setter: setB, accent: '#2563eb', textClass: 'text-[#2563eb] dark:text-blue-400' },
                ] as const
              ).map((ch) => (
                <div key={ch.label} className="flex items-center gap-2">
                  <span className={`w-4 text-xs font-bold tabular-nums ${ch.textClass}`}>
                    {ch.label}
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={255}
                    value={ch.value}
                    onChange={(e) => ch.setter(clampByte(e.target.value))}
                    style={{ accentColor: ch.accent }}
                    className="flex-1 h-1.5 bg-white dark:bg-slate-700 rounded-lg cursor-pointer"
                  />
                  <input
                    type="number"
                    min={0}
                    max={255}
                    value={ch.value}
                    onChange={(e) => ch.setter(clampByte(e.target.value))}
                    className="w-12 text-center text-xs font-bold text-[#0f172a] dark:text-slate-100 bg-white dark:bg-slate-900 border border-[#dae2fd] dark:border-slate-700 rounded-lg py-0.5 px-1 tabular-nums focus:outline-none focus:border-[#059669]"
                  />
                </div>
              ))}
            </div>

            <div className="flex items-center gap-1.5 pt-1">
              {RGB_QUICK_PRESETS.map((preset) => {
                const active = preset.r === r && preset.g === g && preset.b === b;
                const css = rgbToCss(preset);
                return (
                  <button
                    key={css}
                    type="button"
                    onClick={() => {
                      setR(preset.r);
                      setG(preset.g);
                      setB(preset.b);
                    }}
                    className={`w-6 h-6 rounded-full transition-transform ${
                      active ? 'scale-110 ring-2 ring-[#0f172a] dark:ring-white ring-offset-1 dark:ring-offset-slate-800' : 'hover:scale-105'
                    }`}
                    style={{ backgroundColor: css }}
                    aria-label={css}
                  />
                );
              })}
            </div>
          </div>

          {/* 100+ Icon Selector */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#0f172a] dark:text-slate-100 whitespace-nowrap">
                아이콘 선택 ({filteredIcons.length}개)
              </span>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="검색 (예: 커피, 강아지, 헬스)"
                className="w-44 px-2.5 py-1 rounded-lg border border-[#dae2fd] dark:border-slate-700 bg-[#f2f3ff]/60 dark:bg-slate-800 text-[11px] text-[#0f172a] dark:text-slate-100 placeholder:text-[#94a3b8] dark:placeholder:text-slate-500 focus:outline-none focus:border-[#059669]"
              />
            </div>

            <div className="grid grid-cols-6 gap-1.5 max-h-48 overflow-y-auto p-1.5 bg-[#f2f3ff]/60 dark:bg-slate-800/60 rounded-2xl border border-[#eaedff] dark:border-slate-700">
              {filteredIcons.length === 0 ? (
                <div className="col-span-6 py-6 text-center text-xs text-[#64748b] dark:text-slate-400">
                  일치하는 아이콘이 없습니다.
                </div>
              ) : (
                filteredIcons.map((item) => {
                  const IconComp = item.Icon;
                  const selected = iconKey === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      title={item.label}
                      onClick={() => setIconKey(item.key)}
                      className={`h-10 rounded-xl flex items-center justify-center transition-all ${
                        selected
                          ? 'bg-white dark:bg-slate-900 shadow-sm ring-2 scale-105'
                          : 'bg-white/80 dark:bg-slate-900/70 hover:bg-white dark:hover:bg-slate-800 border border-[#eaedff] dark:border-slate-700 text-[#475569] dark:text-slate-300'
                      }`}
                      style={
                        selected
                          ? {
                              color: rgbString,
                              boxShadow: `0 0 0 2px ${rgbString}`,
                            }
                          : undefined
                      }
                    >
                      <IconComp className="w-4 h-4" strokeWidth={2} />
                    </button>
                  );
                })
              )}
            </div>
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
            onClick={() => {
              if (!canSubmit) return;
              onAddTag({
                name: trimmedName,
                iconKey,
                rgb: currentRgb,
              });
            }}
            className="flex-[2] py-2.5 rounded-xl bg-[#059669] disabled:opacity-45 text-white font-bold text-xs hover:bg-[#047857] active:scale-95 transition-all shadow-md"
          >
            태그 추가
          </button>
        </div>
      </div>
    </div>
  );
};
