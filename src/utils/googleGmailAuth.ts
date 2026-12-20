/**
 * ============================================================================
 * [인증 유틸리티] Firebase Auth 기반 Google Workspace(Gmail) 로그인 유지 및 토큰 관리 (googleGmailAuth.ts)
 * ============================================================================
 * 1. 이 모듈이 존재하는 이유:
 *    - 사용자가 한 번 Google 계정으로 로그인하면, 페이지를 새로고침하거나 앱을 다시 열어도
 *      사용자가 의도적으로 '로그아웃' 버튼을 누르지 않는 이상 로그인 계정 상태를 영구 유지합니다.
 *    - 보안 원칙에 따라 OAuth `accessToken`은 `localStorage`/`sessionStorage`에 저장하지 않고
 *      자바스크립트 런타임 메모리에만 보관합니다.
 *
 * 2. 재로그인 없는 자동 토큰 갱신 원리:
 *    - 앱 시작 시 `auth.authStateReady()`로 Firebase Auth IndexedDB 영속 세션을 복원한 뒤,
 *      Google Identity Services(GIS) 스크립트를 미리 로드하고 `prompt: 'none'` + `hint: email`로
 *      무음 토큰 발급(`trySilentGmailToken`)을 선제 시도합니다.
 *    - 메일 발송 시점에 메모리 토큰이 비었거나 만료 직전(50분 경과)이면 무음 갱신을 우선
 *      실행하고, 브라우저 쿠키 정책 등으로 무음이 차단된 경우에만 최소 동의 팝업을 사용합니다.
 * ============================================================================
 */
import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  setPersistence,
  signInWithPopup,
  User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

/** 최소 권한 원칙(Least Privilege)에 따라 메일 발송 권한만 요청합니다. */
export const GMAIL_SCOPES = ['https://www.googleapis.com/auth/gmail.send'] as const;

const STORAGE_CONNECTED_HINT_KEY = 'clear_balance_gmail_account_hint_v1';
const TOKEN_TTL_SAFE_MS = 50 * 60 * 1000;

const apiKey = import.meta.env.VITE_FIREBASE_API_KEY?.trim();
const auth = apiKey
  ? getAuth(getApps().length > 0 ? getApp() : initializeApp({ ...firebaseConfig, apiKey }))
  : null;

const persistencePromise = auth
  ? setPersistence(auth, browserLocalPersistence).catch(() => {
      // 일부 프라이빗 브라우징/테스트 환경 폴백
    })
  : Promise.resolve();

function requireGmailAuth() {
  if (!auth) {
    throw new Error('이 빌드에는 Gmail 연동이 설정되어 있지 않습니다. VITE_FIREBASE_API_KEY를 설정한 뒤 다시 빌드해 주세요.');
  }
  return auth;
}

let isSigningIn = false;
// OAuth 액세스 토큰과 만료 시각은 오직 런타임 RAM(메모리)에만 보관합니다 (웹 스토리지 저장 금지).
let cachedAccessToken: string | null = null;
let cachedTokenExpiresAt = 0;
let gsiScriptPromise: Promise<boolean> | null = null;
let silentRefreshPromise: Promise<string | null> | null = null;

function saveConnectedAccountHint(email: string | null | undefined): void {
  try {
    if (email) {
      localStorage.setItem(STORAGE_CONNECTED_HINT_KEY, email);
    }
  } catch {
    // 스토리지 예외 무시
  }
}

function loadConnectedAccountHint(): string | null {
  try {
    return localStorage.getItem(STORAGE_CONNECTED_HINT_KEY);
  } catch {
    return null;
  }
}

function clearConnectedAccountHint(): void {
  try {
    localStorage.removeItem(STORAGE_CONNECTED_HINT_KEY);
  } catch {
    // 스토리지 예외 무시
  }
}

function hasValidCachedToken(): boolean {
  return Boolean(cachedAccessToken && Date.now() < cachedTokenExpiresAt);
}

/** Firebase Auth 영속 세션(IndexedDB) 복원이 완료될 때까지 대기합니다. */
export async function waitForGoogleAuthReady(): Promise<User | null> {
  if (!auth) return null;
  await persistencePromise;
  if (typeof auth.authStateReady === 'function') {
    await auth.authStateReady();
  }
  return auth.currentUser;
}

/** Google Identity Services(GIS) 스크립트를 필요 시점에만 지연 로드합니다. */
export function loadGsiScript(): Promise<boolean> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve(false);
  }
  const win = window as unknown as { google?: { accounts?: { oauth2?: unknown } } };
  if (win.google?.accounts?.oauth2) {
    return Promise.resolve(true);
  }
  if (gsiScriptPromise) return gsiScriptPromise;

  gsiScriptPromise = new Promise<boolean>((resolve) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.head.appendChild(script);
  });
  return gsiScriptPromise;
}

