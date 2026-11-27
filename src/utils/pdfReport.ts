/**
 * ============================================================================
 * [PDF 생성 엔진] 고해상도 한글 지원 월간 가계부 A4 PDF 리포트 빌더 (pdfReport.ts)
 * ============================================================================
 * 1. 이 모듈이 존재하는 이유:
 *    - `jsPDF`의 내장 폰트(Helvetica 등)는 한글(Hangul) 글리프를 지원하지 않아
 *      한국어 가맹점명·카테고리를 그대로 출력하면 글자가 깨집니다.
 *    - 또한 `html2canvas`는 Tailwind CSS v4가 사용하는 `oklch()` 색상 문법을 파싱하지
 *      못해 런타임 오류를 내는 경우가 많습니다.
 *    - 따라서 브라우저가 이미 로드한 한글 웹폰트(`Pretendard`, 시스템 고딕)를 활용하는
 *      고해상도 HTML5 Canvas 2D 렌더러로 A4 페이지를 직접 그린 뒤, `jsPDF`로 다중 페이지
 *      PDF 바이너리를 조립하는 방식을 채택했습니다.
 *
 * 2. 담당 역할 및 책임:
 *    - 월간 요약 KPI(총 지출, 총 수입, 목표 예산, 잔여/초과 금액) 카드 렌더링
 *    - 카테고리별 지출 비중 가로 막대 차트 렌더링 (선택 옵션)
 *    - 거래 상세 내역 테이블 자동 다중 페이지네이션(Pagination) 및 페이지 번호 표기
 *    - 기기 다운로드용 `Blob`과 Gmail 첨부용 청크 Base64 문자열 동시 생성
 *
 * 3. 주의사항:
 *    - `arrayBufferToBase64`는 대용량 PDF에서도 콜 스택 오버플로가 나지 않도록
 *      32KB(`0x8000`) 청크 단위로 안전하게 변환합니다.
 * ============================================================================
 */
import { jsPDF } from 'jspdf';
import { LedgerTransaction, MonthlySummary } from '../types/ledger';
import { formatKrw } from './kakaoBankParser';

export interface PdfReportOptions {
  summary: MonthlySummary;
  monthlyBudget: number;
  includeCategories?: boolean;
  includeTransactions?: boolean;
}

export interface GeneratedPdfReport {
  fileName: string;
  blob: Blob;
  base64: string;
  sizeBytes: number;
  pageCount: number;
}

// A4 비율(210mm x 297mm)에 맞춘 고해상도 캔버스 기준 해상도 (~150 DPI)
const PAGE_W = 1240;
const PAGE_H = 1754;
const MARGIN_X = 72;
const CONTENT_W = PAGE_W - MARGIN_X * 2;
const FOOTER_Y = PAGE_H - 48;
const MAX_BODY_Y = PAGE_H - 96;
const FONT_FAMILY =
  '"Pretendard", "Apple SD Gothic Neo", "Noto Sans KR", "Malgun Gothic", sans-serif';

/** 대용량 PDF ArrayBuffer를 콜 스택 초과 없이 Base64로 안전 인코딩합니다. */
function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/** 캔버스 위에 둥근 사각형을 그리는 헬퍼 함수입니다. */
function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill?: string,
  stroke?: string,
  lineWidth = 1.5
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();

  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

/** 지정 폭(`maxWidth`)을 초과하는 긴 상호명을 말줄임표(`…`)로 깔끔하게 자릅니다. */
function truncateCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let trimmed = text;
  while (trimmed.length > 1 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}…`;
}

function formatDateTime(ms: number): string {
  const d = new Date(ms);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${mm}.${dd} ${hh}:${min}`;
}

function createBlankPageCanvas(): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} {
  const canvas = document.createElement('canvas');
  canvas.width = PAGE_W;
  canvas.height = PAGE_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('PDF 렌더링을 위한 2D 캔버스 컨텍스트를 생성하지 못했습니다.');
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, PAGE_W, PAGE_H);
  ctx.textBaseline = 'top';
  return { canvas, ctx };
}

