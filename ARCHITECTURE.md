# 월간살림(MonthlyBudget) 전체 시스템 아키텍처

이 문서는 **월간살림(MonthlyBudget)** 프로젝트의 루트 폴더에 있는 **Node.js/React/Vite 웹 계층**과 그 내부의 **`android/` 안드로이드 앱 계층**이 어떻게 연결되어 인터넷 없는 완전 오프라인 모바일 앱으로 동작하는지 이해하기 위해 작성한 학습 문서입니다. 코드를 처음 열어본 독자도 “무엇이 어디에 있고, 왜 이렇게 나뉘어 있으며, 실제로 어떤 순서로 빌드되고 실행되는지”를 스스로 설명할 수 있도록 개념 사이의 관계를 따라 정리했습니다.

![월간살림 전체 시스템 아키텍처](./src/assets/images/app_system_architecture_1795782526125.jpg)

---

## 1. 한눈에 보는 전체 흐름: 웹 프로젝트가 안드로이드 앱이 되는 과정

처음 루트 폴더를 열면 흔히 **“루트에 `server.ts`(Node.js 서버)와 `src/`(React 웹)가 있고, 그 안에 `android/`(Kotlin 안드로이드) 폴더가 따로 있는데 두 프로그램이 네트워크로 통신하는가?”**라는 의문이 생깁니다.

정답은 **아니오**입니다. 이 프로젝트의 전체 관계는 한 문장으로 요약됩니다.

> **루트의 Vite(`vite.config.ts`)가 `src/`의 React/TypeScript 웹 앱을 정적 파일 묶음(`dist/`)으로 컴파일한 뒤 `android/app/src/main/assets/dist/`에 복사하면, 안드로이드의 `MainActivity`가 그 정적 파일들을 앱 내부 가상 HTTPS 주소로 직접 띄우고, `MonthlyBudgetAndroidBridge`를 통해 스마트폰의 네이티브 기능(결제 알림 감지, 상단 알림바, 다운로드 폴더 저장)만 연결합니다.**

즉, 루트의 React 코드는 서버에 올라가는 웹사이트가 아니라 **안드로이드 APK 내부에 포장되어 들어가는 화면(UI)이자 오프라인 계산 엔진**입니다.

---

## 2. 왜 이렇게 나뉘어 있는가? (웹 계층 + 안드로이드 계층의 역할 분담)

### 2.1 루트 웹 계층 (`src/`, `vite.config.ts`)

* **정의**: 사용자에게 보이는 화면(원형 소비 게이지, 달력, 6개월 추이, 모달)과 가계부 데이터 연산·암호화 엑셀 복호화·PDF 생성을 담당하는 **TypeScript + React 19 싱글 페이지 애플리케이션(SPA)**입니다.
* **필요성**: 동일한 가계부 화면과 계산 로직을 PC 브라우저, 스마트폰 PWA, 안드로이드 APK에서 중복 개발 없이 한 번만 작성해 유지하기 위해 필요합니다.
* **동작 원리**:
  1. `src/main.tsx`가 React 앱을 `<div id="root">`에 마운트하기 직전에 `localStorage`에서 다크 모드(`clear_balance_dark_mode_v1`)를 먼저 읽어 화면 깜빡임(FOUC)을 막습니다.
  2. `src/App.tsx`가 모든 거래 목록, 목표 예산, 커스텀 태그, 이름 치환 규칙(`merchantMappings`), 고정결제 자동 등록 규칙(`autoRegisterRules`)의 **단일 진실 공급원(Single Source of Truth)** 역할을 맡아 변경 즉시 `localStorage`에 기록합니다.
  3. 무거운 모달(`SettingsModal`, `ExportPdfModal`, `KakaoDetectModal` 등)과 대용량 라이브러리(`xlsx`, `jspdf`)는 `React.lazy()`와 동적 `import()`로 분리해 초기 로딩 속도를 높입니다.
* **예제와 결과**: 사용자가 설정 모달에서 `PDF 내보내기`를 누르면 `App.tsx`가 `ExportPdfModal`을 동적 로드하고, `src/utils/pdfReport.ts`가 HTML5 Canvas로 A4 리포트를 그린 뒤 `jsPDF`로 PDF 바이너리를 만들어 기기에 저장합니다. 이 전 과정은 외부 서버를 전혀 호출하지 않습니다.