/**
 * Firebase Auth 상태 변화를 구독합니다.
 * - 로그인된 `user`가 복원되면 즉시 GIS 스크립트를 예열하고 무음 토큰 발급을 시도합니다.
 * - 사용자가 의도적으로 `googleSignOut()`을 호출하기 전까지 연결 계정 힌트를 유지합니다.
 */
export const initGmailAuth = (
  onAuthChange: (user: User | null, hasToken: boolean, connectedEmail: string | null) => void
) => {
  if (!auth) {
    onAuthChange(null, false, null);
    return () => {};
  }
  void waitForGoogleAuthReady().then((readyUser) => {
    if (readyUser?.email) {
      saveConnectedAccountHint(readyUser.email);
      if (!hasValidCachedToken()) {
        void trySilentGmailToken(readyUser.email);
      }
    }
  });

  return onAuthStateChanged(auth, (user: User | null) => {
    if (user?.email) {
      saveConnectedAccountHint(user.email);
      if (!hasValidCachedToken() && !isSigningIn) {
        void trySilentGmailToken(user.email).then((tok) => {
          onAuthChange(user, Boolean(tok), user.email);
        });
      }
      onAuthChange(user, hasValidCachedToken(), user.email);
    } else {
      if (!isSigningIn) {
        cachedAccessToken = null;
        cachedTokenExpiresAt = 0;
      }
      onAuthChange(null, false, loadConnectedAccountHint());
    }
  });
};

/**
 * 사용자 클릭 이벤트 컨텍스트에서 Google 로그인 팝업을 열고
 * `gmail.send` 스코프가 포함된 액세스 토큰을 메모리에 저장합니다.
 */