/** 연속 페이지(2페이지 이상) 상단에 작은 이어보기 헤더와 테이블 컬럼 제목을 그립니다. */
function drawContinuationHeader(
  ctx: CanvasRenderingContext2D,
  year: number,
  month: number
): number {
  ctx.fillStyle = '#059669';
  ctx.font = `700 20px ${FONT_FAMILY}`;
  ctx.textAlign = 'left';
  ctx.fillText(`월간살림 · ${year}년 ${month}월 가계부 리포트 (계속)`, MARGIN_X, 56);

  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(MARGIN_X, 92);
  ctx.lineTo(PAGE_W - MARGIN_X, 92);
  ctx.stroke();

  return 118;
}

/** 거래 내역 테이블 헤더 행을 그리고 다음 Y 좌표를 반환합니다. */
function drawTableHeader(ctx: CanvasRenderingContext2D, y: number): number {
  drawRoundedRect(ctx, MARGIN_X, y, CONTENT_W, 44, 10, '#f1f5f9');
  ctx.fillStyle = '#475569';
  ctx.font = `700 18px ${FONT_FAMILY}`;

  ctx.textAlign = 'left';
  ctx.fillText('일시', MARGIN_X + 16, y + 12);
  ctx.fillText('구분', MARGIN_X + 160, y + 12);
  ctx.fillText('카테고리', MARGIN_X + 245, y + 12);
  ctx.fillText('거래처 / 내용', MARGIN_X + 415, y + 12);

  ctx.textAlign = 'right';
  ctx.fillText('금액', PAGE_W - MARGIN_X - 18, y + 12);

  return y + 52;
}

/** 거래 내역 단일 행(Row)을 그립니다. */
function drawTransactionRow(
  ctx: CanvasRenderingContext2D,
  tx: LedgerTransaction,
  y: number,
  zebra: boolean
): number {
  const rowH = 48;
  if (zebra) {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(MARGIN_X, y, CONTENT_W, rowH);
  }

  ctx.strokeStyle = '#f1f5f9';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(MARGIN_X, y + rowH);
  ctx.lineTo(PAGE_W - MARGIN_X, y + rowH);
  ctx.stroke();

  const isIncome = tx.type === 'INCOME';

  ctx.textAlign = 'left';
  ctx.fillStyle = '#64748b';
  ctx.font = `500 17px ${FONT_FAMILY}`;
  ctx.fillText(formatDateTime(tx.timestampMillis), MARGIN_X + 16, y + 14);

  ctx.fillStyle = isIncome ? '#059669' : '#e11d48';
  ctx.font = `700 17px ${FONT_FAMILY}`;
  ctx.fillText(isIncome ? '수입' : '지출', MARGIN_X + 160, y + 14);

  ctx.fillStyle = '#334155';
  ctx.font = `600 17px ${FONT_FAMILY}`;
  ctx.fillText(truncateCanvasText(ctx, tx.category, 150), MARGIN_X + 245, y + 14);

  ctx.fillStyle = '#0f172a';
  ctx.font = `600 18px ${FONT_FAMILY}`;
  ctx.fillText(truncateCanvasText(ctx, tx.title, 440), MARGIN_X + 415, y + 14);

  ctx.textAlign = 'right';
  ctx.fillStyle = isIncome ? '#059669' : '#e11d48';
  ctx.font = `700 18px ${FONT_FAMILY}`;
  ctx.fillText(
    `${isIncome ? '+' : '-'}${formatKrw(tx.amount)}원`,
    PAGE_W - MARGIN_X - 18,
    y + 14
  );

  return y + rowH;
}

/**
 * [메인 PDF 생성 함수]
 * 선택된 월의 가계부 데이터를 다중 페이지 A4 PDF로 조립하여 반환합니다.
 * - `document.fonts?.ready`를 대기해 웹폰트(Pretendard)가 로드된 상태에서 캔버스를 그립니다.
 */
