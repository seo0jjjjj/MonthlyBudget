# 월간살림 (MonthlyBudget) — 로컬 앱 & 안드로이드 APK 빌드 가이드

**월간살림(MonthlyBudget)**은 외부 서버 없이 스마트폰 내부에서 100% 오프라인으로 동작하는 개인 가계부 앱입니다.
카카오뱅크·삼성페이 결제 알림 실시간 감지, 고정결제 자동 등록 + 상단 알림, 비밀번호가 걸린 엑셀/CSV/PDF 내보내기 및 불러오기까지 모두 기기 내부에서 처리됩니다.

---

## 주요 사양

- **앱 이름**: 월간살림 (영문명: MonthlyBudget)
- **Android 패키지명**: `com.monthlybudget.app`
- **지원 Android 버전**: Android 8.0 (API 26) 이상 / Target SDK 35 (Android 15)
- **Android 빌드 환경**: AGP `8.9.1`, Gradle `8.11.1`, Kotlin `2.0.21`, JDK `17`~`21`
- **인터넷 필요 여부**: 핵심 기능 전체 **완전 오프라인** 동작 *(선택적 Gmail 자동 발송 연동 시에만 네트워크 사용)*

---

## 선택 사항: Gmail 연동 설정

Gmail 연동이 필요한 경우에만 `.env.example`을 `.env.local`로 복사하고, Firebase 웹 앱의 **Firebase 전용 브라우저 키**를 `VITE_FIREBASE_API_KEY`에 넣으세요. Gemini API 키를 넣으면 안 됩니다. `.env.local`은 Git에 포함되지 않습니다. 배포 시에는 빌드 환경에 같은 변수를 설정한 뒤 다시 빌드하세요.

설정을 생략해도 기본 가계부 기능은 동작하고 Gmail 연동만 꺼집니다. `VITE_` 변수는 웹·APK의 클라이언트 번들에 포함되므로, 배포 번들에서 키를 숨기는 방법은 아닙니다.

---

## 방법 1. 안드로이드 로컬 앱(APK)으로 만들어 스마트폰에 설치하기 (권장)

> 카카오뱅크·삼성페이 결제 알림 백그라운드 자동 감지 및 안드로이드 다운로드 폴더 PDF 직접 저장 기능은 **안드로이드 APK**로 설치했을 때 100% 동작합니다.

### 0단계: 사전 준비물 설치 (PC)

1. **Node.js (v20 이상 권장)** — 웹 번들 빌드용
2. **Android Studio (Ladybug 이상 권장)** — 안드로이드 APK 빌드용
   - 설치 후 `Settings (또는 Preferences) > Languages & Frameworks > Android SDK`에서 **Android 15 (API 35)** SDK Platform과 Build-Tools가 설치되어 있는지 확인하세요.
   - Gradle JDK는 **JDK 17** 이상이 기본 선택되어 있어야 합니다. (`Settings > Build, Execution, Deployment > Build Tools > Gradle > Gradle JDK`)

---

### 1단계: 웹 앱 빌드 및 Android 에셋 동기화 (필수)

다운로드한 프로젝트 **최상위 루트 폴더**(이 `README.md`가 있는 위치)에서 터미널을 열고 아래 명령어를 순서대로 실행하세요.

```bash
npm install
npm run build
```

이 과정이 완료되면 다음이 자동으로 준비됩니다.
1. `dist/` 폴더에 최적화된 웹 앱 번들이 생성됩니다.
2. `vite.config.ts`의 빌드 후처리 플러그인이 `dist/` 내용을 **`android/app/src/main/assets/dist/`** 경로로 자동 복사합니다.

> **중요**: 안드로이드 APK는 인터넷이나 외부 서버가 아니라 앱 내부 `assets/dist/` 폴더의 파일을 직접 읽어 실행합니다. 웹 코드를 수정했을 때도 반드시 `npm run build`를 한 번 실행한 뒤 APK를 다시 빌드해야 변경 사항이 반영됩니다.

---

### 2단계: Android Studio에서 `android` 폴더 열기

1. **Android Studio**를 실행하고 **Open**을 클릭합니다.
2. 프로젝트 최상위 폴더가 아니라 그 안의 **`android` 폴더**만 선택해서 엽니다.
   - 올바른 예: `.../프로젝트폴더/android`
