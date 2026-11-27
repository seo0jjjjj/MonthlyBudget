/**
 * 월간살림 (MonthlyBudget) Android 시스템 알림 클릭 핸들러.
 * vite-plugin-pwa가 생성하는 Service Worker에 importScripts로 포함되어
 * 오프라인 캐싱과 시스템 알림 클릭 이동을 하나의 SW에서 함께 처리합니다.
 */
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/';

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if ('focus' in client) {
            return client.focus();
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
        return undefined;
      })
  );
});
