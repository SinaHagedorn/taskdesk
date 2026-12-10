---
paths:
  - "web/errors.ts"
  - "web/main.tsx"
  - "server/routes/errors.ts"
  - "server/clienterrors.ts"
  - "server/clienterrors.test.ts"
---

Errors of the app's window (`web/errors.ts`: `error`, `unhandledrejection` and the render guard in `main.tsx`) go to `POST /api/client-error` (`routes/errors.ts`, not for agents) and `server/clienterrors.ts`: one line each in `<data>/errors/client-YYYY-MM-DD.jsonl` (message, stack, page path, person; the same message once per 10 min, at most 60 an hour per person), next to the task error rows and the service log for whoever watches for bugs. Tests `server/clienterrors.test.ts`.

See also (notes that name the same files; read them before you change shared rules): `http-server-routes`.