export const googleSignInForGmail = async (loginHint?: string): Promise<{
  user: User;
  accessToken: string;
}> => {
  const firebaseAuth = requireGmailAuth();
  try {
    isSigningIn = true;
    await persistencePromise;
    const popupProvider = new GoogleAuthProvider();
    for (const scope of GMAIL_SCOPES) {
      popupProvider.addScope(scope);
    }
    popupProvider.setCustomParameters(
      loginHint ? { login_hint: loginHint } : { prompt: 'select_account' }
    );

    const result = await signInWithPopup(firebaseAuth, popupProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Google 계정에서 Gmail 전송 권한 토큰을 받지 못했습니다.');
    }

    cachedAccessToken = credential.accessToken;
    cachedTokenExpiresAt = Date.now() + TOKEN_TTL_SAFE_MS;
    if (result.user.email) {
      saveConnectedAccountHint(result.user.email);
    }
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
};

interface GisOAuth2Api {
  initTokenClient: (cfg: {
    client_id: string;
    scope: string;
    hint?: string;
    prompt?: string;
    callback: (resp: { access_token?: string; error?: string; expires_in?: number }) => void;
    error_callback?: () => void;
  }) => { requestAccessToken: (overrideConfig?: { prompt?: string; hint?: string }) => void };
}

function requestGisToken(params: {
  clientId: string;
  loginHint?: string | null;
  prompt: 'none' | '';
  timeoutMs: number;
}): Promise<string | null> {
  const win = window as unknown as {
    google?: { accounts?: { oauth2?: GisOAuth2Api } };
  };
  const oauth2 = win.google?.accounts?.oauth2;
  if (!oauth2) return Promise.resolve(null);

  return new Promise<string | null>((resolve) => {
    let settled = false;
    const finish = (token: string | null) => {
      if (settled) return;
      settled = true;
      resolve(token);
    };
    const timer = window.setTimeout(() => finish(null), params.timeoutMs);

    try {
      const tokenClient = oauth2.initTokenClient({
        client_id: params.clientId,
        scope: GMAIL_SCOPES.join(' '),
        hint: params.loginHint || undefined,
        prompt: params.prompt,
        callback: (resp) => {
          window.clearTimeout(timer);
          if (resp?.access_token) {
            const ttlMs =
              resp.expires_in && resp.expires_in > 120
                ? (resp.expires_in - 120) * 1000
                : TOKEN_TTL_SAFE_MS;
            cachedAccessToken = resp.access_token;
            cachedTokenExpiresAt = Date.now() + ttlMs;
            finish(resp.access_token);
          } else {
            finish(null);
          }
        },
        error_callback: () => {
          window.clearTimeout(timer);
          finish(null);
        },
      });
      tokenClient.requestAccessToken({
        prompt: params.prompt,
        hint: params.loginHint || undefined,
      });
    } catch {
      window.clearTimeout(timer);
      finish(null);
    }
  });
}

/**
 * 팝업 없이 무음(`prompt: 'none'`)으로 Gmail 액세스 토큰 갱신을 시도합니다.
 * 이미 로그인된 계정(`loginHint`)으로 동의가 완료된 경우 새로고침 후에도 재로그인 없이 토큰을 재발급받습니다.
 */
export const trySilentGmailToken = async (loginHint?: string | null): Promise<string | null> => {
  if (!auth) return null;
  if (hasValidCachedToken()) return cachedAccessToken;
  if (silentRefreshPromise) return silentRefreshPromise;

  const clientId = (firebaseConfig as { oAuthClientId?: string }).oAuthClientId;
  if (!clientId) return null;

  silentRefreshPromise = (async () => {
    const readyUser = await waitForGoogleAuthReady();
    const targetHint = loginHint ?? readyUser?.email ?? loadConnectedAccountHint();
    if (!targetHint) return null;

    const loaded = await loadGsiScript();
    if (!loaded) return null;

    // 1차: 완전 무음(`prompt: 'none'`) 시도
    const noneToken = await requestGisToken({
      clientId,
      loginHint: targetHint,
      prompt: 'none',
      timeoutMs: 3000,
    });
    if (noneToken) return noneToken;

    return null;
  })().finally(() => {
    silentRefreshPromise = null;
  });

  return silentRefreshPromise;
};

/**
 * 메일 발송 시점에 유효한 액세스 토큰을 보장합니다.
 * 1) 영속 로그인 세션 대기(`authStateReady`)
 * 2) 메모리 캐시 확인
 * 3) 무음 토큰 갱신(`prompt: 'none'`)
 * 4) GIS 원클릭 힌트 갱신(`prompt: ''`, 재로그인 없이 기존 계정 선택)
 * 5) 정말 로그아웃 상태인 경우에만 Firebase Google 로그인 팝업 호출
 */
export const ensureGmailAccessToken = async (): Promise<{
  email: string;
  user: User | null;
  accessToken: string;
}> => {
  requireGmailAuth();
  const readyUser = await waitForGoogleAuthReady();
  const targetEmail = readyUser?.email ?? loadConnectedAccountHint();

  if (hasValidCachedToken() && targetEmail) {
    return {
      email: targetEmail,
      user: readyUser,
      accessToken: cachedAccessToken!,
    };
  }

  if (targetEmail) {
    const silentToken = await trySilentGmailToken(targetEmail);
    if (silentToken) {
      return {
        email: targetEmail,
        user: readyUser,
        accessToken: silentToken,
      };
    }

    const clientId = (firebaseConfig as { oAuthClientId?: string }).oAuthClientId;
    if (clientId && (await loadGsiScript())) {
      const quickToken = await requestGisToken({
        clientId,
        loginHint: targetEmail,
        prompt: '',
        timeoutMs: 45000,
      });
      if (quickToken) {
        return {
          email: targetEmail,
          user: readyUser,
          accessToken: quickToken,
        };
      }
    }
  }

  const res = await googleSignInForGmail(targetEmail ?? undefined);
  return {
    email: res.user.email ?? targetEmail ?? '',
    user: res.user,
    accessToken: res.accessToken,
  };
};

/** 현재 메모리에 보관 중인 유효한 Gmail 액세스 토큰을 반환합니다. */
export const getGmailAccessToken = (): string | null =>
  hasValidCachedToken() ? cachedAccessToken : null;

/** 현재 Firebase Auth에 로그인된 사용자 객체를 반환합니다. */
export const getCurrentGoogleUser = (): User | null => auth?.currentUser ?? null;

/** 의도적 로그아웃 전까지 유지되는 연결된 Google 이메일 주소를 반환합니다. */
export const getConnectedGoogleEmail = (): string | null =>
  auth ? auth.currentUser?.email ?? loadConnectedAccountHint() : null;

/** 만료(401/403) 등으로 토큰이 무효화되었을 때 메모리 캐시만 초기화합니다. */
export const clearCachedGmailToken = (): void => {
  cachedAccessToken = null;
  cachedTokenExpiresAt = 0;
};

/** 사용자가 의도적으로 로그아웃을 눌렀을 때만 세션, 힌트, 메모리 토큰을 완전히 제거합니다. */
export const googleSignOut = async (): Promise<void> => {
  cachedAccessToken = null;
  cachedTokenExpiresAt = 0;
  clearConnectedAccountHint();
  await auth?.signOut();
};