export async function generateMonthlyLedgerPdf(
  options: PdfReportOptions
): Promise<GeneratedPdfReport> {
  const {
    summary,
    monthlyBudget,
    includeCategories = true,
    includeTransactions = true,
  } = options;

  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // 웹폰트 대기 실패 시 시스템 기본 한글 고딕 폰트로 진행합니다.
    }
  }

  const pages: HTMLCanvasElement[] = [];
  let current = createBlankPageCanvas();
  pages.push(current.canvas);

  const ensureSpace = (neededHeight: number, repeatTableHeader = false): number => {
    if (y + neededHeight <= MAX_BODY_Y) return y;
    current = createBlankPageCanvas();
    pages.push(current.canvas);
    let nextY = drawContinuationHeader(current.ctx, summary.year, summary.month);
    if (repeatTableHeader) {
      nextY = drawTableHeader(current.ctx, nextY);
    }
    return nextY;
  };

  let y = 56;

  // 1. 상단 리포트 타이틀 배너
  drawRoundedRect(current.ctx, MARGIN_X, y, CONTENT_W, 128, 22, '#059669');
  current.ctx.textAlign = 'left';
  current.ctx.fillStyle = '#d1fae5';
  current.ctx.font = `600 18px ${FONT_FAMILY}`;
  current.ctx.fillText('월간살림 · MonthlyBudget 가계부 리포트', MARGIN_X + 32, y + 26);

  current.ctx.fillStyle = '#ffffff';
  current.ctx.font = `800 38px ${FONT_FAMILY}`;
  current.ctx.fillText(`${summary.year}년 ${summary.month}월 소비 결산`, MARGIN_X + 32, y + 58);

  const now = new Date();
  const generatedAt = `${now.getFullYear()}.${String(now.getMonth() + 1).padStart(
    2,
    '0'
  )}.${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(
    2,
    '0'
  )}:${String(now.getMinutes()).padStart(2, '0')}`;
  current.ctx.textAlign = 'right';
  current.ctx.fillStyle = '#ecfdf5';
  current.ctx.font = `500 17px ${FONT_FAMILY}`;
  current.ctx.fillText(`생성일시: ${generatedAt}`, PAGE_W - MARGIN_X - 32, y + 32);
  current.ctx.fillText(
    `총 ${summary.transactions.length}건 내역`,
    PAGE_W - MARGIN_X - 32,
    y + 62
  );

  y += 156;

  // 2. 핵심 KPI 요약 4카드 (총 지출, 총 수입, 목표 예산, 남은 예산)
  const hasBudget = monthlyBudget > 0;
  const remaining = monthlyBudget - summary.totalExpense;
  const budgetPct = hasBudget
    ? `${((summary.totalExpense / monthlyBudget) * 100).toFixed(1)}%`
    : '미설정';

  const kpis = [
    {
      label: '총 지출',
      value: `${formatKrw(summary.totalExpense)}원`,
      sub: `지출 ${summary.transactions.filter((t) => t.type === 'EXPENSE').length}건`,
      color: '#e11d48',
      bg: '#fff1f2',
      border: '#fecdd3',
    },
    {
      label: '총 수입',
      value: `${formatKrw(summary.totalIncome)}원`,
      sub: `수입 ${summary.transactions.filter((t) => t.type === 'INCOME').length}건`,
      color: '#059669',
      bg: '#ecfdf5',
      border: '#a7f3d0',
    },
    {
      label: '목표 예산',
      value: hasBudget ? `${formatKrw(monthlyBudget)}원` : '미설정',
      sub: hasBudget ? `예산 대비 ${budgetPct}` : '목표 예산 없음',
      color: '#0f172a',
      bg: '#f8fafc',
      border: '#e2e8f0',
    },
    {
      label: remaining < 0 && hasBudget ? '예산 초과' : '남은 예산',
      value: hasBudget
        ? `${remaining < 0 ? '-' : ''}${formatKrw(Math.abs(remaining))}원`
        : `${formatKrw(summary.totalIncome - summary.totalExpense)}원`,
      sub: hasBudget ? (remaining < 0 ? '목표 초과 지출' : '여유 예산') : '순수입 - 지출',
      color: remaining < 0 && hasBudget ? '#e11d48' : '#059669',
      bg: '#f8fafc',
      border: '#e2e8f0',
    },
  ];

  const cardGap = 16;
  const cardW = (CONTENT_W - cardGap * 3) / 4;
  const cardH = 122;
  kpis.forEach((kpi, idx) => {
    const cx = MARGIN_X + idx * (cardW + cardGap);
    drawRoundedRect(current.ctx, cx, y, cardW, cardH, 16, kpi.bg, kpi.border, 1.5);
    current.ctx.textAlign = 'left';
    current.ctx.fillStyle = '#475569';
    current.ctx.font = `600 17px ${FONT_FAMILY}`;
    current.ctx.fillText(kpi.label, cx + 18, y + 18);

    current.ctx.fillStyle = kpi.color;
    current.ctx.font = `800 24px ${FONT_FAMILY}`;
    current.ctx.fillText(truncateCanvasText(current.ctx, kpi.value, cardW - 36), cx + 18, y + 48);

    current.ctx.fillStyle = '#64748b';
    current.ctx.font = `500 15px ${FONT_FAMILY}`;
    current.ctx.fillText(kpi.sub, cx + 18, y + 86);
  });

  y += cardH + 34;

  // 3. 카테고리별 지출 구성 섹션
  if (includeCategories) {
    current.ctx.textAlign = 'left';
    current.ctx.fillStyle = '#0f172a';
    current.ctx.font = `800 24px ${FONT_FAMILY}`;
    current.ctx.fillText('카테고리별 지출 비중', MARGIN_X, y);
    y += 40;

    if (summary.categoryBreakdown.length === 0) {
      drawRoundedRect(current.ctx, MARGIN_X, y, CONTENT_W, 72, 14, '#f8fafc', '#e2e8f0');
      current.ctx.fillStyle = '#64748b';
      current.ctx.font = `500 18px ${FONT_FAMILY}`;
      current.ctx.textAlign = 'center';
      current.ctx.fillText('이번 달 지출 내역이 없습니다.', PAGE_W / 2, y + 25);
      y += 96;
    } else {
      for (const item of summary.categoryBreakdown) {
        y = ensureSpace(56);
        current.ctx.textAlign = 'left';
        current.ctx.fillStyle = item.color;
        current.ctx.beginPath();
        current.ctx.arc(MARGIN_X + 8, y + 11, 6, 0, Math.PI * 2);
        current.ctx.fill();

        current.ctx.fillStyle = '#0f172a';
        current.ctx.font = `700 18px ${FONT_FAMILY}`;
        current.ctx.fillText(item.category, MARGIN_X + 24, y);

        current.ctx.textAlign = 'right';
        current.ctx.fillStyle = '#334155';
        current.ctx.font = `700 18px ${FONT_FAMILY}`;
        current.ctx.fillText(
          `${item.pct}% · ${formatKrw(item.amount)}원`,
          PAGE_W - MARGIN_X,
          y
        );

        drawRoundedRect(current.ctx, MARGIN_X, y + 28, CONTENT_W, 12, 6, '#e2e8f0');
        const fillW = Math.max(14, Math.round((CONTENT_W * Math.min(100, item.pct)) / 100));
        drawRoundedRect(current.ctx, MARGIN_X, y + 28, fillW, 12, 6, item.color);
        y += 54;
      }
      y += 18;
    }
  }

  // 4. 상세 거래 내역 테이블 섹션
  if (includeTransactions) {
    y = ensureSpace(130);
    current.ctx.textAlign = 'left';
    current.ctx.fillStyle = '#0f172a';
    current.ctx.font = `800 24px ${FONT_FAMILY}`;
    current.ctx.fillText(
      `상세 거래 내역 (${summary.transactions.length}건)`,
      MARGIN_X,
      y
    );
    y += 40;

    if (summary.transactions.length === 0) {
      drawRoundedRect(current.ctx, MARGIN_X, y, CONTENT_W, 80, 14, '#f8fafc', '#e2e8f0');
      current.ctx.fillStyle = '#64748b';
      current.ctx.font = `500 18px ${FONT_FAMILY}`;
      current.ctx.textAlign = 'center';
      current.ctx.fillText('기록된 거래 내역이 없습니다.', PAGE_W / 2, y + 28);
    } else {
      y = drawTableHeader(current.ctx, y);
      summary.transactions.forEach((tx, index) => {
        y = ensureSpace(48, true);
        y = drawTransactionRow(current.ctx, tx, y, index % 2 === 1);
      });
    }
  }

  // 5. 각 페이지 하단 바닥글(페이지 번호) 삽입
  const totalPages = pages.length;
  pages.forEach((pageCanvas, idx) => {
    const pCtx = pageCanvas.getContext('2d');
    if (!pCtx) return;
    pCtx.strokeStyle = '#e2e8f0';
    pCtx.lineWidth = 1;
    pCtx.beginPath();
    pCtx.moveTo(MARGIN_X, FOOTER_Y - 14);
    pCtx.lineTo(PAGE_W - MARGIN_X, FOOTER_Y - 14);
    pCtx.stroke();

    pCtx.textAlign = 'left';
    pCtx.fillStyle = '#94a3b8';
    pCtx.font = `500 15px ${FONT_FAMILY}`;
    pCtx.fillText('월간살림 · MonthlyBudget 가계부', MARGIN_X, FOOTER_Y);

    pCtx.textAlign = 'right';
    pCtx.fillText(`${idx + 1} / ${totalPages}`, PAGE_W - MARGIN_X, FOOTER_Y);
  });

  // 6. jsPDF로 A4 PDF 문서 조립 (JPEG 0.92 압축으로 선명도와 Gmail 첨부 용량을 모두 확보)
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  // 기존 거래 불러오기(Excel/CSV/PDF 통합 파서)에서 100% 정확히 복원할 수 있도록
  // 거래 목록 메타데이터를 PDF /Keywords 필드에 순수 ASCII Base64로 함께 기록한다.
  try {
    const portablePayload = {
      v: 1,
      year: summary.year,
      month: summary.month,
      transactions: summary.transactions.map((tx) => ({
        t: tx.title,
        a: tx.amount,
        y: tx.type,
        c: tx.category,
        ts: tx.timestampMillis,
        m: tx.memo || '',
        dk: tx.dedupKey,
      })),
    };
    const jsonBytes = new TextEncoder().encode(JSON.stringify(portablePayload));
    const chunkSize = 0x8000;
    let bin = '';
    for (let i = 0; i < jsonBytes.length; i += chunkSize) {
      bin += String.fromCharCode(...jsonBytes.subarray(i, i + chunkSize));
    }
    const encodedPayload = btoa(bin);
    doc.setProperties({
      title: `${summary.year}년 ${summary.month}월 가계부 리포트`,
      subject: `MonthlyBudget ${summary.year}-${String(summary.month).padStart(2, '0')}`,
      author: 'MonthlyBudget',
      keywords: `MONTHLY_BUDGET_LEDGER_V1:${encodedPayload}`,
    });
  } catch {
    // 메타데이터 기록 실패 시에도 PDF 생성 자체는 정상 진행합니다.
  }

  pages.forEach((pageCanvas, idx) => {
    if (idx > 0) doc.addPage();
    const imgData = pageCanvas.toDataURL('image/jpeg', 0.92);
    doc.addImage(imgData, 'JPEG', 0, 0, 210, 297, undefined, 'FAST');
  });

  const ab = doc.output('arraybuffer');
  const blob = new Blob([ab], { type: 'application/pdf' });
  const base64 = arrayBufferToBase64(ab);
  const fileName = `MonthlyBudget_${summary.year}_${String(summary.month).padStart(2, '0')}.pdf`;

  return {
    fileName,
    blob,
    base64,
    sizeBytes: ab.byteLength,
    pageCount: totalPages,
  };
}

/**
 * 생성된 PDF 리포트를 브라우저 다운로드 또는 Android APK 네이티브 Downloads 폴더로 저장합니다.
 */
export function savePdfReportToDevice(report: GeneratedPdfReport): void {
  if (typeof window === 'undefined') return;

  type SaveBridge = {
    saveBase64File?: (fileName: string, mimeType: string, base64Data: string) => boolean;
  };
  const win = window as unknown as {
    MonthlyBudgetAndroid?: SaveBridge;
    ClearBalanceAndroid?: SaveBridge;
  };
  const androidBridge = win.MonthlyBudgetAndroid ?? win.ClearBalanceAndroid;
  if (androidBridge?.saveBase64File) {
    const saved = androidBridge.saveBase64File(
      report.fileName,
      'application/pdf',
      report.base64
    );
    if (saved) return;
  }

  const blobUrl = URL.createObjectURL(report.blob);
  const anchor = document.createElement('a');
  anchor.href = blobUrl;
  anchor.download = report.fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
}
