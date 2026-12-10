---
paths:
  - "server/people.ts"
  - "server/identity.ts"
  - "server/authz.ts"
  - "server/runas.ts"
  - "server/kit.ts"
  - "server/tokenstore.ts"
  - "server/migrate.ts"
---

Multiplayer (a shared server with `people.json`): `server/people.ts` (the people, their Tailscale logins and `td-*` Linux users), `identity.ts` (who sent a request), `authz.ts` (who may do what to a task), `runas.ts` (runs a person's agents as their Linux user through the root wrapper `taskdesk-as`), `kit.ts` (a person's own taskdesk, run as them), `tokenstore.ts` (account tokens and provider keys as service-only files), `migrate.ts` (single-user data to multiplayer at startup).

See also (notes that name the same files; read them before you change shared rules): `incognito`, `taskdesk-network-mesh`, `bots`.