3. 상단/하단에 **Gradle Sync**가 자동으로 시작됩니다. 처음 열 때는 필요한 라이브러리(AndroidX, Compose, Apache POI 등)를 내려받으므로 1~3분 정도 기다려 주세요.

> **참고 (`gradlew` 파일이 보이지 않을 때)**: 이 저장소는 Android Studio에서 바로 열 수 있는 Gradle 프로젝트로 구성되어 있습니다. Android Studio로 `android` 폴더를 열면 자동으로 Gradle 동기화가 진행됩니다. 만약 Android Studio UI 대신 터미널 명령줄만으로 빌드하고 싶다면, PC에 Gradle이 설치된 상태에서 `android/` 폴더 안에서 `gradle wrapper`를 한 번 실행한 뒤 `./gradlew assembleDebug`를 사용할 수 있습니다.

---

### 3단계: APK 파일 만들기 또는 폰에 바로 설치하기

#### 방법 A: USB로 스마트폰에 바로 설치하기 (가장 빠름)
1. 스마트폰에서 **개발자 옵션 > USB 디버깅**을 켭니다.
2. PC와 스마트폰을 USB 케이블로 연결하고 연결 허용 팝업을 수락합니다.
3. Android Studio 상단 툴바에서 연결된 기기가 선택된 것을 확인한 뒤 **Run (`▶`)** 버튼을 누르면 즉시 빌드 후 폰에 설치됩니다.

#### 방법 B: `.apk` 파일로 뽑아서 스마트폰에 옮겨 설치하기
1. Android Studio 상단 메뉴에서 **`Build > Build App Bundle(s) / APK(s) > Build APK(s)`**를 클릭합니다.
2. 빌드가 끝나면 우측 하단 알림의 **locate**를 누르거나 아래 경로에서 APK 파일을 찾습니다.
   ```text
   android/app/build/outputs/apk/debug/app-debug.apk
   ```
3. 이 `app-debug.apk` 파일을 스마트폰으로 복사(USB, 카카오톡 나에게 보내기, Google Drive 등)한 뒤 파일 앱에서 눌러 설치합니다. *(최초 1회 "출처를 알 수 없는 앱 설치 허용" 필요)*

#### 정식 서명(Release) APK가 필요한 경우
1. Android Studio 메뉴에서 **`Build > Generate Signed App Bundle / APK...`**를 선택합니다.
2. **APK** 선택 → 새 Key Store 파일 생성(또는 기존 키 선택) → **release** 빌드 타입 선택 후 완료합니다.
3. 생성 위치: `android/app/build/outputs/apk/release/app-release.apk`

---

### 4단계: 스마트폰 설치 후 필수 권한 3가지 켜기

APK 설치 후 **월간살림** 앱을 처음 실행하면 권한 안내가 뜹니다. 앱 내 **우측 상단 톱니바퀴(설정) > 안드로이드 필수 권한 및 알림**에서도 언제든 상태를 확인하고 설정 화면으로 바로 이동할 수 있습니다.

1. **결제 알림 접근 권한 (`NotificationListenerService`) — 필수**
   - 경로: `[스마트폰 설정 > 알림 > 알림 접근 허용 > 월간살림 ON]`
   - 역할: 카카오뱅크·삼성페이 결제 푸시가 뜰 때 앱을 켜지 않아도 내역을 자동 감지합니다.
   - *(Android 13 이상에서 사이드로딩(APK 직접 설치) 시 "보안상의 이유로 제한된 설정"이라고 뜨면 `[설정 > 애플리케이션 > 월간살림 > 우측 상단 ⋮ 메뉴 > 제한된 설정 허용]`을 먼저 한 번 누른 뒤 알림 접근을 켜 주세요.)*
2. **상단 알림 표시 권한 (`POST_NOTIFICATIONS`)**
   - 역할: ChatGPT·유튜브 프리미엄 같은 **고정결제 자동 등록 결과**, PDF 내보내기/불러오기 완료를 안드로이드 상단 알림창에 띄웁니다.
3. **배터리 최적화 제외 (`제한 없음`) — 권장**
   - 경로: `[스마트폰 설정 > 애플리케이션 > 월간살림 > 배터리 > 제한 없음]`
   - 역할: 화면이 꺼져 있거나 앱을 닫아 둔 상태에서도 실시간 결제 감지가 중단되지 않도록 유지합니다.

