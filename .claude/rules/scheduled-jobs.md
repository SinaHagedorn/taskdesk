---
paths:
  - "server/addjob.ts"
  - "web/repeat.ts"
  - "web/Repeat.tsx"
---

Scheduled jobs without an agent (`server/addjob.ts`, tested): `addJob`/`checkCron` add a job for the agent's `schedule` tool and for New task's Repeat chip alike (`POST /api/tasks` with `repeat: {cron, about?}`: the task starts now as usual and gets a fresh job with the person's prompt and every connector; no gate, so at most once an hour, never one date only; a note tells the first turn not to schedule it again). The pure parts (a choice → cron, cron → "Every weekday 9:00", the custom-cron check) are `web/repeat.ts` (tested); the picker is `web/Repeat.tsx` (⇧⌘E on New task, also from anywhere: New scheduled task). The page people see as Scheduled (`#/scheduled`; the old `#/workflows` still opens it; the view id stays `workflows`) is `ScheduledPage` in `web/TaskPages.tsx`: one row per job with its schedule in words, next and last run and how it ended, and Run now (R), Pause/Resume (P), Edit schedule (S, `cronJob` → `name-job` with `cron`) and Delete (⌫ twice); J/K pick a row, ↵ opens its task, ⌘K has the same actions for the picked row (`SCHEDULED_ACT`). Resume puts a next run that passed while paused on the cron's next time.
