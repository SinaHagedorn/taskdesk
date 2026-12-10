---
paths:
  - "android/**"
  - "server/fcm.ts"
  - "android/app/src/main/java/dev/taskdesk/mobile/ViewRule.kt"
  - "web/view.cases.json"
  - "android/app/src/main/java/dev/taskdesk/mobile/Dock.kt"
  - "web/dock.test.ts"
  - "android/app/src/main/java/dev/taskdesk/mobile/TodoRules.kt"
  - "web/todos.ts"
  - "android/app/src/main/java/dev/taskdesk/mobile/secure/**"
  - "scripts/onepassword-sdk-android.sh"
  - "android/app/src/main/java/dev/taskdesk/mobile/vault/**"
  - "android/app/src/main/java/dev/taskdesk/mobile/ui/Protected.kt"
  - "server/vault.ts"
  - "android/app/src/main/java/dev/taskdesk/mobile/vault/Passwords.kt"
  - "android/app/src/main/java/dev/taskdesk/mobile/ui/Passwords.kt"
  - "server/pwstore.ts"
  - "android/app/src/main/java/dev/taskdesk/mobile/autofill/**"
  - "server/pwstore.cases.json"
  - "android/app/src/main/java/dev/taskdesk/mobile/MeshNode.kt"
  - "mesh/mobile/**"
  - "scripts/mesh-android.sh"
  - "android/app/src/main/java/dev/taskdesk/mobile/LiveBrowser.kt"
  - "android/app/src/main/java/dev/taskdesk/mobile/ui/LiveBrowserScreen.kt"
  - "android/app/src/main/java/dev/taskdesk/mobile/LiveVideo.kt"
  - "android/app/src/main/java/dev/taskdesk/mobile/DemoLive.kt"
  - "android/app/src/main/java/dev/taskdesk/mobile/Live.kt"
  - "android/play/**"
  - ".github/workflows/android.yml"
  - "android/app/src/main/java/dev/taskdesk/mobile/IssueRules.kt"
  - "android/app/src/main/java/dev/taskdesk/mobile/ui/IssuesScreen.kt"
  - "web/issues.ts"
---

`android/`: the Android app (Kotlin + Jetpack Compose), the iPhone app's features in phases (docs/android.md is the guide, docs/maintainers/android.md the plan). Same phone listener and allowlist as the iPhone; push through FCM next to APNs (`server/fcm.ts`, `Device.platform: 'fcm'` in `push.ts`; key `TASKDESK_SECRET_FCM_KEY`). Its `ViewRule.kt` runs every case of `web/view.cases.json` too (`ViewRuleTest`), its `Dock.kt` (cards, phase 2) the cases of `web/dock.test.ts` (`DockTest`), its `TodoRules.kt` (phase 3: to-dos, voice, attachments, media, Bots, usage, offline cache) the rules of `web/todos.ts`: change them together. Phase 4 (Protected): Keystore keys behind `BiometricPrompt` (`secure/`), protected connectors, computer guard, website logins (1Password SDK in a WebView, `scripts/onepassword-sdk-android.sh`) and SMS codes (SMS User Consent API) in `vault/` and `ui/Protected.kt`; `GET /api/vault?platform=android` gives it its own OAuth redirects (`providers(env, platform)` in `vault.ts`). Taskdesk's own vaults on the phone (docs/passwords.md "On the phone"): Settings › Protected › Passwords (`vault/Passwords.kt`, `ui/Passwords.kt`; the phone listener's `/api/vault/passwords`, `phoneVaultsOf` in `pwstore.ts`, the same answer the iPhone reads) and Taskdesk as the phone's autofill service and Credential Manager provider (`autofill/`, every fill behind the approval in `FillActivity`; tests `PasswordsTest` with `server/pwstore.cases.json`). The Taskdesk network without Tailscale: `MeshNode.kt` runs the gomobile `.aar` of `mesh/mobile` (`scripts/mesh-android.sh`), `Pairing.parseJoin` takes `taskdesk://join`, `Api` goes to its local proxy with `X-Taskdesk-Net` (docs/android.md). Phase 5: the server browser's live view (`LiveBrowser.kt` the connection, `ui/LiveBrowserScreen.kt`, `LiveVideo.kt` WebRTC in a WebView with a fallback to frames, `DemoLive.kt` for the demo; the pure rules in `Live.kt`, tested in `LiveTest`), the Browser tab and the card's button; Play listing assets in `android/play/`. CI: `.github/workflows/android.yml` (debug APK as the artifact). Its To-dos tab (`IssueRules.kt`, `ui/IssuesScreen.kt`) ports the rules of `web/issues.ts` (`IssueRulesTest`).

See also (notes that name the same files; read them before you change shared rules): `http-server-routes`, `cards-iphone`, `cards-web`, `protected-connectors`, `password-manager`, `todos-issues`, `view-lists`.