### 2.2 왜 루트에 `server.ts` (Node/Express)가 있는데 무서버 APK로 동작하는가?

처음 코드를 보면 루트에 `server.ts`와 `express`가 있어 “서버가 꼭 켜져 있어야 하나?”라고 헷갈리기 쉽습니다. 각 실행 방식에 따라 `server.ts`의 사용 여부가 다릅니다.

| 비교 항목 | 개발 모드 (`npm run dev`) | 정적 프리뷰 (`npm run preview`) | 안드로이드 APK (`android/`) |
| :--- | :--- | :--- | :--- |
| **실행 주체** | `tsx server.ts` (Node Express + Vite 미들웨어) | Vite 정적 파일 서버 | Android `MainActivity` 내 `WebView` |
| **포트 / 주소** | `http://localhost:3000` | `http://localhost:4173` | `https://appassets.androidplatform.net/` (로컬 가상 주소) |
| **인터넷/서버 필요 여부** | 개발 PC 로컬 서버 실행 중 | 정적 파일 서빙만 필요 | **완전 오프라인 (서버 0개)** |
| **암호화 엑셀/PDF 파싱** | 클라이언트 우선 + 외부 PDF만 `/api/excel/parse` 보조 | 브라우저 내부 100% 클라이언트 처리 | **WebCrypto/crypto-js + Apache POI 네이티브 복호화** |
| **카카오뱅크·삼성페이 자동 감지** | 수동 테스트 시뮬레이션만 가능 | 수동 테스트 시뮬레이션만 가능 | **OS `NotificationListenerService`로 백그라운드 실시간 감지** |

정리하면 `server.ts`는 **개발 중 빠른 미리보기 서버**이자 **외부 타사 텍스트 PDF를 올렸을 때의 온라인 보조 파서**일 뿐이며, 핵심 가계부 기능 전체는 클라이언트(`src/utils/`)와 안드로이드(`android/`)만으로 100% 독립 실행됩니다.

---

## 3. 핵심 동작 원리 4가지 (절차와 코드 연결)

### 3.1 빌드 동기화 절차: `npm run build`가 APK를 준비하는 과정

> 상황: 개발자가 `src/App.tsx`에서 예산 버튼 문구를 수정한 뒤, 이를 스마트폰용 APK에 반영하려 합니다.

1. 루트 폴더에서 `npm run build`를 실행하면 `package.json`의 `"build": "vite build"`가 동작합니다.
2. Vite는 `src/`와 `public/`(앱 아이콘 `월간살림`, 서비스 워커 `sw-notifications.js`)을 `dist/` 폴더에 번들링합니다.
3. 이때 `vite.config.ts` 안에 정의된 커스텀 플러그인 `copy-unbundled-src-assets`의 `closeBundle` 훅이 자동으로 실행됩니다.

```ts
// vite.config.ts 일부
const androidDistDir = path.resolve(__dirname, 'android/app/src/main/assets/dist');
const androidDir = path.resolve(__dirname, 'android/app/src/main');
if (fs.existsSync(distDir) && fs.existsSync(androidDir)) {
  fs.rmSync(androidDistDir, { recursive: true, force: true });
  fs.mkdirSync(androidDistDir, { recursive: true });
  fs.cpSync(distDir, androidDistDir, { recursive: true, force: true });
}
```

* **문법과 실행 해석**:
  * `closeBundle`은 Vite가 `dist/` 생성을 완전히 끝낸 직후 호출하는 마무리 함수입니다.
  * `fs.rmSync(..., { recursive: true, force: true })`로 이전 안드로이드 에셋을 깨끗이 지운 뒤, `fs.cpSync(distDir, androidDistDir, ...)`로 방금 만든 `dist/`를 `android/app/src/main/assets/dist`에 통째로 복사합니다.
* **결과**: 안드로이드 프로젝트를 따로 수정하지 않아도 APK 내부에 최신 웹 화면이 그대로 들어갑니다. 반대로 **`npm run build`를 생략하고 Android Studio만 실행하면 예전 화면이나 빈 화면이 뜨는 이유**가 바로 이 복사 단계를 건너뛰었기 때문입니다.

