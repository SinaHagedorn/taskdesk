---
paths:
  - "web/view.ts"
  - "ios/Taskdesk/API.swift"
  - "web/view.cases.json"
  - "web/view.test.ts"
  - "ios/TaskdeskTests/ViewTests.swift"
---

`web/view.ts`: the list a task shows in (Needs input, Working, Workflows, Reminders, Archived) and `needsYou`; one rule for the web, the Mac app and the server's push (`push.ts`). The iPhone has it again in Swift (`TaskItem.view` in `ios/Taskdesk/API.swift`). Both run the cases of `web/view.cases.json` (`web/view.test.ts`, `ios/TaskdeskTests/ViewTests.swift` in the iOS CI): change them together. A schedule never hides an agent at work: Workflows only while the task is idle between runs.

See also (notes that name the same files; read them before you change shared rules): `android-app`, `bots`.
