/**
 * ============================================================================
 * [진입점] 애플리케이션 부트스트랩 및 초기 테마 동기화 (main.tsx)
 * ============================================================================
 * 1. 전체 프로그램에서의 위치:
 *    index.html의 `<script type="module" src="/src/main.tsx">`에 의해 가장 먼저 실행되며,
 *    전역 CSS를 불러오고 최상위 React 컴포넌트(<App />)를 DOM에 마운트한다.
 * 2. 핵심 설계 의도 (FOUC 방지):
 *    React의 `useEffect`는 첫 화면 페인트 이후에 비동기적으로 실행된다. 만약 다크 모드 클래스(`dark`)를
 *    App 내부의 `useEffect`에서만 적용하면, 다크 모드를 켠 사용자라도 새로고침 직후 찰나 동안
 *    밝은 화면이 번쩍이는 현상(FOUC: Flash of Unstyled Content)이 발생한다.
 *    따라서 React가 트리를 렌더링하기 직전에 `localStorage`를 동기적으로 읽어 `<html>`에
 *    `.dark` 클래스를 선제 적용한다.
 * ============================================================================
 */
import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

// PWA 오프라인 캐싱 및 Android 알림창용 통합 Service Worker 등록
if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  registerSW({ immediate: true });
}

// 시크릿 모드나 iframe 보안 정책으로 localStorage 접근이 차단될 수 있으므로 try-catch로 감싼다.
// 여기서 실패하더라도 앱 전체 크래시로 이어지지 않고 기본(라이트) 테마로 안전하게 기동한다.
try {
  if (localStorage.getItem('clear_balance_dark_mode_v1') === 'true') {
    document.documentElement.classList.add('dark');
  }
} catch {
  // 저장소 접근 권한이 없는 환경에서는 초기 테마 동기화를 건너뛴다.
}

// Non-null 단언(!)을 사용하는 이유: index.html에 <div id="root">가 반드시 존재한다는 전제하에
// React 18의 Concurrent 렌더링 루트를 생성하고 앱을 마운트한다.
createRoot(document.getElementById('root')!).render(<App />);
