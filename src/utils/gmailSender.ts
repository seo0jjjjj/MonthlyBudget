/**
 * ============================================================================
 * [외부 API 연동] Gmail REST API를 통한 PDF 첨부 이메일 전송 유틸리티 (gmailSender.ts)
 * ============================================================================
 * 1. 이 모듈이 존재하는 이유:
 *    Gmail REST API의 `users/me/messages/send` 엔드포인트는 일반 JSON 필드가 아니라,
 *    RFC 2822 표준 포맷의 원시(Raw) 이메일 메시지를 base64url로 인코딩한 문자열을 요구합니다.
 *    따라서 PDF 바이너리를 첨부 파일로 묶는 MIME `multipart/mixed` 조립기와
 *    발송 API 호출부를 전담 모듈로 분리했습니다.
 *
 * 2. 보안 및 인코딩 설계 포인트:
 *    - 헤더 인젝션(CRLF Injection) 방지: 수신자 이메일, 제목, 파일명에 포함된 모든 `\r`, `\n` 문자를
 *      제거해 임의의 SMTP 헤더가 삽입되는 것을 원천 차단합니다.
 *    - RFC 2047 UTF-8 Base64 인코딩: 한글 메일 제목과 첨부 파일명이 메일 클라이언트에서 깨지지 않도록
 *      `=?UTF-8?B?...?=` 규격으로 감쌉니다.
 *    - `crypto.getRandomValues` 기반 랜덤 바운더리: 첨부 본문과 바운더리 문자열이 충돌하지 않도록 합니다.
 *    - 인증 만료 구분(`GmailAuthExpiredError`): HTTP 401/403 응답 시 재로그인이 필요함을 UI에 알립니다.
 * ============================================================================
 */

export class GmailAuthExpiredError extends Error {
  constructor(message = 'Gmail 인증이 만료되었습니다. Google 계정으로 다시 로그인해 주세요.') {
    super(message);
    this.name = 'GmailAuthExpiredError';
  }
}

export interface SendPdfEmailParams {
  accessToken: string;
  toEmail: string;
  subject: string;
  bodyText: string;
  pdfFileName: string;
  pdfBase64: string;
}

export interface SendPdfEmailResult {
  messageId: string;
  threadId?: string;
}

/** 제어 문자(\r, \n)를 제거해 이메일 헤더 인젝션 공격을 방지합니다. */
function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

/** UTF-8 문자열을 Base64로 인코딩합니다 (`TextEncoder` 기반, 한글 100% 안전). */
function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/** RFC 2047 UTF-8 Base64 인코딩 워드 형식으로 변환해 한글 제목/파일명 깨짐을 방지합니다. */
function encodeRfc2047Utf8(text: string): string {
  const clean = sanitizeHeaderValue(text);
  return `=?UTF-8?B?${utf8ToBase64(clean)}?=`;
}

/** Base64 문자열을 MIME 표준(RFC 2045)에 맞춰 76자 단위로 줄바꿈합니다. */
function wrapBase64Lines(base64: string): string {
  const clean = base64.replace(/\s+/g, '');
  const lines: string[] = [];
  for (let i = 0; i < clean.length; i += 76) {
    lines.push(clean.slice(i, i + 76));
  }
  return lines.join('\r\n');
}

/** 일반 Base64 또는 바이너리 문자열을 Gmail API 요구 형식인 base64url(`-`, `_`, 패딩 제거)로 변환합니다. */
function stringToBase64Url(rawAsciiOrUtf8: string): string {
  return utf8ToBase64(rawAsciiOrUtf8)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

/** 암호학적으로 안전한 난수로 MIME multipart boundary 문자열을 생성합니다. */
function createMimeBoundary(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `----=_MonthlyBudget_PDF_${hex}`;
}

/**
 * RFC 2822 `multipart/mixed` 원시 이메일 문자열을 조립합니다.
 * - 순수 ASCII 헤더와 Base64 본문으로만 구성되므로 전송 과정에서 문자 깨짐이 발생하지 않습니다.
 */
export function buildPdfMimeMessage(params: Omit<SendPdfEmailParams, 'accessToken'>): string {
  const safeTo = sanitizeHeaderValue(params.toEmail);
  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(safeTo)) {
    throw new Error('올바른 수신 이메일 주소가 아닙니다.');
  }

  const safeSubject = encodeRfc2047Utf8(params.subject);
  const safeFileNameAsciiFallback = sanitizeHeaderValue(params.pdfFileName).replace(
    /[^\x20-\x7E]/g,
    '_'
  );
  const safeFileNameEncoded = encodeRfc2047Utf8(params.pdfFileName);
  const boundary = createMimeBoundary();

  const lines = [
    `To: ${safeTo}`,
    `Subject: ${safeSubject}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    wrapBase64Lines(utf8ToBase64(params.bodyText)),
    '',
    `--${boundary}`,
    `Content-Type: application/pdf; name="${safeFileNameAsciiFallback}"`,
    `Content-Disposition: attachment; filename="${safeFileNameEncoded}"`,
    'Content-Transfer-Encoding: base64',
    '',
    wrapBase64Lines(params.pdfBase64),
    '',
    `--${boundary}--`,
  ];

  return lines.join('\r\n');
}

/**
 * 조립된 PDF 첨부 이메일을 사용자의 Gmail 계정을 통해 발송합니다.
 * 호출 전 반드시 사용자에게 명시적 확인 모달을 통해 발송 동의를 받아야 합니다.
 */
export async function sendPdfViaGmail(
  params: SendPdfEmailParams
): Promise<SendPdfEmailResult> {
  if (!params.accessToken) {
    throw new GmailAuthExpiredError();
  }

  const mimeMessage = buildPdfMimeMessage({
    toEmail: params.toEmail,
    subject: params.subject,
    bodyText: params.bodyText,
    pdfFileName: params.pdfFileName,
    pdfBase64: params.pdfBase64,
  });

  const raw = stringToBase64Url(mimeMessage);

  const response = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw }),
  });

  if (response.status === 401 || response.status === 403) {
    throw new GmailAuthExpiredError(
      'Gmail 전송 권한이 만료되었거나 허용되지 않았습니다. Google 계정으로 다시 로그인해 주세요.'
    );
  }

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const apiMsg =
      typeof payload?.error?.message === 'string'
        ? payload.error.message
        : `Gmail 전송 실패 (HTTP ${response.status})`;
    throw new Error(apiMsg);
  }

  return {
    messageId: String(payload?.id ?? ''),
    threadId: typeof payload?.threadId === 'string' ? payload.threadId : undefined,
  };
}
