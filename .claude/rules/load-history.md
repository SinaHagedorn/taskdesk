---
paths:
  - "server/loadhistory.ts"
  - "server/routes/system.ts"
  - "web/Load.tsx"
  - "server/loadhistory.test.ts"
---

`server/loadhistory.ts`: is this machine big enough? One sample a minute (CPU busy over the last minute from `system.ts`, load average, memory, disk, Linux PSI for memory and CPU, tasks working) into `<data>/load/YYYY-MM-DD.jsonl`, kept 35 days (`TASKDESK_LOAD_HISTORY=off`). `GET /api/system/history?days=1..30` (`routes/system.ts`) gives chart buckets, stats and a verdict (`advise`: upgrade when the CPU was at its limit (90 % busy or a run queue of twice the cores) a quarter of the minutes, memory tight (90 % used or PSI full ≥ 5) a tenth of them or the disk 90 % full; watch from 10 % / 2 % / 80 %; collecting under 6 h of samples; a suggested next size so the busy hours (95th percentile) use about 70 % of the cores and 75 % of the memory, at most double per step). Web: Settings › Load (`web/Load.tsx`, G L, ⌘K, D steps 1 / 7 / 30 days). Tests `server/loadhistory.test.ts`.

See also (notes that name the same files; read them before you change shared rules): `http-server-routes`, `system-dictation`.
