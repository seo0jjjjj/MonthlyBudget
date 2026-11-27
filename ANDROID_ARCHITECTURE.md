# 월간살림(MonthlyBudget) 안드로이드 내부 클래스 및 소스 아키텍처

이 문서는 `android/` 폴더 안에 들어 있는 **Kotlin 클래스들과 Android 설정 파일들이 각각 어떤 책임을 맡고, 서로 어떤 순서로 호출되는지** 이해하기 위해 작성한 학습 문서입니다. 특히 소스 트리를 열었을 때 보이는 **실제 APK 실행 계층(Active Runtime Layer)**과 **참조용 네이티브 계층(Legacy Compose & Room Layer)**의 차이를 명확히 구분해 헷갈림 없이 구조를 파악할 수 있도록 정리했습니다.

![월간살림 안드로이드 내부 클래스 아키텍처](./src/assets/images/android_class_architecture_1795782527414.jpg)

---

## 1. 가장 먼저 풀어야 할 의문: 왜 안드로이드 폴더에 두 종류의 코드가 같이 있는가?

`android/app/src/main/java/com/monthlybudget/app/` 폴더를 열어보면, 웹 화면을 띄우는 `MainActivity.kt`·`MonthlyBudgetAndroidBridge.kt`가 있는 동시에 `ClearBalanceDatabase.kt`·`MainViewModel.kt`·`DashboardScreen.kt` 같은 Jetpack Compose + Room DB 파일들도 함께 들어 있습니다. 처음 보는 사람은 “실제 앱이 Room DB를 쓰는 건가, WebView를 쓰는 건가?” 하고 혼동하기 쉽습니다.

이 구조의 관계는 아래 한 문장으로 정리됩니다.

> **`AndroidManifest.xml`이 런처로 실행하는 진입점 `MainActivity`는 `assets/dist/`의 React 웹 앱을 WebView로 구동하는 ‘실행 계층(Active Runtime)’이며, `ui/`·`data/` 패키지의 Compose 및 Room 클래스들은 초기 네이티브 설계 때 만들어진 ‘참조용 네이티브 계층(Reference Legacy)’으로 현재 APK 실행 흐름에는 연결되어 있지 않습니다.**

| 구분 | 실행 계층 (Active Runtime Layer) | 참조용 네이티브 계층 (Reference Native Layer) |
| :--- | :--- | :--- |
| **포함 클래스** | `MainActivity`, `MonthlyBudgetAndroidBridge`, `KakaoBankNotificationListenerService`, `PaymentNotificationQueue` | `MainViewModel`, `TransactionRepository`, `ClearBalanceDatabase`, `TransactionDao`, `TransactionEntity`, `ExcelTransactionImporter`, `KakaoBankNotificationParser`, `ClearBalanceNotificationHelper`, `ui/screens/*`, `ui/components/*`, `ui/theme/Theme.kt` |
| **화면 렌더링 방식** | `WebView`로 `assets/dist/` React UI 실행 | Jetpack Compose (`DashboardScreen` 등) |
| **데이터 저장소** | WebView 내부 `localStorage` | Android `Room` (`clear_balance.db`) |
| **실제 APK 동작 여부** | **실행됨 (현재 앱의 실제 동작 경로)** | 미연결 상태 (Gradle 컴파일 대상에는 포함되나 `MainActivity`가 호출하지 않음) |

---

## 2. 실행 계층(Active Runtime Layer) 핵심 클래스 4총사의 관계

실제 APK가 스마트폰에서 움직일 때 핵심 역할을 맡는 4개 클래스의 연결 고리는 다음과 같습니다.

> **OS에서 결제 알림이 울리면 `KakaoBankNotificationListenerService`가 이를 잡아 `PaymentNotificationQueue`에 JSON으로 보관하거나 즉시 전달하고, 화면을 맡은 `MainActivity`가 `WebView`에 전달함과 동시에 웹이 안드로이드 기능을 쓸 수 있도록 `MonthlyBudgetAndroidBridge`를 연결합니다.**

---

### 2.1 `MainActivity` (`com.monthlybudget.app.MainActivity`)

