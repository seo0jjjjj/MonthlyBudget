/**
 * ============================================================================
 * [시각화 엔진] 고압 수류·물보라·물방울 실시간 2D Canvas 파티클 엔진 (WaterBurstCanvas.tsx)
 * ============================================================================
 * 1. 존재 이유:
 *    예산 100% 이상 초과 시 원형 게이지 외곽 파열 구멍들에서 불규칙적으로 물줄기가 솟구치고
 *    중앙 상단(12시)에서는 간헐천처럼 강하게 뿜어져 나와 좌우로 퍼지는 역동적인 수압 효과를 구현한다.
 * 2. 왜 SVG/CSS 애니메이션 대신 HTML5 Canvas 2D를 선택했는가?:
 *    수백 개(최대 320개)의 불규칙 파티클을 매 프레임 생성·소멸하며 중력/공기저항/좌우 확산 물리 연산을
 *    수행할 때, DOM/SVG 노드를 수백 개씩 생성·삭제하면 브라우저 레이아웃/스타일 재계산 비용으로
 *    심한 프레임 드랍이 발생한다. 단일 `<canvas>` 위에서 `requestAnimationFrame`으로 직접 픽셀을 그리면
 *    DOM 부하 0으로 60fps 물리 시뮬레이션이 가능하다.
 * 3. 다른 모듈과의 관계:
 *    - SpendingRatioGauge.tsx: `isBursting` 상태가 true일 때만 마운트하여 GPU/CPU 자원을 절약한다.
 * 4. 핵심 설계 의도 및 주의사항:
 *    - 각 노즐마다 독립된 랜덤 서지 타이머(`nextEventIn`, `surge`)를 두어 기계적인 일정 분사를 피한다.
 *    - 캔버스 사각형 경계가 잘려 보이지 않도록 매 프레임 끝단에 `destination-in` 타원형 페더 마스크를 덮는다.
 *    - `pointer-events-none`으로 설정해 캔버스가 아래쪽 게이지 클릭 이벤트를 가로채지 않게 한다.
 * ============================================================================
 */
import React, { useEffect, useRef } from 'react';

interface WaterBurstCanvasProps {
  active: boolean;
}

/** 게이지 링 둘레의 각 파열 지점(노즐)을 정의하는 설정 모델 */
interface NozzleConfig {
  angle: number; // 라디안 각도 (-Math.PI/2 = 12시 정각)
  aimOffset: number; // 삐딱하게 찢어진 틈 방향 오프셋
  power: number; // 노즐 크기·출력 가중치
  spread: number; // 분사 원뿔 반각(라디안)
  baseRate: number; // 초당 기본 파티클 생성 개수
  speedMin: number;
  speedMax: number;
  maxLife: number;
  surgeChance: number; // 순간 고압 분출(Big Pop) 확률
  fanSideways?: boolean; // 초기엔 수직 기둥으로 치솟다가 상단에서 좌우로 넓게 퍼지는 간헐천 물리 플래그
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  grow: number;
  kind: 'mist' | 'streak' | 'drop';
  color: string;
  alpha: number;
  gravity: number;
  fanDir: number; // 상승 후 좌우(-1..1)로 갈라져 흩어지는 횡방향 가속 계수
}

/*
 * 5개 비대칭 파열 노즐 배치:
 * 1번(12시 정각)은 대량의 수압이 뿜어져 좌우로 퍼지는 주 간헐천이고,
 * 나머지 2~5번은 서로 다른 각도와 출력으로 불규칙한 보조 누수를 연출한다.
 */
