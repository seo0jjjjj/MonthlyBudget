/**
 * ============================================================================
 * [백엔드 서버] 암호화 엑셀 복호화 API 및 통합 웹 서버 (server.ts)
 * ============================================================================
 * 1. 존재 이유:
 *    카카오뱅크 등에서 내려받은 거래내역 엑셀(.xlsx/.xls)은 개인정보 보호를 위해
 *    MS Office 암호화(OLE/OOXML 암호)가 걸려 있는 경우가 많다. Node.js 환경의
 *    `officecrypto-tool` 복호화 모듈과 `xlsx` 파서를 안정적으로 구동하기 위해
 *    Express 서버를 둔다.
 * 2. 담당 역할 및 책임:
 *    - `/api/excel/parse` 엔드포인트에서 Base64 엑셀 파일과 비밀번호를 받아 복호화 및 시트 행(row) 추출
 *    - 개발 모드에서는 Vite 미들웨어를 직접 마운트하고, 운영 모드에서는 빌드된 `dist` 정적 파일 서빙
 * 3. 다른 모듈과의 관계:
 *    - 프론트엔드 `excelImporter.ts`가 업로드한 파일을 이 서버로 POST 전송한다.
 *    - `officecrypto-tool.d.ts`가 이 파일에서 사용하는 `officecrypto` 모듈의 타입을 보장한다.
 * 4. 구조 분리 이유 및 주의사항:
 *    Vite 개발 서버 설정(`vite.config.ts`) 내부에 Express를 넣으면 빌드 파이프라인과 서버 수명주기가
 *    뒤섞여 배포가 어려워진다. 별도 `server.ts`가 주도권을 갖고 Vite를 미들웨어로 감싸는 구조를 택했다.
 * ============================================================================
 */
/// <reference types="node" />
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import officecrypto from 'officecrypto-tool';
import { PDFParse } from 'pdf-parse';
import * as XLSX from 'xlsx';

/*
 * ESM(ECMAScript Modules) 환경에서는 CommonJS의 `__filename`, `__dirname` 전역 변수가
 * 기본 제공되지 않는다. 따라서 `import.meta.url`을 파일 시스템 경로로 변환해 직접 복원해야
 * 운영 환경에서 `dist/index.html`의 절대 경로를 안전하게 찾을 수 있다.
 */
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

interface ParseExcelBody {
  fileName?: string;
  dataBase64?: string;
  password?: string;
}

interface EmbeddedLedgerTx {
  t?: unknown;
  a?: unknown;
  y?: unknown;
  c?: unknown;
  ts?: unknown;
  m?: unknown;
}

/**
 * [PDF 거래내역 추출기]
 * 1순위: 월간살림(MonthlyBudget)에서 내보낸 PDF 메타데이터(`/Keywords` 내 `MONTHLY_BUDGET_LEDGER_V1:...` 또는 구버전 `CLEAR_BALANCE_LEDGER_V1:...`)를
 *        해독하여 거래처·금액·카테고리·타임스탬프·메모를 100% 무손실 복원한다.
 * 2순위: 외부 텍스트 기반 PDF의 경우 `pdf-parse`로 본문 텍스트를 추출해 날짜/구분/금액 행을 파싱한다.
 */