* **정의**: 앱 아이콘을 눌렀을 때 안드로이드 OS가 가장 먼저 실행하는 진입점(`ComponentActivity`)이자, 오프라인 웹 번들을 호스팅하는 **WebView 컨테이너**입니다.
* **필요성**: React/Vite로 만든 웹 앱은 원래 HTTP 서버 위에서 동작하지만, 서버 없이 폰 내부 파일(`assets/dist/`)만 가지고도 보안 웹 API(`localStorage`, `WebCrypto`)가 정상 작동하게 하려면 커스텀 WebView 설정과 파일 선택·다운로드·권한 처리가 필요합니다.
* **동작 원리**:
  1. `onCreate()`에서 `WebView`의 `javaScriptEnabled`, `domStorageEnabled`, `databaseEnabled`를 켜고, `MonthlyBudgetAndroidBridge` 인스턴스를 `"MonthlyBudgetAndroid"`라는 이름으로 JS 전역(`window.MonthlyBudgetAndroid`)에 등록합니다.
  2. `webView.loadUrl("https://appassets.androidplatform.net/")`를 호출하면, `WebViewClient.shouldInterceptRequest()`가 네트워크로 나가지 않고 APK 내부 `assets/dist/` 파일을 읽어 `WebResourceResponse`로 돌려줍니다.
  3. `WebChromeClient.onShowFileChooser`로 `<input type="file">` 클릭 시 안드로이드 파일 탐색기를 열어 주고, `setDownloadListener`로 `blob:`/`data:` 다운로드 요청을 가로채 `bridge.saveBase64File(...)`로 기기 `Downloads/월간살림` 폴더에 저장합니다.
  4. `onResume()`과 `onPause()`에서 `PaymentNotificationQueue.setLiveDispatcher(...)` 및 `BroadcastReceiver`(`ACTION_NEW_PAYMENT`)를 등록·해제해 실시간 알림 수신과 화면 복귀 시 권한 상태 재조회(`clearbalance:permissions-changed` 이벤트 발행)를 담당합니다.
* **예제와 결과**:

```kotlin
// MainActivity.kt — WebView에 네이티브 브리지 연결
bridge = MonthlyBudgetAndroidBridge(
    context = this,
    webView = webView,
    onRequestPostNotifications = { ... }
)
webView.addJavascriptInterface(bridge, "MonthlyBudgetAndroid")
```

* **문법과 실행 해석**: `addJavascriptInterface(객체, "이름")`는 Kotlin 객체를 JavaScript 전역 `window` 속성에 바인딩하는 Android API입니다. 이 코드가 실행된 이후 웹의 TypeScript 코드(`src/utils/androidNotification.ts`)에서 `window.MonthlyBudgetAndroid`를 호출하면 곧바로 Kotlin 메서드가 실행됩니다.

---

### 2.2 `MonthlyBudgetAndroidBridge` (`com.monthlybudget.app.bridge.MonthlyBudgetAndroidBridge`)

* **정의**: WebView 안의 JavaScript 코드가 안드로이드 OS의 네이티브 기능(상단 알림, 파일 저장, 권한 확인/설정 이동, Apache POI 엑셀 복호화)을 호출할 수 있도록 열어 둔 **양방향 통로 클래스**입니다.
* **필요성**: 웹 브라우저 엔진(`WebView`) 내부의 JavaScript는 보안 샌드박스 때문에 안드로이드 시스템 설정 화면을 열거나 공용 `Downloads` 폴더에 직접 파일을 쓸 수 없습니다.
* **동작 원리**: 메서드 위에 **`@JavascriptInterface`** 어노테이션을 붙이면 JS에서 직접 호출 가능한 공개 API가 됩니다.

