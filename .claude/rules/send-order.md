---
paths:
  - "web/sendorder.ts"
  - "server/strays.ts"
  - "server/strays.test.ts"
---

`web/sendorder.ts`: one task's sends go out one after the other, like WhatsApp (a text typed while a voice message or files still upload reaches the service after them; a send waits at most 2 min for the one before it); the phone apps do the same (iPhone `SendOrder`, Android `Store.inOrder`). `server/strays.ts` (Linux): processes a command leaves behind in a session of their own (`op daemon`, a `dbus-daemon`) are found by a unique entry in their environment (a run's temp folder) and ended with the command; without `/proc` (macOS) it reads `ps -E`. Tests `server/strays.test.ts`.