---

## 방법 2. PC 로컬 환경에서 웹/PWA로 실행하기

안드로이드 APK 빌드 없이 PC 브라우저나 로컬 서버로 먼저 테스트하고 싶을 때 사용합니다.

### 무서버 로컬 정적 실행 (APK 내부와 동일한 오프라인 모드)
```bash
npm install
npm run build
npm run preview
```
- 브라우저에서 표시되는 로컬 주소(기본 `http://localhost:4173`)로 접속합니다.
- 거래 저장, 예산 관리, 비밀번호 걸린 `.xlsx` 복호화, CSV/PDF 내보내기 및 불러오기 모두 백엔드 서버 없이 브라우저 내부에서 동작합니다.

### 개발 서버 실행
```bash
npm install
npm run dev
```
- `http://localhost:3000`에서 실행됩니다.

> **웹/PWA 방식의 한계**: 브라우저 보안 정책상 웹/PWA 버전에서는 다른 앱(카카오뱅크·삼성페이)의 푸시 알림을 자동으로 가로챌 수 없습니다. 실시간 결제 자동 감지는 **방법 1(안드로이드 APK)**을 사용해야 동작합니다.

---

## 프로젝트 구조 요약

```text
├── src/                         # React + TypeScript 프론트엔드 (100% 로컬 저장/암복호화/PDF)
│   ├── components/              # 가계부 메인 원형 그래프, 결제 감지, 설정, 엑셀/PDF 모달 등
│   └── utils/                   # 카카오뱅크/삼성페이 파서, 클라이언트 엑셀 복호화, PDF 생성, 안드로이드 브리지
├── public/                      # PWA 아이콘 및 서비스 워커 알림 핸들러
├── vite.config.ts               # 빌드 최적화 및 dist -> android/app/src/main/assets/dist 자동 동기화
└── android/                     # 오프라인 단독 실행 안드로이드 앱 프로젝트
    └── app/src/main/
        ├── AndroidManifest.xml  # 알림 수신/표시, 배터리 최적화 제외, 구형 기기 저장소 권한
        ├── assets/dist/         # npm run build 시 생성되는 오프라인 웹 앱 번들
        └── java/com/monthlybudget/app/
            ├── MainActivity.kt                          # 오프라인 WebView 로컬 에셋 서빙 및 권한 관리
            ├── bridge/MonthlyBudgetAndroidBridge.kt     # JS <-> Android 상단 알림·파일 저장·권한 브리지
            └── notification/
                ├── KakaoBankNotificationListenerService.kt # 카카오뱅크·삼성페이 실시간 알림 감지기
                └── PaymentNotificationQueue.kt             # 앱 종료 중 감지된 알림 임시 저장 큐
```

---

## 자주 발생하는 문제 해결 (FAQ)

- **Q. APK를 설치하고 실행했는데 흰 화면(또는 에러 페이지)만 나와요.**
  - `npm run build`를 실행하지 않고 `android/`만 빌드해서 `android/app/src/main/assets/dist/`가 비어 있을 때 발생합니다. 루트 폴더에서 `npm run build`를 먼저 실행한 뒤 Android Studio에서 다시 APK를 빌드하세요.
- **Q. Android 13 이상 폰에서 "알림 접근 허용" 스위치가 회색으로 비활성화되어 안 눌려요.**
  - Google Play 스토어가 아닌 APK 직접 설치 앱에 대한 안드로이드 기본 보안 정책입니다. `[폰 설정 > 애플리케이션 > 월간살림 > 우측 상단 ⋮ 버튼 > 제한된 설정 허용]`을 누른 뒤 다시 알림 접근 허용을 켜면 정상 작동합니다.
- **Q. 고정결제 자동 등록 알림이 상단에 안 떠요.**
  - 앱 내 `설정 > 안드로이드 필수 권한 및 알림`에서 **상단 알림 표시 권한**이 `허용됨`인지 확인하고 `상단 알림 테스트` 버튼으로 확인해 보세요.
- **Q. 코드 수정 후 APK에 반영이 안 돼요.**
  - `src/` 수정 후에는 항상 `npm run build`를 다시 실행해 `android/app/src/main/assets/dist/`를 갱신한 다음 Android Studio에서 앱을 다시 빌드해야 합니다.