| 메서드 이름 | 웹에서 호출하는 상황 | 내부 안드로이드 동작 |
| :--- | :--- | :--- |
| `postNotification(title, body, tag)` | 고정결제 자동 등록 또는 PDF 내보내기 완료 | `NotificationChannel`(`monthly_ledger_alerts`) 생성 후 `NotificationCompat`으로 상단 알림바 게시 |
| `saveBase64File(fileName, mimeType, base64Data)` | `PDF 내보내기` 기기 저장 버튼 클릭 | Android 10(API 29)+는 `MediaStore.Downloads`로, Android 8~9는 공용 `Downloads/월간살림` 폴더로 저장 |
| `decryptExcelBase64(base64Data, password)` | JS WebCrypto가 지원하지 않는 구형 암호화 엑셀 파일 열기 | `POIFSFileSystem` + `EncryptionInfo` + `Decryptor` (Apache POI)로 오프라인 복호화 후 Base64 반환 |
| `isNotificationListenerEnabled()` / `openNotificationListenerSettings()` | `설정 > 안드로이드 필수 권한` 상태 표시 및 버튼 클릭 | `Settings.Secure`의 `enabled_notification_listeners` 확인 및 OS `알림 접근 허용` 화면 열기 |
| `hasPostNotificationsPermission()` / `requestPostNotificationsPermission()` | Android 13(API 33)+ 상단 알림 권한 확인 및 요청 | `ContextCompat.checkSelfPermission` 확인 후 `MainActivity` 런타임 권한 팝업(또는 영구 거부 시 앱 알림 설정) 호출 |
| `isIgnoringBatteryOptimizations()` / `openBatteryOptimizationSettings()` | 백그라운드 결제 감지 유지 여부 확인 | `PowerManager.isIgnoringBatteryOptimizations()` 조회 및 `ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` 실행 |
| `flushPendingNotifications()` | 앱 켜짐 / `onPageFinished` / `onResume` | 앱이 꺼져 있는 동안 `PaymentNotificationQueue`에 쌓인 알림을 꺼내 `window.receivePaymentNotification(...)` 실행 |

* **주의할 스레드 규칙**: `@JavascriptInterface` 메서드는 WebView의 백그라운드 JavaBridge 스레드에서 실행됩니다. 따라서 UI나 `webView.evaluateJavascript(...)`를 건드려야 하는 `requestPostNotificationsPermission()`과 `flushPendingNotifications()` 내부에서는 반드시 `webView.post { ... }`로 메인(UI) 스레드에 작업을 넘겨야 크래시가 나지 않습니다.

---

### 2.3 `KakaoBankNotificationListenerService` (`com.monthlybudget.app.notification.KakaoBankNotificationListenerService`)

* **정의**: 안드로이드 시스템 서비스인 `NotificationListenerService`를 상속받아, 다른 앱이 띄운 상태바 알림을 백그라운드에서 수신하는 **실시간 결제 감지 서비스**입니다.
* **필요성**: 일반 앱이나 웹 브라우저는 다른 앱(카카오뱅크·삼성페이)의 알림을 읽을 수 없습니다. OS로부터 `BIND_NOTIFICATION_LISTENER_SERVICE` 권한을 위임받은 전용 서비스만이 알림을 가로챌 수 있습니다.
* **동작 원리**:
  1. `AndroidManifest.xml`에 `android.permission.BIND_NOTIFICATION_LISTENER_SERVICE`와 `NotificationListenerService` 인텐트 필터가 선언되어 있어야 OS가 이 서비스를 인식합니다.
  2. 사용자가 폰 설정에서 **알림 접근 허용 > 월간살림**을 켜면, 다른 앱에 알림이 뜰 때마다 OS가 `onNotificationPosted(sbn: StatusBarNotification?)`를 호출합니다.
  3. `SUPPORTED_PACKAGES` (`com.kakaobank.channel`, `com.samsung.android.spay`, `com.samsung.android.samsungpay.gear`)에 속하는 패키지인지 먼저 거른 뒤, 그 외 카카오톡·메신저·시스템 알림은 즉시 버립니다.
  4. 알림의 `EXTRA_TITLE`, `EXTRA_BIG_TEXT`, `EXTRA_TEXT`, `EXTRA_SUB_TEXT`를 조합해 JSON 객체(`packageName`, `notificationKey`, `title`, `body`, `postTimeMillis`)를 만들고 `PaymentNotificationQueue.enqueueAndDispatch(applicationContext, payload)`에 넘깁니다.

---

### 2.4 `PaymentNotificationQueue` (`com.monthlybudget.app.notification.PaymentNotificationQueue`)