---

### 3.2 가상 HTTPS 매핑: 왜 `file:///android_asset/` 대신 `appassets.androidplatform.net`을 쓰는가?

* **정의**: 안드로이드 `MainActivity`가 WebView의 요청을 가로채(`shouldInterceptRequest`) APK 내부 `assets/dist/` 파일을 돌려주면서, 브라우저 엔진에는 마치 **`https://appassets.androidplatform.net/`** 보안 사이트에 접속한 것처럼 보이게 만드는 로컬 매핑 기법입니다.
* **필요성**: 일반 로컬 경로인 `file:///android_asset/index.html`로 웹을 열면 브라우저 보안 정책(Same-Origin Policy) 때문에 ES 모듈(`<script type="module">`), `localStorage`, Service Worker, `crypto.subtle`(WebCrypto) 같은 최신 웹 API가 차단됩니다.
* **동작 원리**:
  1. `MainActivity`가 `webView.loadUrl("https://appassets.androidplatform.net/")`를 호출합니다.
  2. 이 주소는 실제로 외부 인터넷 DNS로 나가지 않고, `WebViewClient.shouldInterceptRequest`가 즉시 가로채 `assets.open("dist/$cleanPath")`로 APK 내부 파일을 읽어 `WebResourceResponse`로 반환합니다.
  3. 파일이 없으면 SPA 라우팅 폴백으로 `dist/index.html`을 돌려줍니다.
* **결과**: 비행기 모드(인터넷 완전 차단) 상태에서도 WebCrypto 비밀번호 복호화와 `localStorage` 영속 저장이 오류 없이 실행됩니다.

---

### 3.3 오프라인 파일 복호화와 무손실 PDF 왕복

#### (1) 비밀번호가 걸린 엑셀(.xlsx) 오프라인 복호화 (`src/utils/clientExcelCrypto.ts` + `excelImporter.ts`)
* **정의**: 카카오뱅크 등에서 내려받은 암호화 `.xlsx` 파일을 서버로 보내지 않고 기기 내부에서 복호화하는 2단계 파이프라인입니다.
* **필요성**: 은행 거래내역 엑셀은 개인정보 보호를 위해 비밀번호가 걸려 있는 경우가 많습니다.
* **동작 원리**:
  1. `isEncryptedExcelBytes()`가 파일 첫 8바이트 매직 넘버(`D0 CF 11 E0 A1 B1 1A E1`, OLE CFB 컨테이너)를 검사해 암호화 여부를 판별합니다.
  2. 1차로 `decryptExcelBytesOffline()`이 SheetJS(`xlsx`) 내장 `CFB` 파서로 `EncryptionInfo` XML과 `EncryptedPackage`를 꺼낸 뒤, ECMA-376 Agile(10만 회 해시 반복) 또는 Standard 규격으로 키를 유도해 `crypto-js` AES로 복호화합니다.
  3. 만약 브라우저 엔진이 처리하지 못하는 구형/특수 암호화 규격이면(`UNSUPPORTED_ENCRYPTION`), 2차로 안드로이드 브리지(`window.MonthlyBudgetAndroid.decryptExcelBase64`)를 호출해 Kotlin에 내장된 **Apache POI (`POIFSFileSystem` + `Decryptor`)**로 로컬 복호화를 마저 시도합니다.

#### (2) 무손실 PDF 내보내기 및 재불러오기 (`pdfReport.ts` ↔ `excelImporter.ts`)
* **원리**: `pdfReport.ts`가 사람이 읽기 좋은 A4 리포트 이미지를 PDF로 만들 때, PDF 문서 속성 `/Keywords` 필드에 거래 목록 JSON을 Base64로 인코딩한 표식(`MONTHLY_BUDGET_LEDGER_V1:...`)을 함께 심습니다.
* **결과**: 나중에 사용자가 그 PDF를 다시 `설정 > 불러오기`에 넣으면, OCR이나 외부 서버 없이도 `excelImporter.ts`가 파일 바이트에서 `MONTHLY_BUDGET_LEDGER_V1:`(또는 구버전 `CLEAR_BALANCE_LEDGER_V1:`) 문자열을 직접 찾아내 날짜·금액·카테고리·메모를 **100% 무손실 복원**합니다.

