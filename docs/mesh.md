# The Taskdesk network

Taskdesk's own replacement for a Tailscale account. A Taskdesk server can run its own private network for its people's computers and phones: nobody needs a Tailscale account, the Tailscale app or a VPN profile. The desktop app and the phone apps carry the network inside them, and a device joins with a one-time code from Settings › Places › Taskdesk network.

It is an option next to Tailscale, not instead of it. A server can run both; a person's devices can be on either.

## How it works

```
 desktop app / phone app                         Taskdesk server
 ┌──────────────────────────┐                    ┌─────────────────────────────────────────────────────┐
 │ page / native calls      │                    │ taskdesk-headscale  (public 443/tcp, 3478/udp)      │
 │   → http://127.0.0.1:N   │   WireGuard        │   coordination + relay (DERP), Let's Encrypt cert   │
 │ taskdesk-net (mesh/, Go) │ ═════════════════► │ taskdesk-mesh  (tailscaled, userspace, tag:taskdesk)│
 │   userspace node + proxy │   direct or relay  │   serve :80   → /run/taskdesk/http.sock (web + API) │
 └──────────────────────────┘                    │   serve :5272 → 127.0.0.1:5272 (phone listener)     │
                                                 └─────────────────────────────────────────────────────┘
```

- **Coordination server:** [Headscale](https://github.com/juanfont/headscale) (BSD-3), one pinned version (`scripts/install-headscale.sh`, SHA-256 checked), run as `taskdesk-headscale.service`. Its own relay (DERP) and STUN; no outside relay map, so no traffic or metadata goes to Tailscale's servers. Public on 443/tcp of the public address (control and relay over HTTPS, the certificate from Let's Encrypt by TLS-ALPN-01; a `tailscale serve` on 443 of the tailnet address keeps working) and 3478/udp; the server's node takes direct connections on 41642/udp. The name is `TASKDESK_MESH_HOST`, by default `<public IPv4 with dashes>.sslip.io` (no domain needed).
- **The server's node:** a second `tailscaled` in userspace (`taskdesk-mesh.service`, socket `/run/taskdesk-mesh/tailscaled.sock`). It has no network interface, so the system's own Tailscale (if any) is untouched. `tailscale serve` there forwards port 80 to Taskdesk's unix socket and names the caller's person in `Tailscale-User-Login`, exactly as `tailscale serve` on a tailnet does: `identity.ts` needs no change.
- **People:** each person is one Headscale user `<person id>@taskdesk.invalid`. Only Taskdesk makes these users (through Headscale's CLI socket, root and group `headscale` only), so the name is the person: `personByLogin` (`people.ts`) maps it while `TASKDESK_MESH_CONTROL` is set. `.invalid` can never be a real email domain, so no Tailscale login can look like one.
- **Access rule:** every person's devices may reach only the server (`tag:taskdesk`), never each other's devices (`/etc/headscale/policy.hujson`).
- **Devices:** `mesh/` (Go module, `tailscale.com/tsnet`): a userspace node and a local proxy on `127.0.0.1`. No system VPN, no VPN entitlement on iOS, no root: it carries only the app's own traffic.

## Joining

Settings › Places › Taskdesk network (server only, `caps.mesh`) lists the person's devices and makes join codes: **C** a computer, **P** a phone (`POST /api/mesh/join`, the person's own click only, never an agent). The phone apps have the same on Settings › Places, with the places themselves (list, Add a computer as text to copy or send, Add a phone as a QR code, Remove; the phone listener allows `GET /api/mesh`, `POST /api/mesh/join` and `DELETE /api/mesh/devices/:id`, the phone being the person's own; for places also adding an SSH place, removing one and the default, which `routes/places.ts` lets only an admin do). A code is good for one device for 30 minutes:

```
taskdesk://join?control=https%3A%2F%2Fmesh.example.com&target=taskdesk.mesh.internal%3A80&key=hskey-auth-…
```

The phone's code also carries the person's phone-listener token (`&token=…`), so one scan does both. The very first device of a server without any other way in: `sudo scripts/server/mesh.sh --join <person id>` prints a code (and a QR code with `qrencode`).

A device leaves with Remove on that page (`DELETE /api/mesh/devices/:id`, own devices only).

**A computer that joins is paired at once.** The channel to the person's computer (`server/macchannel.ts`, "Run on my computer") asks for the person's OK the first time a device connects. A computer that joined with a desktop code the person made needs no second OK: the code was it. `joinCode` keeps the id of each key it made (`<data>/mesh-keys.json`: key id, user, kind, time; never the key), and `joinedWithOwnCode` checks that the node's Headscale user is the person's and that it registered with one of their desktop keys; then the channel pairs it without a question. The codes root makes for a person (`scripts/server/mesh.sh --join`: the first code on a new server's setup page, taskdesk-claim's fresh ones, `sudo taskdesk-join`) count the same: mesh.sh notes each key id in `<data>/mesh-join-keys.json` (`note_join_key`, same format, never the key), so the first computer of a new server is paired by its join too. A phone code, another person's key or a key made outside Taskdesk never counts. When the computer was paired before on Tailscale under its host name, the two are linked (`sameAs`): the old pairing stays, so going back to Tailscale works without a new OK, and whichever of the two is online is the default computer. Any other computer still asks: the request shows in the sidebar, ⇧D and the phone apps' Your computer page (with a push), and a refused computer is listed there with Allow and Forget.

## The client contract (desktop and phone apps)

All apps use the same Go code (`mesh/meshclient`):

1. Keep one state folder per server (the node's keys; the join key is needed only the first time).
2. Start the node: the desktop app runs `taskdesk-net --control <control> --state <dir> --target <target> --hostname <device> --authkey-stdin` and writes the key as the first line of its stdin; the phone apps call `mobile.Start(control, key, stateDir, hostname, target)` (gomobile). Both answer `{"listen":"127.0.0.1:<port>","secret":"<hex>","ip":"100.x.y.z"}`.
3. Talk to `http://127.0.0.1:<port>`. Every request carries the secret: the header `X-Taskdesk-Net`, or for the desktop app's page a cookie the proxy sets once the app opens `/?taskdesk-net=<secret>`. Without it the proxy answers 403, with another `Host` 421: another program on the device or a web page in the browser cannot use the person's identity. `http://127.0.0.1` is a secure context, so passkeys, the microphone and notifications work in the desktop app without a certificate.
4. The proxy rewrites `Host`, an `Origin`/`Referer` of its own address and `Location` headers to the server's name, drops any `Tailscale-*` header and the secret, and streams (server-sent events, WebSockets).

What each app still needs (separate pieces of work):

- **Desktop app (done, `electron/mesh.cjs`):** the helper is built into the app on every platform (`scripts/build-desktop.mjs --require-net` for Windows and Linux, `install.sh` on a Mac with Go; signed with the app). A join code goes in on the start page (paste; File › Change Server… on every computer, also the Mac's welcome tour, "Join your server", J), as a `taskdesk://join` link (asks once before it switches the server; on a Mac `TASKDESK_JOIN='taskdesk://join?…' ./scripts/install.sh` opens it after the install), or as `TASKDESK_JOIN` in the app's environment (scripted installs, the CI check). It is the link the server's setup ends with (docs/deploy.md), so no device asks for an SSH login, host name or Tailscale address. The app joins once with the key (never saved), keeps the node's state in `<user data>/mesh/<control host>/` and saves `{url, mesh: {control, target, port}}` in `server.json`: the proxy's port stays the same per server, so the page's own storage (drafts, this device's settings) survives a restart. On every start it runs the helper, loads `/?taskdesk-net=<secret>` and adds `X-Taskdesk-Net` to its own requests to the proxy (window, dictation, the computer channel of Windows and Linux, `computeragent.cjs`); the helper ends with the app. On a Mac the local service's computer channel (`server/macagent.ts`) goes through the app's proxy too: the app writes `mesh-live.json` (address and secret, 0600) next to `server.json` while it runs (`meshHeaders` in `server/private.ts`). The check: `scripts/mesh-desktop-check.sh` (CI "Desktop app (Linux)": a whole network on the runner, `mesh/internal/desktopcheck`, the packaged app joins, opens the server as the person who joined, and refuses a used code).
- **iPhone app (done):** `scripts/mesh-ios.sh` builds `mesh/mobile` with gomobile into `ios/TaskdeskNet.xcframework` (Go of `mesh/go.mod`, downloaded and checked by SHA-256; gomobile and gobind are tool dependencies of `mesh/go.mod`; run before xcodegen in CI, Xcode Cloud and `mobile-install.sh`). The pairing screen and the `taskdesk://` handler take `taskdesk://join?control&target&key&token` (Settings › Places › Taskdesk network › Add a phone); the key stays in the Keychain only until the first start. `ios/Taskdesk/MeshNet.swift` runs the node (state in Application Support, not backed up): every API call, picture and the live view's WebSocket go to `http://127.0.0.1:<port>` with `X-Taskdesk-Net` (ATS exception for 127.0.0.1); it stops in the background and the next request starts it again (also a notification button's). Push goes through the relay as before. A change of the phone's network (`NWPathMonitor`: Wi-Fi to mobile data, another Wi-Fi, lost and back) is told to the running node (`mobile.NetworkChanged` with the interface that now carries the traffic, as the Tailscale app tells its own): it binds anew and finds its paths again while it keeps its proxy, port and secret, and the list and the open chat load at once (`MeshNet.changed`). A request that got no answer through it (no answer or 502) starts it again, at most every 15 s and not within 10 s of a network change (a read then waits a moment and goes out once more over the same node); a change never goes out twice (`MeshNet.restart`). `scripts/mesh-netswitch.sh` measures it in network namespaces (CI "Taskdesk network (Go)"): back about 2 s after a 2 s gap when told, 4 to 6 s untold, 5 s plus the gap for a stop and start.
- **Android app (done):** the `.aar` (`scripts/mesh-android.sh`), the pairing screen takes the join code, `Api` goes to the proxy with the header, the node runs while the app is in front (docs/android.md, "The Taskdesk network"). A change of the default network (`registerDefaultNetworkCallback`) is told to the running node with its interface and gateway (the Go node sees nothing of Android's network by itself and would look again only after 10 minutes); a request without an answer starts it again; the same rules as the iPhone (`MeshNode.networkChanged`, `MeshNode.restart`).

## Server setup

```bash
sudo ./scripts/server/mesh.sh                       # public name <ip>.sslip.io
sudo TASKDESK_MESH_HOST=mesh.example.com ./scripts/server/mesh.sh
sudo ./scripts/server/mesh.sh --join alice          # first device of a person
```

It also writes `TASKDESK_MESH_CONTROL`, `TASKDESK_MESH_NAME`, the mesh name in `TASKDESK_PUBLIC_HOSTS`, and `TASKDESK_TAILSCALE_BIN=/usr/local/bin/taskdesk-tailscale` (a shim: `whois` asks both networks and refuses an address both know, since both pick from 100.64.0.0/10; `ip`/`status` prefer the system Tailscale) into `/etc/taskdesk/env`, adds the service to group `headscale` (a drop-in) and opens the ports in ufw.

## Security

- The server is no longer tailnet-only: Headscale listens publicly. It serves only the control protocol (Noise, inside TLS), the relay (WireGuard packets it cannot read) and STUN; its admin API is only on its unix socket. The web UI and the API stay behind the mesh node (`serve`), never public.
- A join key is one device, 30 minutes, made only by the person's own click or by root. The key is never logged or put into a task event.
- Devices see only the server. Another person's device cannot reach yours.
- On the device, the proxy listens on loopback only and requires the per-start secret on every request.
- What changes against Tailscale: you trust this server's Headscale instead of Tailscale's coordination server. Whoever is root on the server can add nodes; they can already read everything Taskdesk has.

Tests: `server/mesh.test.ts` (join codes, devices, logins), `mesh/meshclient/e2e_test.go` (a real Headscale, a server node, a client: identity, the secret, Host, forged headers, the access rule; CI job "Taskdesk network (Go)").