* **정의**: 앱이 화면에 떠 있을 때는 즉시 WebView로 알림을 보내고, 앱이 백그라운드이거나 종료된 상태일 때는 `SharedPreferences`에 임시 저장해 두는 **알림 전달 버퍼(Queue)**입니다.
* **필요성**: 사용자가 월간살림 앱을 닫아 둔 상태에서 편의점 결제를 하면 `MainActivity`의 `WebView`가 메모리에 없을 수 있습니다. 이때 임시 큐가 없으면 결제 내역이 그대로 증발합니다.
* **동작 원리 (2가지 분기)**:
  1. **앱이 포그라운드(`onResume`)일 때**: `dispatcherRef`에 `MainActivity`의 라이브 디스패처가 등록되어 있으므로 `mainHandler.post`를 통해 즉시 `window.receivePaymentNotification(payload)`를 실행합니다.
  2. **앱이 종료/백그라운드일 때**: `SharedPreferences` (`clear_balance_push_queue_prefs`)에 최대 `MAX_QUEUE_SIZE = 50`개까지 `notificationKey` 중복 제거 후 JSON 배열로 저장하고, `com.monthlybudget.app.ACTION_NEW_PAYMENT` 내부 브로드캐스트를 보냅니다.
  3. **다음 실행 시**: `MainActivity.onPageFinished()` 또는 `onResume()`이 `bridge.flushPendingNotifications()`를 호출해 `drainAll()`로 큐를 비우면서 모든 대기 알림을 WebView에 한 번에 밀어 넣습니다.

---

## 3. 매니페스트, 리소스, Gradle 설정 파일 구조

안드로이드 앱이 OS와 대화하는 껍데기 설정은 `android/` 아래 설정 파일들이 담당합니다.

### 3.1 `AndroidManifest.xml` (권한 및 컴포넌트 선언서)
* **역할**: 앱이 OS에 요구하는 권한과 실행 가능한 컴포넌트(`Activity`, `Service`)를 등록합니다.
* **선언된 주요 권한과 이유**:
  * `POST_NOTIFICATIONS`: Android 13(API 33)+에서 상단 상태바에 고정결제 자동 등록 및 내보내기 알림을 띄우기 위해 필요합니다.
  * `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`: 화면이 꺼져 있거나 절전 모드일 때도 `KakaoBankNotificationListenerService`가 OS에 의해 종료되지 않도록 보호하기 위해 필요합니다.
  * `READ_EXTERNAL_STORAGE` (`maxSdkVersion="32"`), `WRITE_EXTERNAL_STORAGE` (`maxSdkVersion="28"`): Scoped Storage/SAF가 도입되기 전 구형 안드로이드(Android 8~12)에서도 파일 불러오기와 `Downloads/월간살림` PDF 저장이 동작하도록 유지합니다. *(Android 13+에서는 시스템 파일 선택기와 `MediaStore`가 권한 없이 동작하므로 `maxSdkVersion`으로 구형 기기에만 제한합니다.)*
  * `INTERNET`, `ACCESS_NETWORK_STATE`: 선택 기능인 Gmail 자동 발송 연동에만 사용됩니다.

### 3.2 리소스 (`res/`) 및 Gradle 설정
* `res/values/strings.xml`: 런처 아이콘 이름 `app_name = "월간살림"`, 알림 접근 허용 목록 표시 이름 `notification_listener_label = "월간살림 결제 알림 수신"`을 정의합니다.
* `res/values/themes.xml`: 액션바 없는 라이트 테마 `Theme.MonthlyBudget`을 정의합니다.
* `res/mipmap-{mdpi..xxxhdpi}/ic_launcher*.png`: 사용자 제공 해달/에메랄드 링 이미지를 해상도별로 변환한 `월간살림` 런처 아이콘입니다.
* `android/settings.gradle.kts` & `android/app/build.gradle.kts`: 프로젝트 이름 `MonthlyBudget`, 패키지/앱 ID `com.monthlybudget.app`, `minSdk = 26` (Android 8.0), `compileSdk / targetSdk = 35` (Android 15), Java/Kotlin JVM 타겟 `17`을 설정합니다.
* `android/gradle/libs.versions.toml` & `gradle-wrapper.properties` & `gradle.properties`: AGP `8.9.1`, Gradle `8.11.1`, Kotlin `2.0.21`, `android.useAndroidX=true` 및 Apache POI(`5.3.0`) 버전을 관리합니다.

---

## 4. 참조용 네이티브 계층 (Legacy Compose & Room Layer) 안내

소스 트리를 읽다가 혼동하지 않도록 `MainActivity`가 현재 호출하지 않는 레거시/참조용 패키지 구성을 요약합니다. 이 클래스들은 초기 순수 네이티브 Android 구현 단계의 코드이며, 현재 APK는 이 로직을 웹(`src/utils/`) 쪽으로 통합해 실행하고 있습니다.

