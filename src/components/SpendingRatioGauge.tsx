/**
 * ============================================================================
 * [컴포넌트] 월 예산 대비 지출 페이스 분석 및 원형 물결 게이지 (SpendingRatioGauge.tsx)
 * ============================================================================
 * 1. 존재 이유:
 *    홈 화면 최상단에서 "이번 달 남은 예산이 날짜 대비 안전한 수준인지"를 직관적인 색상과
 *    애니메이션으로 한눈에 전달하는 핵심 시각화 모듈이다.
 * 2. 담당 역할 및 책임:
 *    - 일수 비례 예산 페이스 판정 (`getBudgetPaceStatus`: none / safe / caution / over)
 *    - SVG `strokeDasharray` / `strokeDashoffset` 기반 원형 진행 링 렌더링 (초과 시 2겹 랩어라운드)
 *    - `waterAnimationEnabled` 옵션에 따른 내부 물결(SVG clipPath) · 실금 물방울(85%↑) ·
 *      파열 구멍 SVG + Canvas 고압 물 분출(`WaterBurstCanvas`) 결합
 * 3. 다른 모듈과의 관계:
 *    - HomeView (StitchViews.tsx): 뱃지 라벨 판정(`getBudgetPaceStatus`) 및 게이지 표시
 *    - WaterBurstCanvas.tsx: 예산 100% 이상 + 애니메이션 ON 시 고압 분수 파티클 레이어 담당
 * 4. 설계 의도:
 *    다크 모드에서 가독성과 시각적 균형을 유지하기 위해 라이트/다크 배경 그라디언트를 분리했고,
 *    애니메이션 ON/OFF에 관계없이 컨테이너 높이 변화(`my-1` 고정)가 전혀 없도록 레이아웃을 고정했다.
 * ============================================================================
 */
import React, { useEffect, useId, useState } from 'react';
import { formatKrw } from '../utils/kakaoBankParser';
import { WaterBurstCanvas } from './WaterBurstCanvas';

export type BudgetPaceStatus = 'none' | 'safe' | 'caution' | 'over';

/**
 * [예산 소비 페이스 계산기]
 * 1. 해결하려는 문제:
 *    단순히 "예산의 50%를 썼다"는 사실만으로는 월초에 과소비한 것인지, 월말이라 여유 있는 것인지 알 수 없다.
 *    따라서 "남은 일수 비율"과 "남은 예산 비율"을 비교해 조기 경고('caution')를 띄운다.
 * 2. 동작 원리:
 *    - 총 지출 >= 총 예산이면 즉시 `'over'`와 초과 비율(`excessFraction`) 반환
 *    - 조회 월이 현재 달이면 `daysInMonth - 오늘 날짜`로 남은 일수를 계산하고,
 *      미래 달이면 전 일수, 과거 달이면 0일로 처리한다.
 *    - 권장 잔여 예산(`requiredRemaining = totalBudget * (remainingDays / daysInMonth)`)보다
 *      실제 남은 돈(`remainingBudget`)이 적으면 `'caution'`, 같거나 많으면 `'safe'`를 반환한다.
 */
export function getBudgetPaceStatus(params: {
  year: number;
  month: number;
  totalExpense: number;
  totalBudget: number;
  referenceDate?: Date;
}): {
  status: BudgetPaceStatus;
  rawPercent: number;
  excessFraction: number;
  requiredRemaining: number;
} {
  const { year, month, totalExpense, totalBudget, referenceDate = new Date() } = params;
  if (totalBudget <= 0) {
    return { status: 'none', rawPercent: 0, excessFraction: 0, requiredRemaining: 0 };
  }

  const ratio = totalExpense / totalBudget;
  const rawPercent = Math.round(ratio * 100);

  if (totalExpense >= totalBudget) {
    return {
      status: 'over',
      rawPercent,
      excessFraction: Math.min(Math.max(ratio - 1, 0), 1),
      requiredRemaining: 0,
    };
  }

  // `new Date(year, month, 0)`: month는 1-based이므로 0일을 지정하면 전달(즉, 목표 월)의 마지막 날을 구할 수 있다.
  const daysInMonth = new Date(year, month, 0).getDate();
  const nowYear = referenceDate.getFullYear();
  const nowMonth = referenceDate.getMonth() + 1;

  let remainingDays = 0;
  if (year === nowYear && month === nowMonth) {
    remainingDays = Math.max(0, daysInMonth - referenceDate.getDate());
  } else if (year > nowYear || (year === nowYear && month > nowMonth)) {
    remainingDays = daysInMonth;
  }

  const requiredRemaining = totalBudget * (remainingDays / daysInMonth);
  const remainingBudget = totalBudget - totalExpense;
  const status: BudgetPaceStatus = remainingBudget < requiredRemaining ? 'caution' : 'safe';

  return { status, rawPercent, excessFraction: 0, requiredRemaining };
}

