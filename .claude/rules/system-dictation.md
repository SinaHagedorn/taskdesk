---
paths:
  - "server/system.ts"
  - "server/dictate.ts"
---

`server/system.ts`: CPU, memory and free disk of this machine (the sidebar line, "Let an agent free up"). Under it the sidebar lists every other machine, each with a green (online) or grey (offline) dot: the SSH places and, in server mode, every paired Mac from `GET /api/mac` `macs[]` (`sidebarHosts` in `web/App.tsx`). `server/dictate.ts`: dictation with whisper.cpp (and the local clean-up model). Both model servers together hold about 1.3 GB, so they do not load at service start: the first dictation starts them, and they are shut down again after 10 minutes without one (`TASKDESK_DICTATION_IDLE_MIN`, 0 keeps them loaded once up). The clean-up model needs about 15 s, so the first dictation after a break comes back raw while it loads behind.

See also (notes that name the same files; read them before you change shared rules): `http-server-routes`, `load-history`.
