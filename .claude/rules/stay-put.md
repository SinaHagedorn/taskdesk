---
paths:
  - "web/stayput.ts"
---

`web/stayput.ts`: the open task stays open. Only the person moves to another task: an agent's `ui` action for another task (select_task, open_artifact, open_browser) only leaves a note with Open it, commands that leave the task (next, prev, new, side chats, back/forward) are refused, and the window coming to the front for a task that needs the person opens it only when no other task is open (tested).