const NOZZLES: NozzleConfig[] = [
  // 1. 중앙 상단 주 파열구 (~12:00 / -90°): 수직 기둥으로 솟은 뒤 좌우로 부채꼴 확산
  {
    angle: -Math.PI / 2,
    aimOffset: 0.01,
    power: 1.24,
    spread: 0.24,
    baseRate: 90,
    speedMin: 82,
    speedMax: 150,
    maxLife: 0.54,
    surgeChance: 0.92,
    fanSideways: true,
  },
  // 2. Right-upper secondary burst (~2:15)
  {
    angle: -0.34,
    aimOffset: -0.05,
    power: 0.78,
    spread: 0.28,
    baseRate: 32,
    speedMin: 64,
    speedMax: 136,
    maxLife: 0.36,
    surgeChance: 0.8,
  },
  // 3. Asymmetric bottom-left burst (~8:05)
  {
    angle: 2.68,
    aimOffset: 0.08,
    power: 0.72,
    spread: 0.32,
    baseRate: 26,
    speedMin: 60,
    speedMax: 126,
    maxLife: 0.35,
    surgeChance: 0.76,
  },
  // 4. Upper-left sharp side jet (~10:30)
  {
    angle: -2.38,
    aimOffset: -0.07,
    power: 0.56,
    spread: 0.2,
    baseRate: 18,
    speedMin: 58,
    speedMax: 114,
    maxLife: 0.31,
    surgeChance: 0.7,
  },
  // 5. Sporadic small lower-right leak (~4:10)
  {
    angle: 0.62,
    aimOffset: 0.05,
    power: 0.45,
    spread: 0.22,
    baseRate: 12,
    speedMin: 46,
    speedMax: 94,
    maxLife: 0.27,
    surgeChance: 0.84,
  },
];

// 고압 수류의 맑은 색감 팔레트: 흰색 포말과 하늘색/아쿠아 계열 물보라 (RGB 채널 문자열로 투명도 조합)
const MIST_COLORS = [
  '255, 255, 255', // crisp white aerated foam
  '224, 242, 254', // #e0f2fe pale sky mist
  '186, 230, 253', // #bae6fd light aqua mist
  '125, 211, 252', // #7dd3fc sky blue vapor
];

const CORE_FOAM_COLORS = [
  '255, 255, 255', // bright white core jet
  '240, 249, 255', // #f0f9ff ice-white stream
  '186, 230, 253', // #bae6fd frothy light blue streak
  '56, 189, 248',  // #38bdf8 aqua water streak
];

const DROP_COLORS = [
  '56, 189, 248',  // #38bdf8 sky blue water droplet
  '14, 165, 233',  // #0ea5e9 deep aqua water droplet
  '125, 211, 252', // #7dd3fc light sky bead
  '224, 242, 254', // #e0f2fe pale frothy bead
];

