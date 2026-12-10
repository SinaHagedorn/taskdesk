---
paths:
  - "web/when.ts"
  - "server/remind.test.ts"
  - "server/asking.test.ts"
---

Reminders from cards: the cards have no reminder row of their own (removed; H or the menu sets a reminder). The agent can add its own reminder: a `kind: "remind"` next step (report_done) or option (ask_user) with `at` (`remindAtOf` in `web/when.ts`, shared with the server) and an optional `reply`. `POST /api/tasks/:id/remind` takes `until`, or `step` / `askId`+`option` (`resolveRemind` in `routes/tasks.ts`); the reply waits in `task.remindThen` and `fireReminders` (runner.ts) sends it to the agent when it is due, else the task only comes back. A card that opens, a result or an error that comes while a task waits in Later ends the reminder and brings it back to Needs you (`syncAsking` and `updateTask` in `store.ts`; one already there when it was put away keeps it in Later). Tests `server/remind.test.ts`, `server/asking.test.ts`.