---

### 3.4 결제 감지 → 고정결제 자동 등록 → 안드로이드 상단 알림 흐름

> 상황: 사용자가 평소 `ChatGPT 29,000원` 결제를 **다음부터 자동 등록** 규칙으로 켜 두었고, 화면이 꺼진 상태에서 카카오뱅크 결제 알림이 도착했습니다.

1. 스마트폰 OS가 알림을 띄우면 `KakaoBankNotificationListenerService`가 패키지명(`com.kakaobank.channel` 등)을 확인해 `PaymentNotificationQueue`에 JSON으로 적재합니다.
2. 앱이 켜져 있으면 즉시(꺼져 있으면 다음 앱 실행 시 `onPageFinished` / `onResume`에서 `flushPendingNotifications()`로) WebView의 전역 함수 `window.receivePaymentNotification(payload)`를 호출합니다.
3. `src/App.tsx`의 `handleIncomingPaymentPayload`가 알림 문구를 파싱(`parseKakaoBankNotification`)하고, 기억된 이름 규칙(`merchantMappings`)을 적용한 뒤 `runAutoRegisterOnItems`를 실행합니다.
4. `autoRegisterRules`에 이름·금액이 일치하고 활성화된(`enabled: true`) 규칙이 있으면, 사용자 확인 대기열(`pendingItems`)에 넣지 않고 즉시 거래를 등록(`transactions` 추가)합니다.
5. 마지막으로 `dispatchAndroidNotification`(`src/utils/androidNotification.ts`)이 1순위로 `window.MonthlyBudgetAndroid.postNotification(...)`를 호출해 안드로이드 상단 상태바(Notification Shade)에 **“고정결제 자동 등록 완료”** 알림을 띄웁니다.

---

## 4. 전체 디렉터리 지도와 주요 파일 역할

```text
/ (프로젝트 루트)
├── package.json                 # 의존성 및 실행 스크립트 (dev, build, preview, lint)
├── vite.config.ts               # React/Tailwind/PWA 설정 + dist -> android/assets/dist 자동 복사
├── server.ts                    # 개발용 Express+Vite 통합 서버 (포트 3000) & 외부 PDF 보조 파서
├── index.html                   # SPA 진입 HTML (타이틀 "월간살림", 웹폰트, viewport)
├── public/                      # PWA 아이콘(월간살림) 및 sw-notifications.js (알림 클릭 이동)
├── src/
│   ├── main.tsx                 # Service Worker 등록(registerSW), FOUC 방지 다크모드 초기화
│   ├── App.tsx                  # 전체 상태 SSOT, localStorage 동기화, 자동등록·알림 오케스트레이터
│   ├── types/ledger.ts          # 거래(LedgerTransaction), 고정규칙(AutoRegisterRule), 설정 타입
│   ├── components/              # 4대 탭 뷰(StitchViews.tsx) + 7종 지연 로딩 모달
│   └── utils/
│       ├── kakaoBankParser.ts       # 카카오뱅크·삼성페이 알림 문구 파서 및 카테고리 추론
│       ├── autoRegisterRules.ts     # 고정결제 매칭 및 자동 등록 엔진
│       ├── merchantMappings.ts      # "다음에도 기억" 결제처 이름 자동 치환
│       ├── pendingGrouping.ts       # 동일 결제에 대한 카카오뱅크+삼성페이 교차 앱 중복 묶음
│       ├── clientExcelCrypto.ts     # 100% 오프라인 ECMA-376 암호화 엑셀(.xlsx) 복호화기
│       ├── excelImporter.ts         # CSV / 평문·암호화 엑셀 / 월간살림 PDF 통합 임포터
│       ├── pdfReport.ts             # Canvas+jsPDF 리포트 생성 & MONTHLY_BUDGET_LEDGER_V1 메타 삽입
│       ├── androidNotification.ts   # APK 브리지 -> ServiceWorker -> Notification 3단 알림 발송기
│       └── googleGmailAuth.ts / gmailSender.ts # 선택적 Gmail PDF 발송 (Firebase Google OAuth)
├── android/                     # 오프라인 단독 실행 Android 앱 (상세 구조는 ANDROID_ARCHITECTURE.md 참조)
├── ARCHITECTURE.md              # (현재 문서) 루트-안드로이드 통합 아키텍처 학습서
├── ANDROID_ARCHITECTURE.md      # 안드로이드 내부 클래스·권한·네이티브 브리지 아키텍처 학습서
└── README.md                    # Windows/Mac 로컬 빌드 및 APK 설치 절차서
```

