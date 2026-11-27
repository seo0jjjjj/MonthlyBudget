/**
 * ============================================================================
 * [알림 유틸리티] 안드로이드 시스템 알림창(Notification Shade) 직접 발송기 (androidNotification.ts)
 * ============================================================================
 * 1. 이 모듈이 존재하는 이유:
 *    앱 내부에 별도 알림 패널(종 모양 아이콘 목록)을 두는 대신, 사용자가 안드로이드 상단
 *    상태바(탭바)를 아래로 내렸을 때 확인하는 실제 안드로이드 시스템 알림으로 내보내기,
 *    불러오기, 자동 발송 등의 결과를 전달합니다.
 *
 * 2. 안드로이드 Chrome 호환 동작 원리:
 *    - 안드로이드 Chrome/PWA에서는 `new Notification(...)` 생성자를 직접 호출하면
 *      `Illegal constructor` 오류가 발생하며, 반드시 등록된 Service Worker의
 *      `registration.showNotification(...)`을 호출해야 상단 알림바에 뜹니다.
 *    - 네이티브 Android WebView 래퍼 환경(`window.ClearBalanceAndroid`)이 있으면
 *      네이티브 브리지로도 즉시 전달하며, 데스크톱 환경에서는 `new Notification`으로 폴백합니다.
 * ============================================================================
 */

export type AndroidNotificationPermissionState =
  | 'granted'
  | 'denied'
  | 'default'
  | 'unsupported';

export type AndroidNativePermissionState = 'granted' | 'needed' | 'apk_only';

export interface AndroidPermissionsSnapshot {
  isNativeApk: boolean;
  notificationListener: AndroidNativePermissionState;
  postNotifications: AndroidNotificationPermissionState;
  batteryOptimization: AndroidNativePermissionState;
}

interface NativeAndroidBridge {
  postNotification?: (title: string, body: string, tag?: string) => void;
  hasPostNotificationsPermission?: () => boolean;
  requestPostNotificationsPermission?: () => void;
  openAppNotificationSettings?: () => void;
  isNotificationListenerEnabled?: () => boolean;
  openNotificationListenerSettings?: () => void;
  isIgnoringBatteryOptimizations?: () => boolean;
  openBatteryOptimizationSettings?: () => void;
}

function getNativeBridge(): NativeAndroidBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  const win = window as unknown as {
    MonthlyBudgetAndroid?: NativeAndroidBridge;
    ClearBalanceAndroid?: NativeAndroidBridge;
  };
  return win.MonthlyBudgetAndroid ?? win.ClearBalanceAndroid;
}

let swRegistrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;

/**
 * 안드로이드 상단 알림바 표시를 위한 Service Worker(`/sw.js`)를 1회 등록합니다.
 */
export function registerAndroidNotificationWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return Promise.resolve(null);
  }
  if (swRegistrationPromise) return swRegistrationPromise;

  swRegistrationPromise = navigator.serviceWorker
    .getRegistration()
    .then(async (existing) => {
      if (existing) {
        try {
          await navigator.serviceWorker.ready;
        } catch {
          // 준비 대기 실패 시 기존 등록 객체 반환
        }
        return existing;
      }
      const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      try {
        await navigator.serviceWorker.ready;
      } catch {
        // 준비 대기 실패 시 등록 객체 그대로 반환
      }
      return reg;
    })
    .catch(() => null);

  return swRegistrationPromise;
}

