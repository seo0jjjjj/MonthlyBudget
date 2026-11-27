package com.monthlybudget.app.notification

import android.app.Notification
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import org.json.JSONObject

/**
 * 카카오뱅크 및 삼성페이 실시간 결제 알림을 감지해 월간살림 WebView 브리지로 전달하는
 * Android NotificationListenerService 구현체.
 */
class KakaoBankNotificationListenerService : NotificationListenerService() {

    companion object {
        private val SUPPORTED_PACKAGES = setOf(
            "com.kakaobank.channel",
            "com.samsung.android.spay",
            "com.samsung.android.samsungpay.gear"
        )
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        if (sbn == null) return
        val pkg = sbn.packageName ?: return
        if (pkg !in SUPPORTED_PACKAGES) return

        val notification = sbn.notification ?: return
        val extras = notification.extras ?: return

        val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.trim().orEmpty()
        val bigText = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()?.trim().orEmpty()
        val normalText = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()?.trim().orEmpty()
        val subText = extras.getCharSequence(Notification.EXTRA_SUB_TEXT)?.toString()?.trim().orEmpty()

        val body = listOf(bigText.ifEmpty { normalText }, subText)
            .filter { it.isNotEmpty() }
            .joinToString(" ")
            .trim()

        if (title.isEmpty() && body.isEmpty()) return

        val payload = JSONObject().apply {
            put("packageName", pkg)
            put("notificationKey", sbn.key ?: "${pkg}_${sbn.postTime}")
            put("title", title)
            put("body", body)
            put("postTimeMillis", sbn.postTime)
        }

        PaymentNotificationQueue.enqueueAndDispatch(applicationContext, payload)
    }
}
