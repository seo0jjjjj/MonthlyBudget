package com.monthlybudget.app.bridge

import android.Manifest
import android.annotation.SuppressLint
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.ComponentName
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.PowerManager
import android.provider.MediaStore
import android.provider.Settings
import android.util.Base64
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import com.monthlybudget.app.MainActivity
import com.monthlybudget.app.R
import com.monthlybudget.app.notification.KakaoBankNotificationListenerService
import com.monthlybudget.app.notification.PaymentNotificationQueue
import org.apache.poi.poifs.crypt.Decryptor
import org.apache.poi.poifs.crypt.EncryptionInfo
import org.apache.poi.poifs.filesystem.POIFSFileSystem
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream

/**
 * WebView JavaScript(`window.MonthlyBudgetAndroid`)와 Android 네이티브 기능(상단 알림,
 * 파일 저장, 알림 접근 권한, 암호화 엑셀 로컬 복호화)을 연결하는 오프라인 브리지.
 */
class MonthlyBudgetAndroidBridge(
    private val context: Context,
    private val webView: WebView,
    private val onRequestPostNotifications: (() -> Unit)? = null
) {
    companion object {
        private const val CHANNEL_ID = "monthly_ledger_alerts"
        private const val CHANNEL_NAME = "월간살림 가계부 알림"
    }

    init {
        ensureNotificationChannel()
    }

    private fun ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            if (manager.getNotificationChannel(CHANNEL_ID) == null) {
                val channel = NotificationChannel(
                    CHANNEL_ID,
                    CHANNEL_NAME,
                    NotificationManager.IMPORTANCE_HIGH
                ).apply {
                    description = "고정결제 자동 등록, PDF 내보내기 및 불러오기 알림"
                }
                manager.createNotificationChannel(channel)
            }
        }
    }

    @JavascriptInterface
    fun postNotification(title: String, body: String, tag: String?) {
        ensureNotificationChannel()
        val openIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val pendingIntent = PendingIntent.getActivity(
            context,
            0,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val notification = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(title.ifBlank { context.getString(R.string.app_name) })
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(pendingIntent)
            .build()

        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val id = (tag?.hashCode() ?: System.currentTimeMillis().toInt())
        manager.notify(id, notification)
    }

    @JavascriptInterface
    fun saveBase64File(fileName: String, mimeType: String, base64Data: String): Boolean {
        return try {
            val cleanBase64 = base64Data.substringAfter("base64,", base64Data)
            val bytes = Base64.decode(cleanBase64, Base64.DEFAULT)
            val safeName = fileName.replace(Regex("[^a-zA-Z0-9가-힣._-]"), "_")

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val values = ContentValues().apply {
                    put(MediaStore.Downloads.DISPLAY_NAME, safeName)
                    put(MediaStore.Downloads.MIME_TYPE, mimeType.ifBlank { "application/pdf" })
                    put(MediaStore.Downloads.RELATIVE_PATH, "${Environment.DIRECTORY_DOWNLOADS}/월간살림")
                }
                val resolver = context.contentResolver
                val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                    ?: return false
                resolver.openOutputStream(uri)?.use { out ->
                    out.write(bytes)
                } ?: return false
                true
            } else {
                @Suppress("DEPRECATION")
                val dir = File(
                    Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS),
                    "월간살림"
                )
                if (!dir.exists()) dir.mkdirs()
                val outFile = File(dir, safeName)
                FileOutputStream(outFile).use { it.write(bytes) }
                true
            }
        } catch (_: Exception) {
            false
        }
    }

    @JavascriptInterface
    fun decryptExcelBase64(base64Data: String, password: String): String {
        return try {
            if (password.isBlank()) {
                return JSONObject().apply {
                    put("ok", false)
                    put("errorCode", "PASSWORD_REQUIRED")
                    put("message", "비밀번호로 보호된 엑셀 파일입니다. 비밀번호를 입력해주세요.")
                }.toString()
            }
            val rawBytes = Base64.decode(base64Data, Base64.DEFAULT)
            POIFSFileSystem(ByteArrayInputStream(rawBytes)).use { fs ->
                val info = EncryptionInfo(fs)
                val decryptor = Decryptor.getInstance(info)
                if (!decryptor.verifyPassword(password)) {
                    return JSONObject().apply {
                        put("ok", false)
                        put("errorCode", "INVALID_PASSWORD")
                        put("message", "비밀번호가 일치하지 않거나 복호화할 수 없는 형식입니다.")
                    }.toString()
                }
                val plainOut = ByteArrayOutputStream()
                decryptor.getDataStream(fs).use { input ->
                    input.copyTo(plainOut)
                }
                val plainBase64 = Base64.encodeToString(plainOut.toByteArray(), Base64.NO_WRAP)
                JSONObject().apply {
                    put("ok", true)
                    put("base64", plainBase64)
                }.toString()
            }
        } catch (e: Exception) {
            JSONObject().apply {
                put("ok", false)
                put("errorCode", "DECRYPT_FAILED")
                put("message", e.localizedMessage ?: "엑셀 복호화에 실패했습니다.")
            }.toString()
        }
    }

    @JavascriptInterface
    fun hasPostNotificationsPermission(): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
        } else {
            NotificationCompat.from(context).areNotificationsEnabled()
        }
    }

    @JavascriptInterface
    fun requestPostNotificationsPermission() {
        webView.post {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && onRequestPostNotifications != null) {
                onRequestPostNotifications.invoke()
            } else {
                openAppNotificationSettings()
            }
        }
    }

    @JavascriptInterface
    fun openAppNotificationSettings() {
        val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
                putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
            }
        } else {
            Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                data = Uri.parse("package:${context.packageName}")
            }
        }.apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
    }

    @JavascriptInterface
    fun isNotificationListenerEnabled(): Boolean {
        val cn = ComponentName(context, KakaoBankNotificationListenerService::class.java)
        val flat = Settings.Secure.getString(
            context.contentResolver,
            "enabled_notification_listeners"
        ) ?: return false
        return flat.split(":").any {
            ComponentName.unflattenFromString(it) == cn
        }
    }

    @JavascriptInterface
    fun openNotificationListenerSettings() {
        val intent = Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
    }

    @JavascriptInterface
    fun isIgnoringBatteryOptimizations(): Boolean {
        val powerManager = context.getSystemService(Context.POWER_SERVICE) as? PowerManager
            ?: return true
        return powerManager.isIgnoringBatteryOptimizations(context.packageName)
    }

    @SuppressLint("BatteryLife")
    @JavascriptInterface
    fun openBatteryOptimizationSettings() {
        try {
            val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                data = Uri.parse("package:${context.packageName}")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
        } catch (_: Exception) {
            val fallback = Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(fallback)
        }
    }

    @JavascriptInterface
    fun flushPendingNotifications() {
        val queued = PaymentNotificationQueue.drainAll(context)
        if (queued.isEmpty()) return
        webView.post {
            queued.forEach { payload ->
                val js = "window.receivePaymentNotification && window.receivePaymentNotification($payload);"
                webView.evaluateJavascript(js, null)
            }
        }
    }
}
