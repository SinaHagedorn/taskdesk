---
paths:
  - "server/computerimport.ts"
  - "server/routes/computerimport.ts"
  - "kit/lib/export.mjs"
  - "web/ImportComputer.tsx"
---

Import from your computer (server mode): `server/computerimport.ts` (the design and the pure part: the scan scripts, the list, the results; tested) + `routes/computerimport.ts` (`GET /api/import-computer`, `POST …/scan`, `POST …/run`; the person's own click only, 403 for agents) read the paired computer over the computer channel and import the ticked parts: connectors and their keys and memory through the kit (`taskdesk _export-bundle` there, `_import-from-computer` here, `kit/lib/export.mjs`: keys only into the key store, the server's own keys and connectors kept), `~/.claude/CLAUDE.md` merged (`mergeClaudeMd`: new paragraphs under a heading, a backup, nothing replaced), git name and email only where unset, a password export file into a vault the person picks. Logins (Claude, GitHub, connector OAuth) are never copied: the list points to the sign-in here. UI `web/ImportComputer.tsx`: a screen of the first-start tour on a server, Settings › Your computer › Import (⇧D, I), ⌘K, setup item `import`.