export const WaterBurstCanvas: React.FC<WaterBurstCanvasProps> = ({ active }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !active) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    /*
     * [HiDPI / 레티나 디스플레이 선명도 보정 원리]
     * 논리적 CSS 크기(340x270) 그대로 캔버스 버퍼 해상도를 설정하면 고해상도(2x/3x) 화면에서
     * 물줄기가 흐릿하게 번져 보인다. 따라서 `devicePixelRatio`(최대 2배 제한으로 성능 균형)를 곱해
     * 물리 픽셀 버퍼를 키운 뒤 `ctx.setTransform(dpr, ...)`로 좌표계를 논리 크기로 매핑한다.
     */
    const width = 340;
    const height = 270;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // 캔버스는 상단 분수 공간을 더 넓게 쓰기 위해 위로 10px 치우쳐 배치되어 있으므로
    // 중심 Y좌표(cy)를 145로 보정하고, SVG 반지름 66을 192/160(1.2배) 축척으로 환산한 79.2를 사용한다.
    const cx = width / 2; // 170
    const cy = 145; // top-[calc(50%-10px)] 위치와 정확히 일치하는 링 중심
    const ringRadius = 79.2; // 66 SVG units * (192px / 160)

    const particles: Particle[] = [];
    const maxParticles = 320;

    // 노즐별 독립 상태(수압 서지, 다음 이벤트 타이머, 각도 떨림, 프레임당 소수점 누적 캐리)
    const nozzleStates = NOZZLES.map((_, idx) => ({
      surge: idx === 0 ? 1.25 : 0.65,
      targetSurge: idx === 0 ? 1.15 : 0.75,
      nextEventIn: 0.05 + idx * 0.12,
      angleJitter: 0,
      carry: 0,
    }));

    /**
     * 지정된 노즐의 링 위 좌표에서 streak(물줄기)/mist(물안개)/drop(물방울) 중 하나의 파티클을 생성한다.
     * `maxParticles` 상한으로 장시간 켜 두어도 메모리와 프레임 시간이 폭증하지 않게 방어한다.
     */
    const spawnParticle = (
      nozzle: NozzleConfig,
      state: (typeof nozzleStates)[number],
      forcedKind?: Particle['kind'],
      speedBoost = 1
    ) => {
      if (particles.length >= maxParticles) return;

      const nx = cx + Math.cos(nozzle.angle) * ringRadius;
      const ny = cy + Math.sin(nozzle.angle) * ringRadius;

      const spreadOffset = (Math.random() - 0.5) * nozzle.spread * (0.85 + state.surge * 0.3);
      const aim = nozzle.angle + nozzle.aimOffset + state.angleJitter + spreadOffset;

      // Balanced blend: ~40% crisp streaks, ~26% soft subtle spray mist, ~34% sharp water droplets
      const roll = Math.random();
      const kind: Particle['kind'] =
        forcedKind ?? (roll < 0.4 ? 'streak' : roll < 0.66 ? 'mist' : 'drop');

      const speed =
        (nozzle.speedMin + Math.random() * (nozzle.speedMax - nozzle.speedMin)) *
        (0.72 + state.surge * 0.32) *
        speedBoost;

      const maxLife = nozzle.maxLife * (0.65 + Math.random() * 0.5);

      const fanDir = nozzle.fanSideways
        ? (spreadOffset >= 0 ? 1 : -1) * (0.5 + Math.random() * 0.95)
        : 0;

      if (kind === 'streak') {
        const color = CORE_FOAM_COLORS[Math.floor(Math.random() * CORE_FOAM_COLORS.length)];
        particles.push({
          x: nx + (Math.random() - 0.5) * 3.5,
          y: ny + (Math.random() - 0.5) * 2.5,
          vx: Math.cos(aim) * speed * 1.12,
          vy: Math.sin(aim) * speed * 1.12,
          life: 0,
          maxLife: maxLife * 0.54,
          size: (1.2 + Math.random() * 1.6) * Math.min(nozzle.power, 1.2),
          grow: 0,
          kind,
          color,
          alpha: 0.78 + Math.random() * 0.2,
          gravity: 115,
          fanDir: fanDir * 0.7,
        });
      } else if (kind === 'mist') {
        const color = MIST_COLORS[Math.floor(Math.random() * MIST_COLORS.length)];
        particles.push({
          x: nx + Math.cos(aim) * (2 + Math.random() * 4),
          y: ny + Math.sin(aim) * (2 + Math.random() * 4),
          vx: Math.cos(aim) * speed * 0.76,
          vy: Math.sin(aim) * speed * 0.76,
          life: 0,
          maxLife: maxLife * 0.92,
          size: (2.0 + Math.random() * 2.4) * Math.min(nozzle.power, 1.2),
          grow: (7.5 + Math.random() * 8.5) * Math.min(nozzle.power, 1.2),
          kind,
          color,
          alpha: 0.25 + Math.random() * 0.17,
          gravity: nozzle.fanSideways ? 62 : 82,
          fanDir,
        });
      } else {
        const color = DROP_COLORS[Math.floor(Math.random() * DROP_COLORS.length)];
        particles.push({
          x: nx + (Math.random() - 0.5) * 4.5,
          y: ny + (Math.random() - 0.5) * 3,
          vx: Math.cos(aim) * speed * (0.9 + Math.random() * 0.35),
          vy: Math.sin(aim) * speed * (0.9 + Math.random() * 0.35),
          life: 0,
          maxLife: maxLife * 1.02,
          size: (1.2 + Math.random() * 1.8) * Math.min(nozzle.power, 1.15),
          grow: 0,
          kind,
          color,
          alpha: 0.82 + Math.random() * 0.16,
          gravity: nozzle.fanSideways ? 215 : 230,
          fanDir: fanDir * 0.92,
        });
      }
    };

    const maskGrad = ctx.createRadialGradient(0, 0, width * 0.34, 0, 0, width * 0.49);
    maskGrad.addColorStop(0, 'rgba(0, 0, 0, 1)');
    maskGrad.addColorStop(0.65, 'rgba(0, 0, 0, 0.85)');
    maskGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');

    let rafId = 0;
    let lastTime = performance.now();

    const tick = (now: number) => {
      if (document.hidden) {
        rafId = 0;
        return;
      }
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      // 이전 프레임 끝에서 'destination-in'을 사용했으므로, 반드시 'source-over'로 복원한 뒤 지우고 그려야 한다.
      ctx.globalCompositeOperation = 'source-over';
      ctx.clearRect(0, 0, width, height);

      for (let i = 0; i < NOZZLES.length; i++) {
        const nozzle = NOZZLES[i];
        const state = nozzleStates[i];

        state.nextEventIn -= dt;
        if (state.nextEventIn <= 0) {
          const isBigPop = Math.random() < nozzle.surgeChance;
          if (isBigPop) {
            state.targetSurge = (i === 0 ? 1.25 : 1.05) + Math.random() * 0.95;
            state.surge = Math.max(state.surge, state.targetSurge * 0.85);
            state.angleJitter = (Math.random() - 0.5) * 0.12;
            state.nextEventIn = 0.14 + Math.random() * 0.34;

            const popCount = Math.round((4 + Math.random() * 6) * nozzle.power);
            for (let p = 0; p < popCount; p++) {
              spawnParticle(
                nozzle,
                state,
                p % 4 === 0 ? 'mist' : p % 2 === 0 ? 'streak' : 'drop',
                1.08
              );
            }
          } else {
            state.targetSurge = (i === 0 ? 0.55 : 0.18) + Math.random() * 0.32;
            state.angleJitter = (Math.random() - 0.5) * 0.06;
            state.nextEventIn = 0.15 + Math.random() * 0.3;
          }
        }

        // 선형 보간(Lerp)으로 수압이 계단식으로 튀지 않고 찰랑거리며 변하도록 부드럽게 추적한다.
        state.surge += (state.targetSurge - state.surge) * Math.min(1, dt * 8);

        // 파열 틈새 입구 바로 앞의 고압 흰색→하늘색 원뿔 분사 코어 플래시
        const nx = cx + Math.cos(nozzle.angle) * ringRadius;
        const ny = cy + Math.sin(nozzle.angle) * ringRadius;
        const coneAim = nozzle.angle + nozzle.aimOffset + state.angleJitter * 0.5;
        const coneLen = (12 + state.surge * 11) * nozzle.power;
        const tipX = nx + Math.cos(coneAim) * coneLen;
        const tipY = ny + Math.sin(coneAim) * coneLen;
        const halfSpread = nozzle.spread * (0.5 + state.surge * 0.12);

        const coneGrad = ctx.createLinearGradient(nx, ny, tipX, tipY);
        coneGrad.addColorStop(
          0,
          `rgba(255, 255, 255, ${Math.min(0.86, 0.44 + state.surge * 0.22).toFixed(3)})`
        );
        coneGrad.addColorStop(
          0.42,
          `rgba(186, 230, 253, ${Math.min(0.5, 0.22 + state.surge * 0.14).toFixed(3)})`
        );
        coneGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');

        ctx.fillStyle = coneGrad;
        ctx.beginPath();
        ctx.moveTo(nx, ny);
        ctx.lineTo(
          nx + Math.cos(coneAim - halfSpread) * coneLen,
          ny + Math.sin(coneAim - halfSpread) * coneLen
        );
        ctx.lineTo(
          nx + Math.cos(coneAim + halfSpread) * coneLen,
          ny + Math.sin(coneAim + halfSpread) * coneLen
        );
        ctx.closePath();
        ctx.fill();

        // 프레임률에 무관하게 일정한 생성량을 유지하기 위해 소수점 누적기(carry) 패턴을 사용한다.
        const rate = nozzle.baseRate * (0.45 + state.surge * 0.78);
        state.carry += rate * dt;
        const emitCount = Math.floor(state.carry);
        state.carry -= emitCount;

        for (let k = 0; k < emitCount; k++) {
          spawnParticle(nozzle, state);
        }
      }

      // O(1) swap-and-pop으로 수명이 다한 파티클 제거
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.life += dt;
        if (p.life >= p.maxLife) {
          const lastIdx = particles.length - 1;
          if (i !== lastIdx) {
            particles[i] = particles[lastIdx];
          }
          particles.pop();
          continue;
        }

        const t = p.life / p.maxLife;
        const drag = p.kind === 'mist' ? 2.5 : p.kind === 'streak' ? 1.5 : 0.9;

        // 12시 주 간헐천 파티클은 수명 14% 이후부터 수직 상승력을 줄이고 좌우로 펼쳐 분수 형태를 만든다.
        if (p.fanDir !== 0 && t > 0.14) {
          p.vx += p.fanDir * 290 * dt;
          p.vy *= Math.max(0, 1 - 3.6 * dt);
        } else {
          p.vx *= Math.max(0, 1 - drag * dt);
          p.vy *= Math.max(0, 1 - drag * dt);
        }

        p.vy += p.gravity * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;

        const fade = t < 0.12 ? t / 0.12 : Math.pow(1 - (t - 0.12) / 0.88, 1.38);
        const alpha = p.alpha * fade;
        if (alpha <= 0.01) continue;

        if (p.kind === 'mist') {
          const r = p.size + p.grow * t;
          const grad = ctx.createRadialGradient(p.x, p.y, r * 0.12, p.x, p.y, r);
          grad.addColorStop(0, `rgba(${p.color}, ${(alpha * 0.78).toFixed(3)})`);
          grad.addColorStop(0.55, `rgba(${p.color}, ${(alpha * 0.36).toFixed(3)})`);
          grad.addColorStop(1, `rgba(${p.color}, 0)`);
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
          ctx.fill();
        } else if (p.kind === 'streak') {
          // 속도 벡터의 역방향으로 선분을 그려 고속으로 튀는 물줄기 잔상(Motion Blur)을 표현한다.
          const speed = Math.hypot(p.vx, p.vy) || 1;
          const len = Math.min(14, Math.max(4, speed * 0.052));
          const ux = p.vx / speed;
          const uy = p.vy / speed;

          ctx.strokeStyle = `rgba(${p.color}, ${alpha.toFixed(3)})`;
          ctx.lineWidth = Math.max(0.7, p.size * (1 - t * 0.4));
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - ux * len, p.y - uy * len);
          ctx.stroke();
        } else {
          // 물방울은 이동 각도(`atan2`)로 회전시킨 타원으로 그려 진행 방향으로 길쭉하게 늘어난 물방울을 표현한다.
          const speed = Math.hypot(p.vx, p.vy) || 1;
          const angle = Math.atan2(p.vy, p.vx);
          const rx = p.size * (1 + Math.min(1.25, speed / 150));
          const ry = p.size * 0.72;

          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(angle);
          ctx.fillStyle = `rgba(${p.color}, ${alpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      /*
       * [외곽 경계 페더링(Feathering) 원리]
       * `destination-in` 모드는 "기존에 그려진 픽셀(Destination)의 RGB 색상은 그대로 두고,
       * 새로 그리는 도형(Source)의 알파 값만 기존 픽셀에 곱해 남기는" 마스킹 연산이다.
       * 중심에서 34% 반경까지는 불투명(알파 1)으로 유지하고 49% 외곽까지 0으로 감쇠시키면
       * 카드 영역이나 캔버스 끝자락에 닿는 물보라가 칼로 자른 듯 끊기지 않고 자연스럽게 사라진다.
       */
      ctx.save();
      ctx.globalCompositeOperation = 'destination-in';
      ctx.translate(width / 2, height / 2);
      ctx.scale(1, height / width);
      ctx.fillStyle = maskGrad;
      ctx.fillRect(-width, -width, width * 2, width * 2);
      ctx.restore();

      rafId = window.requestAnimationFrame(tick);
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else if (!rafId) {
        lastTime = performance.now();
        rafId = window.requestAnimationFrame(tick);
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    if (!document.hidden) {
      rafId = window.requestAnimationFrame(tick);
    }

    // 언마운트 또는 애니메이션 OFF 시 반드시 애니메이션 루프를 취소해 백그라운드 누수를 막는다.
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (rafId) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [active]);

  if (!active) return null;

  return (
    <canvas
      ref={canvasRef}
      className="w-[340px] h-[270px] max-w-none absolute left-1/2 top-[calc(50%-10px)] -translate-x-1/2 -translate-y-1/2 pointer-events-none z-[16]"
      aria-hidden="true"
    />
  );
};
