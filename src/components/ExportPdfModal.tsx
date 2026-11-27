/**
 * ============================================================================
 * [모달] 월간 가계부 PDF 내보내기 및 Gmail 나에게 보내기 (ExportPdfModal.tsx)
 * ============================================================================
 * 1. 이 모듈이 존재하는 이유:
 *    사용자가 선택한 연·월의 가계부 결산 내역을 깔끔한 A4 PDF 파일로 내려받거나,
 *    Google 계정 로그인 후 자신의 Gmail 주소로 직접 PDF 첨부 메일을 발송할 수 있게 합니다.
 *
 * 2. 로그인 유지 및 보안 설계 원칙:
 *    - Firebase Authentication(`browserLocalPersistence`)을 통해 한 번 로그인한 Google 계정은
 *      모달을 닫거나 페이지를 새로고침해도 유지됩니다.
 *    - OAuth 액세스 토큰은 웹 스토리지에 저장하지 않고 런타임 메모리에만 유지하며,
 *      새로고침 후 전송 시에는 `ensureGmailAccessToken()`으로 무음 갱신 또는 즉시 재승인합니다.
 *    - Gmail 발송 직전에는 반드시 확인 단계(`showSendConfirm`)를 거쳐 사용자 동의를 받습니다.
 *    - 저장/전송이 완료되면 `onExportNotify`를 호출해 토스트와 안드로이드 시스템 상단 알림을 함께 띄웁니다.
 * ============================================================================
 */
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileText,
  LogOut,
  Mail,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { MonthlySummary } from '../types/ledger';
import { GmailAuthExpiredError, sendPdfViaGmail } from '../utils/gmailSender';
import {
  clearCachedGmailToken,
  ensureGmailAccessToken,
  getConnectedGoogleEmail,
  googleSignInForGmail,
  googleSignOut,
  initGmailAuth,
} from '../utils/googleGmailAuth';
import { formatKrw } from '../utils/kakaoBankParser';
import { generateMonthlyLedgerPdf, savePdfReportToDevice } from '../utils/pdfReport';

export interface PdfExportNotifyPayload {
  kind: 'download' | 'gmail';
  fileName: string;
  toEmail?: string;
  pageCount: number;
  txCount: number;
}

interface ExportPdfModalProps {
  summary: MonthlySummary;
  monthlyBudget: number;
  onToast: (msg: string) => void;
  onExportNotify?: (payload: PdfExportNotifyPayload) => void;
  onClose: () => void;
}