| 패키지 / 파일 | 원래 설계 역할 | 웹 실행 계층에서의 현재 대응 모듈 |
| :--- | :--- | :--- |
| `ui/MainViewModel.kt` | `StateFlow` 기반 탭/월별 통계/시트 상태 관리 | `src/App.tsx` (React 상태 및 메모이제이션) |
| `ui/screens/*.kt`, `ui/components/*.kt`, `ui/theme/Theme.kt` | Jetpack Compose 화면 4개 및 원형 게이지·시트 | `src/components/StitchViews.tsx` 및 모달 컴포넌트 |
| `data/local/ClearBalanceDatabase.kt`, `TransactionDao.kt`, `TransactionEntity.kt`, `TransactionModels.kt` | SQLite 기반 `Room` DB (`clear_balance.db`) 및 `dedupKey` 유니크 인덱스 | `localStorage` (`clear_balance_stitch_tx_v2` 등) + `src/types/ledger.ts` |
| `data/repository/TransactionRepository.kt` | Room DAO 래핑 및 푸시·엑셀 1:1 교차 중복 제거 | `src/App.tsx` + `src/utils/kakaoBankParser.ts` (`isDuplicateTransaction`) |
| `data/excel/ExcelTransactionImporter.kt` | Android Uri 기반 Apache POI 엑셀/CSV 파서 | `src/utils/excelImporter.ts` + `clientExcelCrypto.ts` (+ 브리지 POI 보조) |
| `notification/KakaoBankNotificationParser.kt` | Kotlin 정규식 기반 카카오뱅크·삼성페이 알림 파서 | `src/utils/kakaoBankParser.ts` (동일 규칙을 TypeScript로 이식) |
| `notification/ClearBalanceNotificationHelper.kt` | 정적 헬퍼 기반 상단 알림 게시기 | `MonthlyBudgetAndroidBridge.postNotification(...)` |

> **요약**: 만약 향후 앱 전체를 WebView 없이 100% 순수 Jetpack Compose + Room 네이티브 앱으로 전환하고 싶다면, 이 4절의 클래스들을 `MainActivity`의 `setContent { ClearBalanceTheme { ... } }`에 연결해 확장할 수 있는 기반 코드가 이미 `android/` 안에 보존되어 있다고 이해하면 됩니다.

---

## 5. 하나의 시나리오로 따라가는 안드로이드 클래스 전체 호출 순서

> 시나리오: **폰 화면이 꺼져 있는 상태에서 카카오뱅크 체크카드 `스타벅스 4,500원` 결제 알림이 도착한 뒤, 사용자가 10분 후 `월간살림` 앱을 켰다.**

1. **[백그라운드] OS → `KakaoBankNotificationListenerService.onNotificationPosted`**: 패키지명 `com.kakaobank.channel`을 확인하고 제목/본문을 추출해 JSON을 조립합니다.
2. **[큐 적재] `KakaoBankNotificationListenerService` → `PaymentNotificationQueue.enqueueAndDispatch`**: 현재 `MainActivity`가 떠 있지 않으므로(`dispatcherRef == null`), `SharedPreferences`(`clear_balance_push_queue_prefs`)에 JSON을 저장합니다.
3. **[앱 실행] 사용자 탭 → `MainActivity.onCreate`**: WebView를 생성하고 `"MonthlyBudgetAndroid"` 브리지를 연결한 뒤 `https://appassets.androidplatform.net/`을 로드합니다.
4. **[로딩 완료] `WebViewClient.onPageFinished` → `MonthlyBudgetAndroidBridge.flushPendingNotifications`**: `PaymentNotificationQueue.drainAll(context)`로 보관 중이던 스타벅스 결제 JSON을 꺼냅니다.
5. **[JS 전달] `MonthlyBudgetAndroidBridge` → `WebView` (`window.receivePaymentNotification`)**: `webView.post { webView.evaluateJavascript(...) }`로 React 앱(`src/App.tsx`)에 결제 내역을 전달합니다.
6. **[자동 등록 & 상단 알림] `src/App.tsx` → `MonthlyBudgetAndroidBridge.postNotification`**: 고정결제 규칙과 일치하면 자동 등록 후 안드로이드 상단 알림창에 결과를 띄우고, 일반 결제면 감지 대기열에 표시합니다.
