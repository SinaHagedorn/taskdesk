---
paths:
  - "server/approval.ts"
  - "web/approval.ts"
  - "electron/approval.cjs"
  - "ios/Taskdesk/Dock.swift"
---

Approval cards (passkey OKs on another site's page, e.g. a production guard): `approval` on ask_user, `server/approval.ts` (checks, the `check` poller run from `startTimers` in `runner.ts`), web `web/approval.ts` (popup) + the box in `Dock.tsx`, Mac app `electron/approval.cjs` (a small Chrome app window), iPhone `ApprovalButton` in `ios/Taskdesk/Dock.swift` (Safari sheet). Spec: docs/cards.md, "Approval cards".

See also (notes that name the same files; read them before you change shared rules): `cards-iphone`.