async function parsePdfToSheets(
  pdfBuffer: Buffer
): Promise<Array<{ name: string; rows: unknown[][] }>> {
  const formatTimestamp = (ms: number): string => {
    const d = new Date(ms);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const min = String(d.getMinutes()).padStart(2, '0');
    const sec = String(d.getSeconds()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd} ${hh}:${min}:${sec}`;
  };

  let embeddedMarker = '';
  const parser = new PDFParse({ data: pdfBuffer });
  try {
    try {
      const infoRes = await parser.getInfo();
      const kw = infoRes?.info?.Keywords;
      if (
        typeof kw === 'string' &&
        (kw.includes('MONTHLY_BUDGET_LEDGER_V1:') || kw.includes('CLEAR_BALANCE_LEDGER_V1:'))
      ) {
        embeddedMarker = kw;
      }
    } catch {
      // Info 추출 실패 시 raw 스캔 또는 텍스트 추출로 폴백한다.
    }

    if (!embeddedMarker) {
      const rawLatin = pdfBuffer.toString('latin1');
      const m = rawLatin.match(
        /(?:MONTHLY_BUDGET_LEDGER_V1|CLEAR_BALANCE_LEDGER_V1):([A-Za-z0-9+/=]+)/
      );
      if (m) embeddedMarker = m[0];
    }

    if (embeddedMarker) {
      const b64 = embeddedMarker
        .split(/(?:MONTHLY_BUDGET_LEDGER_V1|CLEAR_BALANCE_LEDGER_V1):/)[1]
        ?.trim()
        .split(/\s/)[0];
      if (b64) {
        const jsonStr = Buffer.from(b64, 'base64').toString('utf8');
        const parsed = JSON.parse(jsonStr) as {
          transactions?: EmbeddedLedgerTx[];
        };
        if (Array.isArray(parsed?.transactions)) {
          const rows: unknown[][] = [
            ['거래일시', '구분', '거래금액', '내용', '카테고리', '메모'],
          ];
          for (const item of parsed.transactions) {
            const title = typeof item.t === 'string' ? item.t.trim() : '';
            const amount = typeof item.a === 'number' && Number.isFinite(item.a) ? item.a : 0;
            const txType = item.y === 'INCOME' ? '입금' : '출금';
            const category = typeof item.c === 'string' ? item.c.trim() : '';
            const ts =
              typeof item.ts === 'number' && Number.isFinite(item.ts) ? item.ts : Date.now();
            const memo = typeof item.m === 'string' ? item.m.trim() : '';
            if (amount > 0 && title) {
              rows.push([formatTimestamp(ts), txType, amount, title, category, memo]);
            }
          }
          if (rows.length > 1) {
            return [{ name: 'MonthlyBudget_PDF', rows }];
          }
        }
      }
    }

    // 일반 텍스트 기반 PDF 폴백 파싱
    const textResult = await parser.getText();
    const lines = String(textResult?.text ?? '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const nowYear = new Date().getFullYear();
    const fallbackRows: unknown[][] = [['거래일시', '구분', '거래금액', '내용']];

    for (const line of lines) {
      const dateMatch = line.match(
        /(?:(\d{4})[.\-/])?(\d{1,2})[.\-/](\d{1,2})(?:\s+(\d{1,2}):(\d{2}))?/
      );
      const amountMatch = line.match(/([+-])?\s*([0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)\s*원/);
      if (!dateMatch || !amountMatch) continue;

      const y = dateMatch[1] ? Number(dateMatch[1]) : nowYear;
      const m = Number(dateMatch[2]);
      const d = Number(dateMatch[3]);
      const hh = dateMatch[4] ? dateMatch[4].padStart(2, '0') : '12';
      const mm = dateMatch[5] ? dateMatch[5] : '00';
      const amt = Number(amountMatch[2].replace(/,/g, ''));
      if (!Number.isFinite(amt) || amt <= 0) continue;

      const isIncome =
        amountMatch[1] === '+' || /수입|입금|급여|환급/.test(line);
      const cleanedTitle = line
        .replace(dateMatch[0], '')
        .replace(amountMatch[0], '')
        .replace(/\b(수입|지출|입금|출금|결제)\b/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 40);

      fallbackRows.push([
        `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')} ${hh}:${mm}:00`,
        isIncome ? '입금' : '출금',
        amt,
        cleanedTitle || (isIncome ? 'PDF 수입' : 'PDF 지출'),
      ]);
    }

    return fallbackRows.length > 1 ? [{ name: 'PDF_Import', rows: fallbackRows }] : [];
  } finally {
    await parser.destroy().catch(() => {});
  }
}

/**
 * [서버 팩토리] Express 앱 인스턴스를 구성하고 개발/운영 분기 미들웨어를 연결한 뒤 서버를 기동한다.
 * - 호출 시점: 모듈 최상단에서 즉시 1회 호출된다.
 * - 비동기(async)인 이유: 개발 모드에서만 `vite`를 동적 임포트(`await import('vite')`)해야 하며,
 *   운영 빌드 시에는 `vite`가 번들에 포함되지 않도록 지연 로딩하기 위함이다.
 */