/** 현재 안드로이드 네이티브 또는 브라우저 알림 표시 권한(`POST_NOTIFICATIONS`) 상태를 조회합니다. */
export function getAndroidNotificationPermission(): AndroidNotificationPermissionState {
  const bridge = getNativeBridge();
  if (bridge?.hasPostNotificationsPermission) {
    try {
      return bridge.hasPostNotificationsPermission() ? 'granted' : 'default';
    } catch {
      // 브리지 조회 실패 시 웹 알림 상태 확인
    }
  }
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

/** 안드로이드 앱 실행 환경의 실제 권한 3종 상태를 한 번에 조회합니다. */
export function getAndroidPermissionsSnapshot(): AndroidPermissionsSnapshot {
  const bridge = getNativeBridge();
  const isNativeApk = Boolean(bridge);

  let notificationListener: AndroidNativePermissionState = 'apk_only';
  if (bridge?.isNotificationListenerEnabled) {
    try {
      notificationListener = bridge.isNotificationListenerEnabled() ? 'granted' : 'needed';
    } catch {
      notificationListener = 'needed';
    }
  }

  let batteryOptimization: AndroidNativePermissionState = 'apk_only';
  if (bridge?.isIgnoringBatteryOptimizations) {
    try {
      batteryOptimization = bridge.isIgnoringBatteryOptimizations() ? 'granted' : 'needed';
    } catch {
      batteryOptimization = 'needed';
    }
  }

  return {
    isNativeApk,
    notificationListener,
    postNotifications: getAndroidNotificationPermission(),
    batteryOptimization,
  };
}

/** 안드로이드 알림 접근 허용(NotificationListenerService) 시스템 화면을 엽니다. */
export function openAndroidNotificationListenerSettings(): boolean {
  const bridge = getNativeBridge();
  if (!bridge?.openNotificationListenerSettings) return false;
  try {
    bridge.openNotificationListenerSettings();
    return true;
  } catch {
    return false;
  }
}

/** 안드로이드 배터리 최적화 제외 시스템 설정 화면을 엽니다. */
export function openAndroidBatteryOptimizationSettings(): boolean {
  const bridge = getNativeBridge();
  if (!bridge?.openBatteryOptimizationSettings) return false;
  try {
    bridge.openBatteryOptimizationSettings();
    return true;
  } catch {
    return false;
  }
}

/** 사용자 클릭 컨텍스트에서 안드로이드/브라우저 상단 알림 권한(`POST_NOTIFICATIONS`)을 요청합니다. */
export async function requestAndroidNotificationPermission(): Promise<AndroidNotificationPermissionState> {
  const bridge = getNativeBridge();
  if (bridge?.requestPostNotificationsPermission) {
    try {
      bridge.requestPostNotificationsPermission();
      return getAndroidNotificationPermission();
    } catch {
      // 브리지 실패 시 웹 API 폴백
    }
  }
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    const result = await Notification.requestPermission();
    if (result === 'granted') {
      await registerAndroidNotificationWorker();
    }
    return result;
  } catch {
    return Notification.permission;
  }
}

/**
 * 안드로이드 시스템 상단 알림창(Notification Shade)에 알림을 발송합니다.
 * - 1순위: 네이티브 Android WebView 브리지 (`window.ClearBalanceAndroid.postNotification`)
 * - 2순위: ServiceWorkerRegistration.showNotification (Android Chrome / PWA 필수 경로)
 * - 3순위: window.Notification 생성자 폴백 (데스크톱 브라우저)
 */
export async function dispatchAndroidNotification(params: {
  title: string;
  body: string;
  tag?: string;
  requestPermissionIfDefault?: boolean;
}): Promise<boolean> {
  if (typeof window === 'undefined') return false;

  const tag = params.tag ?? `monthly-budget-${Date.now()}`;

  // 1. 네이티브 Android WebView 브리지가 연결되어 있으면 우선 호출
  const bridge = getNativeBridge();
  if (bridge?.postNotification) {
    try {
      bridge.postNotification(params.title, params.body, tag);
      return true;
    } catch {
      // 브리지 예외 시 웹 알림 경로로 계속 진행
    }
  }

  if (!('Notification' in window)) {
    return false;
  }

  try {
    let permission = Notification.permission;
    if (permission === 'default' && params.requestPermissionIfDefault) {
      permission = await Notification.requestPermission();
    }
    if (permission !== 'granted') {
      return false;
    }

    // 2. Android Chrome/PWA 표준: ServiceWorkerRegistration.showNotification
    if ('serviceWorker' in navigator) {
      const reg =
        (await navigator.serviceWorker.getRegistration()) ??
        (await registerAndroidNotificationWorker());
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(params.title, {
          body: params.body,
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
          tag,
          renotify: true,
          data: { url: '/' },
        } as NotificationOptions & { renotify?: boolean });
        return true;
      }
    }

    // 3. 데스크톱 등 SW 미제어 환경 폴백
    new Notification(params.title, {
      body: params.body,
      icon: '/pwa-192x192.png',
      tag,
    });
    return true;
  } catch {
    return false;
  }
}
