package com.monthlybudget.app.notification

import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import org.json.JSONArray
import org.json.JSONObject
import java.lang.ref.WeakReference

/**
 * 백그라운드/종료 상태에서 수신된 카카오뱅크·삼성페이 결제 알림을 안전하게 보관했다가
 * WebView가 준비되는 즉시 `window.receivePaymentNotification(...)`으로 전달하는 큐.
 */
object PaymentNotificationQueue {
    private const val PREFS_NAME = "clear_balance_push_queue_prefs"
    private const val KEY_QUEUE = "pending_notifications_json"
    private const val MAX_QUEUE_SIZE = 50
    const val ACTION_NEW_PAYMENT = "com.monthlybudget.app.ACTION_NEW_PAYMENT"

    private val mainHandler = Handler(Looper.getMainLooper())
    private var dispatcherRef: WeakReference<((JSONObject) -> Unit)>? = null

    fun setLiveDispatcher(dispatcher: ((JSONObject) -> Unit)?) {
        dispatcherRef = if (dispatcher != null) WeakReference(dispatcher) else null
    }

    @Synchronized
    fun enqueueAndDispatch(context: Context, payload: JSONObject) {
        val liveDispatcher = dispatcherRef?.get()
        if (liveDispatcher != null) {
            mainHandler.post {
                liveDispatcher.invoke(payload)
            }
            return
        }

        val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val existing = try {
            JSONArray(prefs.getString(KEY_QUEUE, "[]") ?: "[]")
        } catch (_: Exception) {
            JSONArray()
        }

        val notificationKey = payload.optString("notificationKey", "")
        if (notificationKey.isNotEmpty()) {
            for (i in 0 until existing.length()) {
                val item = existing.optJSONObject(i) ?: continue
                if (item.optString("notificationKey", "") == notificationKey) {
                    return
                }
            }
        }

        existing.put(payload)
        val trimmed = JSONArray()
        val startIdx = maxOf(0, existing.length() - MAX_QUEUE_SIZE)
        for (i in startIdx until existing.length()) {
            trimmed.put(existing.get(i))
        }
        prefs.edit().putString(KEY_QUEUE, trimmed.toString()).apply()

        context.applicationContext.sendBroadcast(
            Intent(ACTION_NEW_PAYMENT).setPackage(context.packageName)
        )
    }

    @Synchronized
    fun drainAll(context: Context): List<JSONObject> {
        val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val raw = prefs.getString(KEY_QUEUE, null) ?: return emptyList()
        prefs.edit().remove(KEY_QUEUE).apply()

        val result = mutableListOf<JSONObject>()
        try {
            val arr = JSONArray(raw)
            for (i in 0 until arr.length()) {
                arr.optJSONObject(i)?.let { result.add(it) }
            }
        } catch (_: Exception) {
            return emptyList()
        }
        return result
    }
}