---

## 5. 환경 및 빌드 오류 해결 사례 기록

프로젝트 설정 중 실제로 발생했던 핵심 오류 3가지를 **원인 → 근거 → 수정 대상 → 해결 방법** 순서로 정리합니다.

### 사례 1: Windows에서 `npm install` 시 Vite와 `esbuild` 버전 충돌
* **원인**: `package.json`의 `devDependencies`에 명시된 `esbuild` 버전 범위(`^0.25.0`)가 `vite`(`^8.3.0`)가 내부적으로 요구하는 바이너리 버전과 Windows 환경에서 충돌을 일으켰습니다.
* **수정 대상**: 프로젝트 루트 설정 파일 (`package.json`)
* **해결 방법**: `devDependencies`의 `"esbuild"` 값을 `"0.28.2"`로 직접 고정했습니다. (환경에 맞는 `0.28.x` 호환 패치 버전으로 고정한 것이며, 이후 `npm install` 시 바이너리 충돌 없이 설치됩니다.)

### 사례 2: Android Studio Gradle Sync 시 `TOML syntax error` 발생
* **원인**: Gradle Version Catalog 파일(`libs.versions.toml`)의 별칭(alias) 이름에는 중첩 테이블을 의미하는 점(`.`)을 쓸 수 없고 하이픈(`-`)이나 밑줄(`_`)만 허용됩니다. 기존 파일에 `androidx.ui-graphics`처럼 점이 들어가 있었습니다.
* **근거 로그**:
  `In version catalog libs, entries 'androidx.ui-graphics' and 'androidx.ui-tooling-preview' are not valid aliases. Dots (.) in TOML keys create nested entries`
* **수정 대상**: 안드로이드 프로젝트 설정 (`android/gradle/libs.versions.toml`)
* **해결 방법**: 두 항목의 점을 하이픈으로 변경해 `androidx-ui-graphics`, `androidx-ui-tooling-preview`로 수정했습니다. *(참고: `android/app/build.gradle.kts`에서는 `libs.androidx.ui.graphics`처럼 점으로 참조해야 하는데, Gradle이 TOML의 `-`를 Kotlin DSL의 `.`로 자동 변환하기 때문에 올바른 연결이 됩니다.)*

### 사례 3: 최신 Android Studio(Gradle 9.6.0)에서 AGP 버전·AndroidX 설정 충돌
* **원인**: `android/gradle/wrapper/gradle-wrapper.properties`와 `android/gradle.properties`가 없으면 최신 Android Studio가 기본 내장 Gradle(9.6.0)로 동기화를 시도하여 AGP 8.x 플러그인 및 AndroidX 라이브러리와 충돌합니다.
* **수정 대상**: 안드로이드 프로젝트 Gradle 설정 (`android/gradle/wrapper/gradle-wrapper.properties`, `android/gradle.properties`, `android/gradle/libs.versions.toml`)
* **해결 방법**:
  1. `gradle-wrapper.properties`에 `gradle-8.11.1-bin.zip`을 명시하고, `libs.versions.toml`의 `agp`를 `"8.9.1"`(Gradle 8.11.1 공식 호환 버전)로 맞추었습니다.
  2. `android/gradle.properties`에 `android.useAndroidX=true`를 추가해 AndroidX 라이브러리 의존성이 정상 해석되도록 했습니다.

---

## 다음 읽을거리
* 안드로이드 `android/` 폴더 내부의 모든 Kotlin 클래스(`MainActivity`, `MonthlyBudgetAndroidBridge`, `KakaoBankNotificationListenerService`, `PaymentNotificationQueue` 및 레거시 Compose/Room 클래스)의 상세 구조는 **`ANDROID_ARCHITECTURE.md`**에서 이어집니다.
