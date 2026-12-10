---
paths:
  - "server/incognito.ts"
  - "server/runas.ts"
  - "server/runas.test.ts"
  - "server/runner.test.ts"
---

`server/incognito.ts` (multiplayer): incognito tasks (`task.incognito`; New task › Incognito, ⇧⌘U; the iPhone's New task has the switch). The agent is plain Claude Code that knows nothing of the person or the server: no `agentAppend`, no name, `settingSources: []` (no CLAUDE.md, settings, memory, skills, hooks), no connectors, no server browser, no `taskdesk` tools (so no cards: a turn ends as a plain reply), no orchestrator, notes, merge checks or retro; what Taskdesk would say by itself becomes `INCOGNITO_CONTINUE`. It runs in a box of its own through the wrapper's `incognito` mode (`runas.ts`: `box`, `purgeBox`; the wrapper itself is the server kit's `taskdesk-as`, which has the box since its `incognito-sandbox` change): an empty home `/home/user`, a uid per box, the system's programs and the internet, but no `/home`, `/opt`, `/var`, `/run`, `/usr/local`, only a list of `/etc` files, no localhost and no tailnet. The boxes are in `/var/lib/tdx`, which `install-server.sh` makes and adds to the service's `ReadWritePaths` (the wrapper runs in the service's mount namespace, where `/var` is read-only). Uploads go in with `incognito-put`; deleting the task deletes the box. No other place or provider, no terminal, command or fork. `/api/setup` and `/api/me` say `incognito` when the server has it. Tests in `server/runas.test.ts` and `server/runner.test.ts`.

See also (notes that name the same files; read them before you change shared rules): `multiplayer`.
