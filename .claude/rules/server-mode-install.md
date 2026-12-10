---
paths:
  - "server/mode.ts"
  - "scripts/install-server.sh"
  - "deploy/taskdesk.service"
  - "scripts/bootstrap.sh"
  - "kit/install.sh"
  - "scripts/install.sh"
  - "scripts/server/mesh-first.sh"
  - "scripts/server/mesh.sh"
  - "scripts/server/tailnet.sh"
  - "deploy/cloud-init.yaml"
  - "deploy/marketplace/digitalocean/**"
---

`server/mode.ts`: `TASKDESK_MODE` (`mac` default, `server` on Linux) with the capability flags (Keychain, Electron, keep awake, dictation, local Chrome) and `hubName()`. Server mode is set up by `scripts/install-server.sh` with `deploy/taskdesk.service` (SETUP.md, "Server"); `scripts/bootstrap.sh` (the website, repository taskdeskdev/website, serves it as `install.sh`, docs/deploy.md) is the one-step path: clone to `/opt/taskdesk-deploy`, install with several-people mode and hardening, then by default the Taskdesk network, no Tailscale account (`scripts/server/mesh-first.sh`: `mesh.sh`, the first person `admin` with the login `admin@taskdesk.invalid`, a join code + QR code at the end and in the SSH login message until the first device joined, `scripts/server/taskdesk-join` installed as `sudo taskdesk-join`; harden.sh reads `/etc/taskdesk/network`: ufw 22, 443/tcp, 3478/udp, 41642/udp, root keeps its key login, no key = SSH untouched), or with `TS_AUTHKEY`/`TASKDESK_NETWORK=tailscale` the tailnet (`scripts/server/tailnet.sh`: `TASKDESK_PUBLIC_HOSTS`, `tailscale serve`, the node's Tailscale owner as the first person); `deploy/cloud-init.yaml` and `deploy/marketplace/digitalocean` (Packer, first-login wizard) wrap it. Mac-only code checks these flags; the Mac must behave exactly as before.

See also (notes that name the same files; read them before you change shared rules): `browser-host`, `computer-channel`, `taskdesk-network-mesh`, `setup-without-ssh`, `setup-checklist`, `web-misc`.