export const ExportPdfModal: React.FC<ExportPdfModalProps> = ({
  summary,
  monthlyBudget,
  onToast,
  onExportNotify,
  onClose,
}) => {
  const [includeCategories, setIncludeCategories] = useState(true);
  const [includeTransactions, setIncludeTransactions] = useState(true);

  const [connectedEmail, setConnectedEmail] = useState<string | null>(() =>
    getConnectedGoogleEmail()
  );
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  const [isDownloading, setIsDownloading] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [showSendConfirm, setShowSendConfirm] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [sentReceipt, setSentReceipt] = useState<{
    toEmail: string;
    fileName: string;
    pageCount: number;
    sizeKb: number;
  } | null>(null);

  /**
   * 마운트 시 Firebase Auth 지속 세션을 구독합니다.
   * 의도적으로 로그아웃하지 않는 한 새로고침 이후에도 연결된 Google 계정을 유지합니다.
   */
  useEffect(() => {
    const unsubscribe = initGmailAuth((authedUser, _hasToken, persistedEmail) => {
      setConnectedEmail(authedUser?.email ?? persistedEmail ?? getConnectedGoogleEmail());
    });
    return () => unsubscribe();
  }, []);

  const reportFileName = `MonthlyBudget_${summary.year}_${String(summary.month).padStart(
    2,
    '0'
  )}.pdf`;
  const emailSubject = `[월간살림] ${summary.year}년 ${summary.month}월 가계부 리포트 (PDF)`;

  const handleGoogleLogin = async () => {
    if (isLoggingIn) return;
    setIsLoggingIn(true);
    setStatusError(null);
    try {
      const result = await googleSignInForGmail();
      setConnectedEmail(result.user.email ?? getConnectedGoogleEmail());
      onToast(`${result.user.email ?? 'Google 계정'} 로그인 완료 (계속 유지됨)`);
    } catch (err) {
      const msg =
        err instanceof Error && err.message.includes('popup-closed')
          ? 'Google 로그인이 취소되었습니다.'
          : err instanceof Error
            ? err.message
            : 'Google 로그인에 실패했습니다.';
      setStatusError(msg);
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    setShowSendConfirm(false);
    setSentReceipt(null);
    setStatusError(null);
    await googleSignOut();
    setConnectedEmail(null);
    onToast('Google 계정 연결이 해제되었습니다.');
  };

  /** 기기에 PDF 파일로 즉시 다운로드하고 토스트 + Notification Panel 알림을 기록합니다. */
  const handleDownloadPdf = async () => {
    if (isDownloading || isSending) return;
    setIsDownloading(true);
    setStatusError(null);
    try {
      const report = await generateMonthlyLedgerPdf({
        summary,
        monthlyBudget,
        includeCategories,
        includeTransactions,
      });

      savePdfReportToDevice(report);

      if (onExportNotify) {
        onExportNotify({
          kind: 'download',
          fileName: report.fileName,
          pageCount: report.pageCount,
          txCount: summary.transactions.length,
        });
      } else {
        onToast(`${report.fileName} (${report.pageCount}쪽) 저장 완료`);
      }
    } catch (err) {
      setStatusError(
        err instanceof Error ? err.message : 'PDF 파일을 생성하지 못했습니다.'
      );
    } finally {
      setIsDownloading(false);
    }
  };

  /** 1단계: 발송 전 반드시 명시적 확인 다이얼로그를 엽니다. */
  const handleRequestSend = () => {
    setStatusError(null);
    setSentReceipt(null);
    const currentEmail = connectedEmail ?? getConnectedGoogleEmail();
    if (!currentEmail) {
      setStatusError('Gmail로 보내려면 먼저 Google 계정으로 로그인해 주세요.');
      return;
    }
    setConnectedEmail(currentEmail);
    setShowSendConfirm(true);
  };

  /**
   * 2단계: 사용자가 확인 다이얼로그에서 "전송 확인"을 클릭한 뒤에만
   * 메모리 토큰 확인(필요 시 무음 갱신) -> PDF 생성 -> Gmail 발송을 수행합니다.
   */
  const handleConfirmSendGmail = async () => {
    if (isSending) return;

    setIsSending(true);
    setStatusError(null);
    try {
      const { email, user: authedUser, accessToken } = await ensureGmailAccessToken();
      const toEmail = email || authedUser?.email || connectedEmail || '';
      if (!toEmail) {
        throw new Error('로그인된 Google 계정의 이메일 주소를 확인할 수 없습니다.');
      }
      setConnectedEmail(toEmail);

      const report = await generateMonthlyLedgerPdf({
        summary,
        monthlyBudget,
        includeCategories,
        includeTransactions,
      });

      const remaining = monthlyBudget - summary.totalExpense;
      const bodyLines = [
        `안녕하세요, 월간살림(MonthlyBudget)입니다.`,
        ``,
        `${summary.year}년 ${summary.month}월 가계부 PDF 리포트를 보내드립니다.`,
        ``,
        `[요약 정보]`,
        `- 기간: ${summary.year}년 ${summary.month}월`,
        `- 총 지출: ${formatKrw(summary.totalExpense)}원`,
        `- 총 수입: ${formatKrw(summary.totalIncome)}원`,
        monthlyBudget > 0
          ? `- 목표 예산: ${formatKrw(monthlyBudget)}원 (${
              remaining < 0
                ? `${formatKrw(Math.abs(remaining))}원 초과`
                : `잔여 ${formatKrw(remaining)}원`
            })`
          : `- 목표 예산: 미설정`,
        `- 포함 거래 내역: ${summary.transactions.length}건`,
        ``,
        `자세한 카테고리 비중과 거래 내역은 첨부된 ${report.fileName} 파일을 확인해 주세요.`,
        `(이 PDF는 설정 > 거래내역 불러오기에서 언제든 다시 복원할 수 있습니다.)`,
      ].join('\n');

      await sendPdfViaGmail({
        accessToken,
        toEmail,
        subject: emailSubject,
        bodyText: bodyLines,
        pdfFileName: report.fileName,
        pdfBase64: report.base64,
      });

      setShowSendConfirm(false);
      setSentReceipt({
        toEmail,
        fileName: report.fileName,
        pageCount: report.pageCount,
        sizeKb: Math.max(1, Math.round(report.sizeBytes / 1024)),
      });

      if (onExportNotify) {
        onExportNotify({
          kind: 'gmail',
          fileName: report.fileName,
          toEmail,
          pageCount: report.pageCount,
          txCount: summary.transactions.length,
        });
      } else {
        onToast(`${toEmail} 주소로 PDF 메일을 전송했습니다.`);
      }
    } catch (err) {
      setShowSendConfirm(false);
      if (err instanceof GmailAuthExpiredError) {
        clearCachedGmailToken();
      }
      setStatusError(
        err instanceof Error ? err.message : 'Gmail 발송 중 오류가 발생했습니다.'
      );
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[440px] max-h-[90vh] flex flex-col bg-[#faf8ff] dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl shadow-2xl border border-[#eaedff] dark:border-slate-800 overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-4 bg-white dark:bg-slate-900 border-b border-[#eaedff] dark:border-slate-800 flex items-center justify-between flex-shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-[#059669] dark:text-emerald-400 flex items-center justify-center">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-[#0f172a] dark:text-slate-100">
                PDF 리포트 내보내기
              </h2>
              <p className="text-[11px] text-[#64748b] dark:text-slate-400">
                {summary.year}년 {summary.month}월 결산 · 기기 저장 또는 내 Gmail로 전송
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="PDF 내보내기 닫기"
            className="min-w-[40px] min-h-[40px] -mr-1 rounded-full flex items-center justify-center text-[#64748b] dark:text-slate-400 hover:bg-[#eaedff] dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 space-y-3.5 overflow-y-auto">
          {/* Monthly Snapshot Card */}
          <div className="bg-white dark:bg-slate-800/80 rounded-2xl p-3.5 border border-[#eaedff] dark:border-slate-700/70 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[#0f172a] dark:text-slate-100">
                내보낼 월간 요약 ({summary.year}년 {summary.month}월)
              </span>
              <span className="px-2 py-0.5 rounded-full bg-[#f2f3ff] dark:bg-slate-700 text-[#475569] dark:text-slate-300 text-[11px] font-bold tabular-nums">
                총 {summary.transactions.length}건
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs tabular-nums">
              <div className="bg-[#f2f3ff]/80 dark:bg-slate-900/70 rounded-xl p-2.5">
                <span className="text-[11px] text-[#64748b] dark:text-slate-400 block">
                  총 지출
                </span>
                <span className="font-bold text-[#e11d48] dark:text-rose-400 text-sm">
                  {formatKrw(summary.totalExpense)}원
                </span>
              </div>
              <div className="bg-[#f2f3ff]/80 dark:bg-slate-900/70 rounded-xl p-2.5">
                <span className="text-[11px] text-[#64748b] dark:text-slate-400 block">
                  총 수입
                </span>
                <span className="font-bold text-[#059669] dark:text-emerald-400 text-sm">
                  {formatKrw(summary.totalIncome)}원
                </span>
              </div>
            </div>

            {/* PDF Section Checkboxes */}
            <div className="pt-1 space-y-1.5 border-t border-[#eaedff] dark:border-slate-700/70">
              <label className="flex items-center gap-2 text-xs text-[#334155] dark:text-slate-300 cursor-pointer select-none py-0.5">
                <input
                  type="checkbox"
                  checked={includeCategories}
                  onChange={(e) => setIncludeCategories(e.target.checked)}
                  className="w-4 h-4 accent-[#059669] rounded"
                />
                <span>카테고리별 지출 비중 그래프 포함</span>
              </label>
              <label className="flex items-center gap-2 text-xs text-[#334155] dark:text-slate-300 cursor-pointer select-none py-0.5">
                <input
                  type="checkbox"
                  checked={includeTransactions}
                  onChange={(e) => setIncludeTransactions(e.target.checked)}
                  className="w-4 h-4 accent-[#059669] rounded"
                />
                <span>상세 거래 내역 전체 표 포함 ({summary.transactions.length}건)</span>
              </label>
            </div>

            <button
              type="button"
              disabled={isDownloading || isSending}
              onClick={handleDownloadPdf}
              className="w-full min-h-[42px] py-2.5 rounded-xl bg-[#eaedff] dark:bg-slate-700 hover:bg-[#dae2fd] dark:hover:bg-slate-600 text-[#0f172a] dark:text-slate-100 font-bold text-xs flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
            >
              <Download className="w-4 h-4 text-[#059669] dark:text-emerald-400" />
              <span>{isDownloading ? 'PDF 생성 중...' : `기기에 PDF 저장 (${reportFileName})`}</span>
            </button>
          </div>

          {/* Gmail Self-Send Card */}
          <div className="bg-white dark:bg-slate-800/80 rounded-2xl p-4 border border-[#eaedff] dark:border-slate-700/70 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-[#e11d48] dark:text-rose-400 flex items-center justify-center flex-shrink-0">
                  <Mail className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-[#0f172a] dark:text-slate-100">
                    Gmail로 나에게 PDF 보내기
                  </h3>
                  <p className="text-[11px] text-[#64748b] dark:text-slate-400 truncate">
                    한 번 로그인하면 계정 연결 상태가 계속 유지됩니다
                  </p>
                </div>
              </div>
            </div>

            {!connectedEmail ? (
              <div className="space-y-2.5">
                <p className="text-[11px] leading-relaxed text-[#475569] dark:text-slate-300 bg-[#f2f3ff] dark:bg-slate-900/70 rounded-xl p-3">
                  본인의 Gmail 계정으로 PDF 파일을 직접 발송하려면 Google 계정 로그인이 필요합니다. 메일 전송 권한만 요청하며 기존 메일은 읽지 않습니다.
                </p>
                {/* Official Google Sign-In Button Styling */}
                <button
                  type="button"
                  disabled={isLoggingIn}
                  onClick={handleGoogleLogin}
                  className="gsi-material-button w-full h-11 px-4 rounded-xl bg-white dark:bg-slate-900 border border-[#dadce0] dark:border-slate-600 hover:bg-[#f8f9fa] dark:hover:bg-slate-800 active:scale-[0.99] transition-all shadow-2xs flex items-center justify-center gap-3 disabled:opacity-50"
                >
                  <div className="w-[18px] h-[18px] flex-shrink-0" aria-hidden="true">
                    <svg
                      version="1.1"
                      xmlns="http://www.w3.org/2000/svg"
                      viewBox="0 0 48 48"
                      style={{ display: 'block' }}
                    >
                      <path
                        fill="#EA4335"
                        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                      />
                      <path
                        fill="#4285F4"
                        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                      />
                      <path
                        fill="#34A853"
                        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                      />
                      <path fill="none" d="M0 0h48v48H0z" />
                    </svg>
                  </div>
                  <span className="text-xs font-semibold text-[#1f1f1f] dark:text-slate-100">
                    {isLoggingIn ? 'Google 계정 연결 중...' : 'Sign in with Google'}
                  </span>
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {/* Connected Account Info + Compact Logout Button */}
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60">
                  <div className="min-w-0">
                    <span className="text-[10px] font-bold text-[#059669] dark:text-emerald-400 block">
                      연결된 Gmail (로그아웃 전까지 유지됨)
                    </span>
                    <span className="text-xs font-bold text-[#0f172a] dark:text-slate-100 truncate block">
                      {connectedEmail}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="px-2 py-1 rounded-md bg-white/90 dark:bg-slate-900 border border-[#dae2fd] dark:border-slate-700 text-[10px] font-medium text-[#64748b] dark:text-slate-400 hover:text-[#e11d48] dark:hover:text-rose-400 inline-flex items-center gap-1 flex-shrink-0 transition-colors"
                  >
                    <LogOut className="w-2.5 h-2.5" />
                    <span>로그아웃</span>
                  </button>
                </div>

                {/* Explicit User Confirmation Dialog (MANDATORY before Gmail send) */}
                {showSendConfirm ? (
                  <div className="rounded-2xl p-3.5 bg-amber-50/90 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700/60 space-y-2.5">
                    <div className="flex items-start gap-2">
                      <ShieldCheck className="w-4 h-4 text-amber-700 dark:text-amber-400 flex-shrink-0 mt-0.5" />
                      <div className="text-xs text-[#0f172a] dark:text-slate-100 space-y-1">
                        <span className="font-bold block">
                          Gmail로 PDF 리포트를 전송할까요?
                        </span>
                        <p className="text-[11px] text-[#475569] dark:text-slate-300 leading-relaxed">
                          수신자: <strong className="text-[#0f172a] dark:text-white">{connectedEmail}</strong>
                          <br />
                          제목: {emailSubject}
                          <br />
                          첨부: {reportFileName} ({summary.transactions.length}건 포함)
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={isSending}
                        onClick={() => setShowSendConfirm(false)}
                        className="flex-1 py-2 rounded-xl bg-white dark:bg-slate-800 border border-[#dae2fd] dark:border-slate-700 text-xs font-bold text-[#475569] dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700"
                      >
                        취소
                      </button>
                      <button
                        type="button"
                        disabled={isSending}
                        onClick={handleConfirmSendGmail}
                        className="flex-[2] py-2 rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-xs font-bold shadow-sm inline-flex items-center justify-center gap-1.5 disabled:opacity-55"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>{isSending ? 'PDF 생성 및 전송 중...' : '전송 확인'}</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={isDownloading || isSending}
                    onClick={handleRequestSend}
                    className="w-full min-h-[44px] py-2.5 rounded-xl bg-[#059669] hover:bg-[#047857] disabled:opacity-45 text-white font-bold text-xs shadow-sm active:scale-[0.99] transition-all flex items-center justify-center gap-1.5"
                  >
                    <Send className="w-4 h-4" />
                    <span>{connectedEmail}로 PDF 보내기</span>
                  </button>
                )}
              </div>
            )}

            {statusError && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/60 text-xs text-[#e11d48] dark:text-rose-300 font-medium flex items-start gap-2">
                <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                <span>{statusError}</span>
              </div>
            )}

            {sentReceipt && (
              <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/60 text-xs text-[#047857] dark:text-emerald-300 flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 flex-shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold block">Gmail 전송 완료!</span>
                  <span className="text-[11px] opacity-90">
                    {sentReceipt.toEmail} · {sentReceipt.fileName} ({sentReceipt.pageCount}쪽,{' '}
                    {sentReceipt.sizeKb} KB)
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
