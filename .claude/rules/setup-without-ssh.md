---
paths:
  - "scripts/server/setup-report.mjs"
  - "setup-relay/**"
  - "electron/setupclaim.cjs"
  - "electron/setupwatch.cjs"
  - "electron/setuppage.cjs"
  - "electron/setupclaim.cases.json"
  - "scripts/setup-report.test.mjs"
  - "setup-relay/relay.test.mjs"
  - "electron/setupclaim.test.cjs"
  - "electron/setupwatch.test.cjs"
---

Setup without SSH (docs/deploy.md "Without SSH"): a claim token `tdc1_<id>_<key>` made on the person's side (the id is derived from the key, `idOf`, so the relay checks the first write too) goes into the server's user data (`TASKDESK_CLAIM`, kept root-only in `/etc/taskdesk/claim` with its creation time in `claim-created` and a custom relay in `claim.env` by `scripts/bootstrap.sh`, which installs Node early for it and never fails on it; a release without the reporter stays as it is and reports "join via SSH", `noreport`). Only root may reach the cloud metadata service, where the user data is (`deploy/taskdesk-metadata-guard.{nft,service}`, lib.sh `metadata_guard`, from harden.sh and mesh-first.sh). `scripts/server/setup-report.mjs` (node:crypto only; lib.sh `setup_report`/`setup_step`, called by bootstrap.sh, mesh-first.sh and mesh.sh) seals the install's steps, the server's address and provider guess, the log tail of a failed step (scrubbed) and at the end a join code (`mesh.sh --join <person> --raw`), HKDF + AES-256-GCM, and PUTs it to the setup relay `setup-relay/` (a Cloudflare Worker like push-relay, `https://setup-relay.taskdesk.dev/api/taskdesk-setup/v1`, `TASKDESK_SETUP_RELAY`; D1, newest blob per id, 48 h, its README is the spec). `scripts/server/taskdesk-claim` + `deploy/taskdesk-claim.{service,timer}` (every 2 min) keep a fresh code there until the admin's first device joined, then expire that person's open join codes, delete the report (the relay keeps the id as ended for 30 days, 410) and the claim (`/etc/taskdesk/claim-used`: never another code). mesh.sh says when Let's Encrypt has no certificate (443/tcp closed outside). The reader side is `electron/setupclaim.cjs` (pure, UMD: the website's `/setup/` page loads the same file; tokens, open, the view, provider firewall fixes, STUN; `createTracker` is what both believe: seq grows, the server's host and IP pinned from the first report, a join code only for that control host, a 404 after a report or joined/expired ends it), `electron/setupwatch.cjs` (polls every 3 s, 443/tcp via Headscale's `/health`, 3478/udp via STUN, only on the pinned host; `onEnd` forgets the setup) and `electron/setuppage.cjs` (the start page's "Set up a new server", N; File › Set Up a New Server…; `taskdesk://setup?c=…` watches; every join asks once in the dialog that names the control host, `confirmJoin` in main.cjs; `taskdesk-setup://` actions only from the app's own page). Vectors `electron/setupclaim.cases.json` (written by `scripts/setup-report.test.mjs`); tests `setup-relay/relay.test.mjs` (end to end), `electron/setupclaim.test.cjs`, `electron/setupwatch.test.cjs`.

See also (notes that name the same files; read them before you change shared rules): `phone-listener-ios-push`, `first-start-tour`.
