---
paths:
  - "web/Artifacts.tsx"
  - "web/artifacts.ts"
  - "web/previews.ts"
  - "android/app/src/main/java/dev/taskdesk/mobile/Panes.kt"
  - "android/app/src/main/java/dev/taskdesk/mobile/ui/Beside.kt"
  - "server/previews.test.ts"
  - "server/mobilepreview.test.ts"
  - "server/mobilepreviewteam.test.ts"
---

Artifacts tab (`web/Artifacts.tsx`, pure parts `web/artifacts.ts`, tested), like Conductor's: the top of the details panel shows tiles of the pages the session made, newest first: pages the agent showed with `widget` (one tile per title with a live thumbnail; opens full screen with its versions and comments) and previews; images, videos and pull requests are in Outputs; its heading folds it (kept on this device). Previews (`web/previews.ts`): every page an agent opens with `ui` open_artifact is kept on its task (`Task.previews`, `addPreview` in `store.ts`, newest first, at most 8), so its tile opens the page in the preview again, also after it was closed. The phone apps show them too: the chat's Preview button (tinted while the agent's newest page is not shown yet) lists them, and a page the agent opens while the chat is open is offered by a banner ("Opened in the preview", Open, Not now) or, where the preview stands beside the chat, shown there at once. Beside the chat on two screens and wide windows like the desktop (iPhone: the iPhone Duo open and the iPad, the split view's right page, `Beside.preview` in `ios/Taskdesk/TaskListView.swift`; Android: a separating vertical fold or hinge (Jetpack WindowManager) or a window from 600 dp, `Panes.kt` + `ui/Beside.kt`), else full screen. A task's files (`/preview/<token>/…`) never load from the network in the phone's web view: iOS's `PreviewScheme` (a `taskdesk-preview://task/…` scheme handler) and Android's `shouldInterceptRequest` on `https://preview.taskdesk.invalid` answer each request through the app's own connection (`previewFile`: bearer token, and the node's secret on the Taskdesk network), so relative links and assets work on Tailscale and the Taskdesk network alike; a redirect becomes a page that goes on, only within the task's files. The phone listener serves `/preview/` with the bearer token only for tasks the person may read (`previewCtx` in `server/mobile.ts`, `can(…, 'read')`); without one (older apps) by whois, as before. Pages on the person's computer (localhost) say so. Tests `server/previews.test.ts`, `server/mobilepreview.test.ts`, `server/mobilepreviewteam.test.ts`, iOS `PreviewLinkTests`, Android `PreviewsTest`, `PanesTest`.
