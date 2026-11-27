package com.monthlybudget.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlertDialog
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.webkit.MimeTypeMap
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import com.monthlybudget.app.bridge.MonthlyBudgetAndroidBridge
import com.monthlybudget.app.notification.PaymentNotificationQueue
import java.io.ByteArrayInputStream

/**
 * 월간살림 오프라인 단독 실행 MainActivity.
 * - APK 내부 `assets/dist/` 정적 웹 번들을 `https://appassets.androidplatform.net/`으로 로컬 서빙하여
 *   인터넷 연결이나 외부 서버 없이도 WebCrypto, localStorage, Service Worker, PDF 생성 등이 모두 동작합니다.
 * - `KakaoBankNotificationListenerService`가 감지한 결제 알림을 실시간으로 WebView에 전달합니다.
 */
class MainActivity : ComponentActivity() {

    companion object {
        private const val LOCAL_ORIGIN = "https://appassets.androidplatform.net"
        private const val PREF_NOTIF_GUIDE = "clear_balance_android_prefs"
        private const val KEY_LISTENER_PROMPTED = "listener_prompted_once"
    }

    private lateinit var webView: WebView
    private lateinit var bridge: MonthlyBudgetAndroidBridge
    private var filePathCallback: ValueCallback<Array<Uri>>? = null

    private val fileChooserLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val callback = filePathCallback
        filePathCallback = null
        if (callback == null) return@registerForActivityResult

