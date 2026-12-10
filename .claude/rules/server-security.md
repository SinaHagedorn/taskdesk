---
paths:
  - "server/serversecurity.ts"
  - "scripts/server/secure.sh"
  - "scripts/server/harden.sh"
  - "scripts/server/secure.mjs"
  - "server/serversecurity.test.ts"
  - "scripts/server-secure.test.mjs"
---

Server security (`server/serversecurity.ts`, `/api/server-security` in `routes/update.ts`, setup item `security`; admins): like the updates, the service leaves one word (`check`, `apply`, `apply-close-ssh`, `undo`) in `<data>/security/request`, `deploy/taskdesk-security.{path,service}` run `scripts/server/secure.sh` as root: `harden.sh` (firewall, automatic security updates, SSH keys only, fail2ban while SSH is public), public SSH closed only on Tailscale after the private way in is checked (a firewall backup and a 10-min timer, `revert`, that restores it and opens public SSH again unless an SSH login from the tailnet shows in sshd's journal or the person confirms, `confirm`; closing SSH, `undo` and `confirm` are the person's click only: an agent asking gets a proposal card, kind `security`; the Taskdesk network has no SSH path, so SSH stays public there), then `scripts/server/secure.mjs` audits every listening port against ufw into `/var/lib/taskdesk-security/status.json`. Tests `server/serversecurity.test.ts`, `scripts/server-secure.test.mjs`.
