---
paths:
  - "scripts/server/mesh.sh"
  - "scripts/install-headscale.sh"
  - "deploy/taskdesk-headscale.service"
  - "deploy/taskdesk-mesh.service"
  - "server/identity.ts"
  - "server/mesh.ts"
  - "server/routes/mesh.ts"
  - "web/Network.tsx"
  - "ios/Taskdesk/DevicesView.swift"
  - "server/mobilemesh.test.ts"
  - "mesh/**"
  - "scripts/mesh-ios.sh"
  - "ios/Taskdesk/MeshNet.swift"
  - "ios/Taskdesk/Connection.swift"
  - "web/connection.cases.json"
  - "server/idempotency.ts"
  - "server/mesh.test.ts"
  - "mesh/meshclient/e2e_test.go"
  - ".github/workflows/mesh.yml"
---

The Taskdesk network (docs/mesh.md is the spec): a server's own network instead of a Tailscale account. `scripts/server/mesh.sh` runs Headscale (`scripts/install-headscale.sh`, pinned; `deploy/taskdesk-headscale.service`, public 443/tcp + 3478/udp, its own relay, Let's Encrypt for `TASKDESK_MESH_HOST`, default `<ip>.sslip.io`) and the server's own node (`deploy/taskdesk-mesh.service`: a second tailscaled, userspace, whose `serve` forwards port 80 to the web UI's unix socket and 5272 to the phone listener on 127.0.0.1, with the person in `Tailscale-User-Login`, so `identity.ts` is unchanged); `TASKDESK_TAILSCALE_BIN` points at the shim `scripts/server/taskdesk-tailscale` (whois on both networks, fail closed). `server/mesh.ts` + `routes/mesh.ts`: one Headscale user `<person>@taskdesk.invalid` per person (`personByLogin` maps it), join codes `taskdesk://join?control&target&key` (+`token` for the phone; person only, never an agent), the person's devices; web Settings › Taskdesk network (`web/Network.tsx`, `caps.mesh`, C/P); the phone apps' Settings › Devices and places has the same list, add and remove, plus the places read only (`ios/Taskdesk/DevicesView.swift`, `android/…/ui/DevicesScreen.kt`; the phone listener allows `/api/mesh`, tests `server/mobilemesh.test.ts`). The client is `mesh/` (Go, `tsnet`): a userspace node and a loopback proxy that needs the per-start secret (`X-Taskdesk-Net`), `cmd/taskdesk-net` for the desktop app, `mobile` for gomobile (the iPhone app: `scripts/mesh-ios.sh` builds `ios/TaskdeskNet.xcframework` with the pinned Go, `ios/Taskdesk/MeshNet.swift` runs the node and every request goes to its proxy; tsnet's log upload to Tailscale is off). Tests `server/mesh.test.ts`, `mesh/meshclient/e2e_test.go` (CI "Taskdesk network (Go)", `.github/workflows/mesh.yml`). The phone apps' requests follow one model (docs/mesh.md "Requests and the connection"): one shared node start and readiness state (`MeshNet.ensure`/`state`, Android `MeshNode`), the retry rule of `web/connection.cases.json` (iOS `ios/Taskdesk/Connection.swift`, Android `api/ConnectionRules.kt`: change them together), Idempotency-Keys on every send deduped by the phone listener (`server/idempotency.ts`, tests `server/idempotency.test.ts`), the proxy's `X-Taskdesk-Net-Error` on a 502 and its listener that comes back on the same address (`mesh/meshclient/proxy_test.go`).

See also (notes that name the same files; read them before you change shared rules): `http-server-routes`, `server-mode-install`, `multiplayer`.
