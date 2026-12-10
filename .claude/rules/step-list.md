---
paths:
  - "web/plan.ts"
  - "server/now.ts"
  - "web/Steps.tsx"
  - "ios/Taskdesk/Plan.swift"
  - "ios/Taskdesk/Steps.swift"
  - "android/app/src/main/java/dev/taskdesk/mobile/PlanRules.kt"
  - "android/app/src/main/java/dev/taskdesk/mobile/ui/Steps.kt"
  - "web/plan.cases.json"
---

The agent's step list (like Claude Code's): every Claude session gets `CLAUDE_CODE_ENABLE_TODO_TOOLS=1` (`sdkEnv` in `runner.ts`; Claude Code turns TaskCreate/TaskUpdate off in SDK sessions otherwise), and the rule to put each main task of a message on it stands in the prompt (`agentAppend`) and next to every message of the person (`STEP_LIST_NOTE` through a `UserPromptSubmit` hook, `stepListHooks` in `runner.ts`; not in the WhatsApp chat or incognito tasks; with the prompt alone Sonnet made no list; while steps are still open the hook names them, `openStepsNote`, so the agent closes them). `web/plan.ts` (shared with `server/now.ts`, tested) reads the list from the task's events (TaskCreate/TaskUpdate, TodoWrite; a new session's #1 or a finished list starts a new one; a done card closes the list, its open steps count as done; a list with open steps the agent stopped following is not shown: 5 tool calls after the person's next message, or 50 in a row, without an update, `STALE_AFTER*`, until it updates it again; rewound events do not count) and shows it in work order (`workOrder`: steps in the order the agent took them up, then the open ones; the prompt also tells the agent to create and do them in one order); `web/Steps.tsx` shows it from two steps on: one line above the reply box only while the agent works on an open step (a click shows all, kept per device) and the Steps section of the details panel; only a working task spins, a step in progress of an idle task is a still dot. The phone apps show the same line above the reply box (a tap opens every step there; they have no details panel): the phone listener keeps these tools' input as `args` and their `result` (`slimEvents` in `mobile.ts`), and `ios/Taskdesk/Plan.swift` + `Steps.swift` and Android's `PlanRules.kt` + `ui/Steps.kt` port the rules; all three run `web/plan.cases.json` (change them together).

See also (notes that name the same files; read them before you change shared rules): `cards-iphone`.
