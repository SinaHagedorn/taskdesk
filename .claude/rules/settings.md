---
paths:
  - "server/settings.ts"
  - "server/setaside.ts"
---

`server/settings.ts`: the person's name, whether they saw the tour, keep awake (`~/.taskdesk/settings.json`).

A `settings.json`, `providers.json` or `vault.json` that does not read (cut off, a hand edit, a disk error) is never saved over: `setAside` in `server/setaside.ts` moves it to `<file>.broken-<time>` and logs it, and the module starts empty. Only a missing file is a first start. Tests `server/setaside.test.ts`.