        val data = result.data
        val uris = if (result.resultCode == RESULT_OK && data != null) {
            val clip = data.clipData
            if (clip != null && clip.itemCount > 0) {
                Array(clip.itemCount) { idx -> clip.getItemAt(idx).uri }
            } else {
                data.data?.let { arrayOf(it) }
            }
        } else {
            null
        }
        callback.onReceiveValue(uris)
    }

    private var pendingBridgePostNotifRequest = false

    private val notificationPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        val fromBridge = pendingBridgePostNotifRequest
        pendingBridgePostNotifRequest = false
        if (!granted && fromBridge && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            !shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS)
        ) {
            bridge.openAppNotificationSettings()
        }
        notifyWebPermissionsChanged()
    }

    private val legacyStoragePermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { _ -> }

    private val backgroundPushReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action == PaymentNotificationQueue.ACTION_NEW_PAYMENT && ::bridge.isInitialized) {
                bridge.flushPendingNotifications()
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        webView = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.databaseEnabled = true
            settings.allowFileAccess = true
            settings.allowContentAccess = true
            settings.mediaPlaybackRequiresUserGesture = false
            settings.cacheMode = WebSettings.LOAD_DEFAULT
        }

        bridge = MonthlyBudgetAndroidBridge(
            context = this,
            webView = webView,
            onRequestPostNotifications = {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    val granted = ContextCompat.checkSelfPermission(
                        this,
                        Manifest.permission.POST_NOTIFICATIONS
                    ) == PackageManager.PERMISSION_GRANTED
                    if (!granted) {
                        pendingBridgePostNotifRequest = true
                        notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                    } else {
                        bridge.openAppNotificationSettings()
                    }
                } else {
                    bridge.openAppNotificationSettings()
                }
            }
        )
        webView.addJavascriptInterface(bridge, "MonthlyBudgetAndroid")

        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView?,
                request: WebResourceRequest?
            ): WebResourceResponse? {
                val url = request?.url ?: return null
                if (url.scheme == "https" && url.host == "appassets.androidplatform.net") {
                    return serveLocalDistAsset(url.path ?: "/")
                }
                return super.shouldInterceptRequest(view, request)
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                bridge.flushPendingNotifications()
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?
            ): Boolean {
                this@MainActivity.filePathCallback?.onReceiveValue(null)
                this@MainActivity.filePathCallback = filePathCallback
                return try {
                    val intent = fileChooserParams?.createIntent()
                        ?: Intent(Intent.ACTION_GET_CONTENT).apply {
                            addCategory(Intent.CATEGORY_OPENABLE)
                            type = "*/*"
                        }
                    fileChooserLauncher.launch(intent)
                    true
                } catch (_: Exception) {
                    this@MainActivity.filePathCallback = null
                    false
                }
            }
        }

        webView.setDownloadListener { url, _, contentDisposition, mimeType, _ ->
            if (url.startsWith("data:")) {
                val fileName = guessFileName(contentDisposition, mimeType)
                bridge.saveBase64File(fileName, mimeType, url)
            } else if (url.startsWith("blob:")) {
                val safeMime = mimeType.ifBlank { "application/pdf" }
                val fileName = guessFileName(contentDisposition, safeMime)
                val js = """
                    (async function() {
                      try {
                        const res = await fetch(${org.json.JSONObject.quote(url)});
                        const buf = await res.arrayBuffer();
                        const bytes = new Uint8Array(buf);
                        let bin = '';
                        for (let i = 0; i < bytes.length; i += 0x8000) {
                          bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
                        }
                        const b64 = btoa(bin);
                        if (window.MonthlyBudgetAndroid) {
                          window.MonthlyBudgetAndroid.saveBase64File(${org.json.JSONObject.quote(fileName)}, ${org.json.JSONObject.quote(safeMime)}, b64);
                        }
                      } catch (e) {}
                    })();
                """.trimIndent()
                webView.evaluateJavascript(js, null)
            }
        }

        setContentView(webView)
        webView.loadUrl("$LOCAL_ORIGIN/")

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack()
                } else {
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                }
            }
        })

        requestRuntimePermissionsIfNeeded()
        promptNotificationListenerIfNeeded()
    }

    override fun onResume() {
        super.onResume()
        PaymentNotificationQueue.setLiveDispatcher { payload ->
            if (::webView.isInitialized) {
                val js = "window.receivePaymentNotification && window.receivePaymentNotification($payload);"
                webView.evaluateJavascript(js, null)
            }
        }
        val filter = IntentFilter(PaymentNotificationQueue.ACTION_NEW_PAYMENT)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(backgroundPushReceiver, filter, RECEIVER_NOT_EXPORTED)
        } else {
            @Suppress("UnspecifiedRegisterReceiverFlag")
            registerReceiver(backgroundPushReceiver, filter)
        }
        if (::bridge.isInitialized) {
            bridge.flushPendingNotifications()
            notifyWebPermissionsChanged()
        }
    }

    private fun notifyWebPermissionsChanged() {
        if (::webView.isInitialized) {
            webView.post {
                webView.evaluateJavascript(
                    "window.dispatchEvent(new Event('clearbalance:permissions-changed'));",
                    null
                )
            }
        }
    }

    override fun onPause() {
        PaymentNotificationQueue.setLiveDispatcher(null)
        try {
            unregisterReceiver(backgroundPushReceiver)
        } catch (_: IllegalArgumentException) {
        }
        super.onPause()
    }

    private fun serveLocalDistAsset(rawPath: String): WebResourceResponse {
        val cleanPath = rawPath.trimStart('/').ifEmpty { "index.html" }
        val assetPath = "dist/$cleanPath"
        return try {
            val input = assets.open(assetPath)
            WebResourceResponse(guessMimeType(cleanPath), "UTF-8", input)
        } catch (_: Exception) {
            try {
                val fallback = assets.open("dist/index.html")
                WebResourceResponse("text/html", "UTF-8", fallback)
            } catch (_: Exception) {
                WebResourceResponse(
                    "text/plain",
                    "UTF-8",
                    404,
                    "Not Found",
                    emptyMap(),
                    ByteArrayInputStream(ByteArray(0))
                )
            }
        }
    }

    private fun guessMimeType(path: String): String {
        val ext = MimeTypeMap.getFileExtensionFromUrl(path).lowercase()
        return when (ext) {
            "html", "htm" -> "text/html"
            "js", "mjs" -> "application/javascript"
            "css" -> "text/css"
            "json", "webmanifest" -> "application/json"
            "png" -> "image/png"
            "jpg", "jpeg" -> "image/jpeg"
            "svg" -> "image/svg+xml"
            "woff" -> "font/woff"
            "woff2" -> "font/woff2"
            "ico" -> "image/x-icon"
            else -> MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext) ?: "application/octet-stream"
        }
    }

    private fun guessFileName(contentDisposition: String?, mimeType: String?): String {
        val match = Regex("filename\\*?=(?:UTF-8'')?\"?([^\";]+)\"?").find(contentDisposition ?: "")
        if (match != null) return match.groupValues[1]
        return if (mimeType?.contains("pdf") == true) {
            "월간살림_리포트_${System.currentTimeMillis()}.pdf"
        } else {
            "월간살림_내보내기_${System.currentTimeMillis()}.dat"
        }
    }

    private fun requestRuntimePermissionsIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) {
                notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
            }
        } else if (Build.VERSION.SDK_INT <= Build.VERSION_CODES.P) {
            val storageGranted = ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.WRITE_EXTERNAL_STORAGE
            ) == PackageManager.PERMISSION_GRANTED
            if (!storageGranted) {
                legacyStoragePermissionLauncher.launch(Manifest.permission.WRITE_EXTERNAL_STORAGE)
            }
        }
    }

    private fun promptNotificationListenerIfNeeded() {
        if (bridge.isNotificationListenerEnabled()) return
        val prefs = getSharedPreferences(PREF_NOTIF_GUIDE, MODE_PRIVATE)
        if (prefs.getBoolean(KEY_LISTENER_PROMPTED, false)) return
        prefs.edit().putBoolean(KEY_LISTENER_PROMPTED, true).apply()

        AlertDialog.Builder(this)
            .setTitle("실시간 결제 알림 감지 권한")
            .setMessage("카카오뱅크·삼성페이 결제 알림을 자동으로 가계부에 기록하려면 알림 접근 권한에서 '월간살림'을 허용해 주세요.")
            .setPositiveButton("설정으로 이동") { _, _ ->
                bridge.openNotificationListenerSettings()
            }
            .setNegativeButton("나중에", null)
            .show()
    }
}
