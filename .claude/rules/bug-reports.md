---
paths:
  - "server/bugreport.ts"
  - "server/routes/reports.ts"
  - "web/BugReport.tsx"
---

Bug reports (docs/bug-reports.md): `server/bugreport.ts` (the report, its masking and sending; `TASKDESK_REPORT_URL`, `off` keeps reports local), `server/routes/reports.ts` (the calls every client uses), `web/BugReport.tsx` (the dialog: ⇧Q, ⌘K "Report a bug", Help menu, the offer card's "See it first", the error screen). Taskdesk offers a report by itself after an error (`offerReport`); nothing leaves without the person's own click, never an agent's.

See also (notes that name the same files; read them before you change shared rules): `http-server-routes`, `care`.
