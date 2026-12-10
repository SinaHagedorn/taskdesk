---
paths:
  - "ios/TaskdeskShare/**"
  - "ios/Taskdesk/ShareInbox.swift"
---

`ios/TaskdeskShare`: the iPhone's share extension (Android's share target): text, links and files from another app's share sheet go through the App Group into New task (`ios/Taskdesk/ShareInbox.swift`, `Store.takeShared`; taskdesk://share, or the next time the app comes to the front). The task's ⋯ menu also has Rename and Model… (`ModelPicker` in `TaskDetailView.swift`, `GET /api/models`, the `model` action), Later has Monday 9:00, Settings links the privacy policy (`Privacy.url`), as on Android.