async function createApp() {
  const app = express();

  // 엑셀 파일의 Base64 문자열은 원본 바이너리보다 약 33% 커지므로 대용량 명세서도
  // 무리 없이 수용할 수 있도록 JSON 본문 허용 한도를 기본값(100kb)에서 25mb로 상향한다.
  app.use(express.json({ limit: '25mb' }));

  /**
   * [API 라우트] POST /api/excel/parse
   * 1. 해결하려는 문제: 클라이언트에서 전송한 일반 또는 비밀번호 암호화 엑셀 파일을 읽어
   *    모든 시트 이름과 2차원 배열(`rows`) JSON으로 변환해 반환한다.
   * 2. 내부 동작 흐름:
   *    (1) Base64 입력 유효성 및 빈 버퍼 검증
   *    (2) `officecrypto.isEncrypted`로 암호화 여부 판별 → 비밀번호 누락/오류 시 구체적 `errorCode` 응답
   *    (3) `XLSX.read`로 통합 문서 파싱 (`cellDates: false, raw: true`로 날짜 시리얼/원본 값 보존)
   *    (4) 각 시트를 2차원 행 배열(`header: 1`)로 변환해 클라이언트의 유연한 헤더 탐지기에 넘긴다.
   */
  app.post('/api/excel/parse', async (req, res) => {
    try {
      const body = (req.body || {}) as ParseExcelBody;
      const dataBase64 = typeof body.dataBase64 === 'string' ? body.dataBase64 : '';
      const password = typeof body.password === 'string' ? body.password : '';

      if (!dataBase64) {
        res.status(400).json({
          errorCode: 'MISSING_FILE',
          message: '업로드된 엑셀 파일 데이터가 없습니다.',
        });
        return;
      }

      // 1단계: Base64 문자열을 Node.js 바이너리 Buffer로 복원한다.
      const rawBuffer = Buffer.from(dataBase64, 'base64');
      if (rawBuffer.length === 0) {
        res.status(400).json({
          errorCode: 'EMPTY_FILE',
          message: '빈 파일입니다. 올바른 엑셀 파일을 선택해주세요.',
        });
        return;
      }

      // 2단계: 암호화된 엑셀인지 먼저 판별한다.
      // CSV 등 비표준 포맷은 `isEncrypted` 내부에서 예외를 던질 수 있으므로 false로 안전하게 폴백한다.
      let plainBuffer: Buffer = rawBuffer;
      let encrypted = false;
      try {
        encrypted = officecrypto.isEncrypted(rawBuffer);
      } catch {
        encrypted = false;
      }

      if (encrypted) {
        if (!password) {
          res.status(400).json({
            errorCode: 'PASSWORD_REQUIRED',
            message: '비밀번호로 보호된 엑셀 파일입니다. 비밀번호를 입력해주세요.',
          });
          return;
        }
        try {
          // 복호화 결과가 Uint8Array일 수 있으므로 SheetJS 호환을 위해 Buffer로 래핑한다.
          plainBuffer = Buffer.from(await officecrypto.decrypt(rawBuffer, { password }));
        } catch {
          res.status(400).json({
            errorCode: 'INVALID_PASSWORD',
            message: '비밀번호가 일치하지 않거나 복호화할 수 없는 형식입니다.',
          });
          return;
        }
      }

      // 3단계: PDF / CSV / Excel 통합 분기 파싱
      const isPdfFile =
        plainBuffer.subarray(0, 5).toString('ascii') === '%PDF-' ||
        (typeof body.fileName === 'string' && /\.pdf$/i.test(body.fileName.trim()));

      if (isPdfFile) {
        const sheets = await parsePdfToSheets(plainBuffer);
        res.json({ sheets, fileKind: 'pdf' });
        return;
      }

      // BOM이 없는 UTF-8 한글 CSV나 EUC-KR CSV를 `type: 'buffer'`로 그대로 넘기면
      // SheetJS가 Latin1로 오인해 한글이 깨지므로, CSV 확장자는 명시적으로 문자열 디코딩 후 `type: 'string'`으로 읽는다.
      const isCsvFile =
        !encrypted &&
        typeof body.fileName === 'string' &&
        /\.csv$/i.test(body.fileName.trim());

      let workbook: XLSX.WorkBook;
      if (isCsvFile) {
        let csvText: string;
        try {
          csvText = new TextDecoder('utf-8', { fatal: true }).decode(plainBuffer);
        } catch {
          csvText = new TextDecoder('euc-kr').decode(plainBuffer);
        }
        csvText = csvText.replace(/^\uFEFF/, '');
        workbook = XLSX.read(csvText, {
          type: 'string',
          cellDates: false,
          raw: true,
        });
      } else {
        // 날짜 변환(`cellDates: false`)과 서식 가공(`raw: true`)을 끄는 이유:
        // 은행마다 날짜 문자열과 엑셀 숫자 시리얼 포맷이 제각각이므로, 원본 셀 값을 그대로 받아
        // 프론트엔드 `excelImporter.ts`가 일관된 규칙으로 로컬 시간대 해석을 수행하기 위함이다.
        workbook = XLSX.read(plainBuffer, {
          type: 'buffer',
          cellDates: false,
          raw: true,
        });
      }

      const sheets = workbook.SheetNames.map((name) => {
        const sheet = workbook.Sheets[name];
        const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
          header: 1, // 첫 줄을 객체 키로 쓰지 않고 순수 2차원 배열로 반환 (상단 안내문이 있는 은행 파일 대응)
          raw: true,
          defval: '', // 빈 셀이 undefined로 빠지면서 열 인덱스(colIndex)가 밀리는 현상 방지
        });
        return { name, rows };
      });

      res.json({ sheets, fileKind: isCsvFile ? 'csv' : 'excel' });
    } catch {
      res.status(500).json({
        errorCode: 'PARSE_FAILED',
        message: '파일을 읽는 중 오류가 발생했습니다. 파일 형식을 확인해주세요.',
      });
    }
  });

  // 4단계: 실행 환경(개발 vs 운영)에 따른 프론트엔드 서빙 분기
  if (!isProduction) {
    // 개발 환경: 별도 포트를 열지 않고 Express 내부에 Vite를 미들웨어로 연결해
    // 프론트엔드(React)와 백엔드(/api/*)가 단일 포트(3000)에서 CORS 없이 통신하도록 구성한다.
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    // 운영 환경: 사전 빌드된 정적 산출물(dist)을 제공하고,
    // 알 수 없는 경로는 SPA 라우팅을 위해 index.html로 폴백한다.
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Not found');
      }
    });
  }

  // 컨테이너/프록시 환경에서 외부 접근이 가능하도록 루프백(localhost)이 아닌 '0.0.0.0'에 바인딩한다.
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MonthlyBudget server listening on http://0.0.0.0:${PORT}`);
  });
}

createApp();