interface SpendingRatioGaugeProps {
  year: number;
  month: number;
  totalExpense: number;
  totalBudget: number;
  waterAnimationEnabled?: boolean;
  onClick?: () => void;
}

/*
 * [무한 물결 베지어 경로]
 * X좌표 0→120→240→360까지 120px 주기의 이차 베지어 곡선(Q/T)을 3번 반복하고 하단(Y=150)까지 닫은 다각형.
 * viewBox 폭(160)보다 2배 이상 길게 만들어 CSS로 -120px만큼 평행 이동해도 양끝이 비지 않고 매끄럽게 이어진다.
 */
const WAVE_PATH =
  'M 0 0 Q 30 -5, 60 0 T 120 0 Q 150 -5, 180 0 T 240 0 Q 270 -5, 300 0 T 360 0 L 360 150 L 0 150 Z';

export const SpendingRatioGauge: React.FC<SpendingRatioGaugeProps> = ({
  year,
  month,
  totalExpense,
  totalBudget,
  waterAnimationEnabled = false,
  onClick,
}) => {
  const radius = 66;
  const circumference = 2 * Math.PI * radius; // ~414.69
  const innerRadius = 57;
  const innerTop = 80 - innerRadius; // 23
  const innerDiameter = innerRadius * 2; // 114
  /*
   * `useId()` 사용 이유:
   * SVG의 `<clipPath id="...">`와 `<linearGradient id="...">`는 HTML 문서 전체(Global DOM)에서
   * 고유 ID로 참조된다. 하드코딩 ID를 쓰면 화면에 게이지가 2개 이상 렌더링될 때 ID 충돌이 일어난다.
   * React `useId()`로 인스턴스별 충돌 없는 ID를 생성해 클리핑 경계 오류를 원천 차단한다.
   */
  const liquidClipId = useId();

  // 최초 마운트 시 물높이가 0%에서 현재 비율까지 부드럽게 차오르는 CSS 트랜지션을 유도하기 위해
  // 첫 애니메이션 프레임 이후 mounted를 true로 전환한다.
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    const raf = window.requestAnimationFrame(() => setMounted(true));
    return () => window.cancelAnimationFrame(raf);
  }, []);

  const hasBudget = totalBudget > 0;
  const { status, rawPercent, excessFraction } = getBudgetPaceStatus({
    year,
    month,
    totalExpense,
    totalBudget,
  });

  const isOverBudget = status === 'over';
  const isCaution = status === 'caution';
  const usageRatio = hasBudget ? totalExpense / totalBudget : 0;
  const isStrictOver = hasBudget && isOverBudget;
  const isNearlyFull = hasBudget && !isStrictOver && usageRatio >= 0.85;
  const exactPct = hasBudget ? (usageRatio * 100).toFixed(1) : '0.0';

  const fillFraction = !hasBudget
    ? 0
    : isOverBudget
      ? 1
      : Math.min(Math.max(usageRatio, 0), 1);

  const animatedFillFraction = mounted ? fillFraction : 0;
  // 수위 Y좌표: SVG는 위쪽이 0이므로 0%일 때 하단(innerTop + innerDiameter), 100%일 때 상단(innerTop)에 위치한다.
  // 100% 이상 초과 시에는 파도가 원 천장을 넘쳐 흐르는 느낌을 주기 위해 `innerTop - 6`까지 끌어올린다.
  const waterLevelY = isStrictOver
    ? innerTop - 6
    : innerTop + (1 - animatedFillFraction) * innerDiameter;

  // SVG 원형 게이지 원리: 둘레 길이 전체를 점선 간격(strokeDasharray)으로 잡고,
  // dashOffset만큼 시작점을 뒤로 밀면 정확히 `fillFraction` 비율만큼의 호(Arc)만 그려진다.
  const dashOffset = circumference * (1 - fillFraction);
  const excessDashOffset = circumference * (1 - excessFraction);

  const strokeColor = !hasBudget
    ? '#e2e8f0'
    : isOverBudget
      ? '#e11d48'
      : isCaution
        ? '#eab308'
        : '#059669';

  // 설정에서 물 애니메이션을 켰고 예산이 100% 이상일 때만 파열·분출 엔진을 가동한다.
  const isBursting = waterAnimationEnabled && isStrictOver;

  /**
   * [링 파열 구멍 SVG 렌더러]
   * `WaterBurstCanvas`의 5개 분출 노즐 각도(-90°, -19.5°, 153.6°, -136.4°, 35.5°)와
   * 반지름 66 좌표에 정확히 맞춰 링 외벽이 터진 듯한 균열 구멍과 파편을 배치한다.
   */
  const renderRingFractures = () => (
    <g>
      {/* 1. Primary top-center blowout fracture (~12:00 / -90°) */}
      <g transform="translate(80, 14) rotate(-90)">
        <path
          d="M -8 -12 L -2 -16 L 2 -9 L 9 -11 L 6 -3 L 10 4 L 4 11 L -2 15 L -7 8 L -11 2 L -6 -5 Z"
          fill="#881337"
        />
        <path
          d="M -4 -11 L -10 -20 M -2 12 L -8 20 M -7 1 L -14 4 M 4 -10 L 8 -17"
          fill="none"
          stroke="#881337"
          strokeWidth="2.1"
          strokeLinecap="round"
        />
        <g fill="#be123c" className="animate-shard-pop">
          <path d="M 2 -16 Q 6 -19, 7 -13 Q 4 -12, 2 -16 Z" />
          <path d="M 4 14 Q 9 12, 8 17 Q 5 17, 4 14 Z" />
          <path d="M 10 -8 Q 14 -9, 13 -4 Q 10 -5, 10 -8 Z" />
        </g>
      </g>

      {/* 2. Right-upper blowout fracture (~2:15 / -19.5°) */}
      <g transform="translate(142.2, 58.0) rotate(-19.5)">
        <path
          d="M -5 -7 L 0 -10 L 3 -5 L 7 -6 L 5 0 L 8 6 L 2 10 L -4 8 L -7 2 Z"
          fill="#881337"
        />
        <path
          d="M -3 -8 L -8 -13 M -2 9 L -6 14 M -5 1 L -10 -1"
          fill="none"
          stroke="#881337"
          strokeWidth="1.7"
          strokeLinecap="round"
        />
        <g fill="#e11d48" className="animate-shard-pop">
          <path d="M 2 -11 Q 5 -13, 5 -9 Z" />
        </g>
      </g>

      {/* 3. Bottom-left blowout fracture (~8:05 / +153.6°) */}
      <g transform="translate(20.9, 109.4) rotate(153.6)">
        <path
          d="M -5 -7 L 0 -10 L 3 -5 L 7 -6 L 5 0 L 8 6 L 2 10 L -4 8 L -7 2 Z"
          fill="#881337"
        />
        <path
          d="M -3 -8 L -8 -13 M -2 9 L -6 14 M -5 1 L -10 -1"
          fill="none"
          stroke="#881337"
          strokeWidth="1.7"
          strokeLinecap="round"
        />
        <g fill="#e11d48" className="animate-shard-pop">
          <path d="M 6 9 Q 9 8, 8 12 Z" />
        </g>
      </g>

      {/* 4. Upper-left cross-jet fracture (~10:30 / -136.4°) */}
      <g transform="translate(32.2, 34.4) rotate(-136.4)">
        <path
          d="M -4 -6 L 1 -8 L 4 -3 L 7 -1 L 4 5 L -1 7 L -6 3 Z"
          fill="#881337"
        />
        <path
          d="M -2 -6 L -6 -11 M -3 5 L -7 9"
          fill="none"
          stroke="#881337"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </g>

      {/* 5. Lower-right leak fracture (~4:10 / +35.5°) */}
      <g transform="translate(133.7, 118.3) rotate(35.5)">
        <path d="M -3 -4 L 1 -6 L 4 -1 L 2 5 L -3 4 L -5 0 Z" fill="#881337" />
        <path d="M -2 -4 L -6 -8 M -1 4 L -5 8" fill="none" stroke="#881337" strokeWidth="1.4" strokeLinecap="round" />
      </g>
    </g>
  );

  return (
    <div
      onClick={onClick}
      title={onClick ? '터치하여 이번 달 예산 설정' : undefined}
      className={`relative w-48 h-48 flex items-center justify-center transition-all my-1 ${
        onClick ? 'cursor-pointer group' : ''
      }`}
    >
      {/* 내부 원형 수위(물결) 레이어: clipPath로 반지름 57 원 안쪽으로만 마스킹한다. */}
      <svg
        className="absolute inset-0 w-full h-full pointer-events-none"
        viewBox="0 0 160 160"
        aria-hidden="true"
      >
        <defs>
          <clipPath id={liquidClipId}>
            <circle cx="80" cy="80" r={innerRadius} />
          </clipPath>
          <linearGradient id={`${liquidClipId}-blush`} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#ffe4e6" stopOpacity="0.6" />
            <stop offset="100%" stopColor="#fecdd3" stopOpacity="0.88" />
          </linearGradient>
          <linearGradient id={`${liquidClipId}-blush-dark`} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#2c0b18" stopOpacity="0.55" />
            <stop offset="100%" stopColor="#4c0519" stopOpacity="0.7" />
          </linearGradient>
        </defs>
        <g clipPath={`url(#${liquidClipId})`}>
          <circle
            cx="80"
            cy="80"
            r={innerRadius}
            className="fill-[#f8faff] dark:fill-slate-900/75"
          />
          {/* 초과 분출 시 라이트/다크 모드 각각에 맞는 내부 틴트 배경을 적용해 중앙 텍스트 대비를 확보한다. */}
          {isBursting && (
            <>
              <circle
                cx="80"
                cy="80"
                r={innerRadius}
                fill={`url(#${liquidClipId}-blush)`}
                className="dark:hidden"
              />
              <circle
                cx="80"
                cy="80"
                r={innerRadius}
                fill={`url(#${liquidClipId}-blush-dark)`}
                className="hidden dark:block"
              />
            </>
          )}
          {waterAnimationEnabled && hasBudget && fillFraction > 0 && (
            <g
              style={{
                transform: `translateY(${waterLevelY.toFixed(2)}px)`,
                transition: 'transform 900ms cubic-bezier(0.22, 1, 0.36, 1)',
              }}
            >
              <g className="animate-wave-back">
                <path
                  d={WAVE_PATH}
                  fill={strokeColor}
                  fillOpacity={isBursting ? 0.14 : 0.13}
                  transform="translate(0, -2)"
                />
              </g>
              <g className={isStrictOver ? 'animate-wave-overflow' : 'animate-wave-front'}>
                <path
                  d={WAVE_PATH}
                  fill={strokeColor}
                  fillOpacity={isBursting ? 0.2 : 0.21}
                />
              </g>
            </g>
          )}
        </g>
      </svg>

      {/* 외곽 진행률 링: -rotate-90을 적용해 SVG 기본 3시(0°) 시작점을 12시 정각으로 회전한다. */}
      <svg
        className="w-full h-full -rotate-90 transform relative z-10"
        viewBox="0 0 160 160"
      >
        <circle
          cx="80"
          cy="80"
          fill="transparent"
          r={radius}
          className="stroke-[#e2e8f0] dark:stroke-slate-800"
          strokeWidth="13"
        />
        {hasBudget && fillFraction > 0 && (
          <circle
            className="transition-all duration-700"
            cx="80"
            cy="80"
            fill="transparent"
            r={radius}
            stroke={strokeColor}
            strokeDasharray={circumference.toFixed(1)}
            strokeDashoffset={dashOffset.toFixed(1)}
            strokeLinecap={isOverBudget ? 'butt' : 'round'}
            strokeWidth="13"
          />
        )}
        {/* 예산 100%를 초과한 여분은 짙은 와인색 호로 한 겹 더 겹쳐 초과 정도를 직관적으로 보여준다. */}
        {isOverBudget && excessFraction > 0 && (
          <circle
            className="transition-all duration-700"
            cx="80"
            cy="80"
            fill="transparent"
            r={radius}
            stroke="#881337"
            strokeDasharray={circumference.toFixed(1)}
            strokeDashoffset={excessDashOffset.toFixed(1)}
            strokeLinecap="round"
            strokeWidth="13"
          />
        )}
      </svg>

      {/* 임계치 직전(85~99.9%) 실금+물방울 낙하 및 초과(>=100%) 링 파열 구멍 레이어 */}
      {waterAnimationEnabled && (isNearlyFull || isStrictOver) && (
        <svg
          className="absolute inset-0 w-full h-full pointer-events-none overflow-visible z-[15]"
          viewBox="0 0 160 160"
          aria-hidden="true"
        >
          {isNearlyFull && (
            <g>
              <path
                d="M 80 8 L 78.5 12 L 81 15"
                fill="none"
                stroke="#ffffff"
                strokeOpacity={0.65}
                strokeWidth="1.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <g transform="translate(125, 132)" fill={strokeColor}>
                <path
                  d="M 0 -3.8 C 1.7 -1, 2.5 0.7, 2.5 2 A 2.5 2.5 0 1 1 -2.5 2 C -2.5 0.7, -1.7 -1, 0 -3.8 Z"
                  className="animate-drip-one"
                  fillOpacity={0.78}
                />
              </g>
            </g>
          )}

          {isStrictOver && renderRingFractures()}
        </svg>
      )}

      {/* 실시간 Canvas 기반 불규칙 고압 물 분출 파티클 엔진 */}
      <WaterBurstCanvas active={isBursting} />

      <div className="absolute inset-0 z-20 flex flex-col items-center justify-center text-center px-5">
        <span className="text-[11px] text-[#475569] dark:text-slate-300 mb-0.5">총 지출 금액</span>
        <span
          className={`text-[19px] leading-tight font-bold tracking-tight tabular-nums transition-colors ${
            isOverBudget
              ? 'text-[#e11d48] dark:text-rose-300 dark:drop-shadow-[0_1px_2px_rgba(2,6,23,0.9)]'
              : onClick
                ? 'text-[#0f172a] dark:text-slate-100 group-hover:text-[#059669] dark:group-hover:text-emerald-400'
                : 'text-[#0f172a] dark:text-slate-100'
          }`}
        >
          {formatKrw(totalExpense)}
          <span className="text-xs font-normal">원</span>
        </span>

        {hasBudget && (
          <>
            <div
              className={`mt-1 flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border tabular-nums ${
                isOverBudget
                  ? 'bg-rose-50 dark:bg-rose-950/85 text-[#e11d48] dark:text-rose-200 border-rose-100 dark:border-rose-700/70'
                  : isCaution
                    ? 'bg-yellow-50 dark:bg-yellow-950/60 text-yellow-700 dark:text-yellow-300 border-yellow-200 dark:border-yellow-800/60'
                    : 'bg-emerald-50 dark:bg-emerald-950/60 text-[#059669] dark:text-emerald-300 border-emerald-100 dark:border-emerald-800/60'
              }`}
            >
              <span className="material-symbols-outlined text-[12px]">
                {isOverBudget ? 'warning' : isCaution ? 'error_outline' : 'check_circle'}
              </span>
              <span>
                {isOverBudget
                  ? `예산 대비 ${rawPercent}%`
                  : isCaution
                    ? '지출 주의 필요'
                    : '안정적인 소비 중'}
              </span>
            </div>
            <span className="mt-0.5 text-[10px] font-bold tabular-nums text-[#64748b] dark:text-slate-300">
              {exactPct}%
            </span>
          </>
        )}
      </div>
    </div>
  );
};
