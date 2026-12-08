# Set up Taskdesk with your coding agent

This page is written for a coding agent (Claude Code, Codex, or any agent with a shell) on the person's Mac. The
person pastes one prompt; the agent follows this page from top to bottom and sets up the whole of Taskdesk: the
service, the desktop app, a model account, and everything Taskdesk's own setup uses (passwords and payments with Face ID
or Touch ID approvals, mail and calendar, the phone app, computer use, WhatsApp, notifications).

**Use a server.** We strongly advise against running Taskdesk on the Mac itself: on your own computer there are far
more knobs to turn than you will want, agents stop when it sleeps, and passwords, payments, protected mail and SMS codes
need a server anyway. On a server the setup runs through in one go. For the full experience, pick "A server + this
Mac" in section 1.

## The prompt (paste this into Claude Code or Codex on your Mac)

```text
Set up Taskdesk for me: follow https://github.com/taskdeskdev/taskdesk/blob/master/docs/AGENTS-SETUP.md step by step.
Recommend a server over this Mac. Do every step yourself; stop only for my sign-ins, my keys (I type them into
hidden prompts, never into this chat) and taps on my devices.
```

You need: an account with any cloud provider for a fresh Ubuntu 24.04 machine (4 vCPU, 8 GB RAM, 80 GB disk is a good
start; 2 vCPU and 4 GB work; no SSH needed), a Mac (Apple silicon or Intel) for the desktop app, an account with one
model provider (Claude recommended), and about 30 minutes.

## Rules for the agent

- **Do it yourself.** Run every command yourself. Hand the person only what only they can do: a sign-in in a browser,
  a key typed into a hidden prompt, a QR scan, Face ID / Touch ID, a click in System Settings, plugging in the iPhone.
  Ask for one step at a time, with the exact command or click, and wait until it is done.
- **No secrets in the chat.** Never ask for a token, key or password, never print, echo or log one, never put one on a
  command line. Keys go into the key store with `taskdesk secret set <NAME>` (hidden input; on a Mac the Keychain, on a
  server the kit's file store), typed by the person only when no saved login lets the agent make the key itself; only Taskdesk's own settings on a server (account tokens, push
  keys) go into `/etc/taskdesk/env` with `sudoedit`. Check a key only by whether it works.
- **Recommend a server.** Advise strongly against running the agents on the Mac itself (more knobs than the person
  wants, agents stop when it sleeps, passwords, payments, protected mail and SMS codes need a server) and recommend
  "A server + this Mac". Do "This Mac" only when the person insists after hearing why.
- **Recommend the full setup.** At the start, show the person the list in "The full setup" with one line each on what
  it gives, recommend all of it, and let them leave out what they do not want. Optional parts stay optional.
- **Idempotent.** Every script here is safe to run again. When a step fails, read the output, fix the cause, run it
  again. A step that is already done (its check passes) needs no work.
- **Nothing public.** The web UI is reached only over the server's private network (the Taskdesk network or the
  person's tailnet): never `tailscale funnel`, never a public port for the app.
- **Check each step** before the next one. At the end, give a short list: what works, what was left out, what is still
  open for the person.

## 1. Where should the agents run? (ask once)

- **A server + this Mac** (recommended, the full experience): agents run on a Linux server around the clock; the Mac
  app, the web UI and the phone app connect to it over the Taskdesk network (a join code per device, no Tailscale account); server agents can still run things on the person's computer after
  the person's OK. The setup runs through in one go, and passwords and payments from 1Password, protected mail and SMS
  codes need the server.
- **This Mac** (not recommended): agents run on the Mac and stop when it sleeps (Taskdesk keeps it awake while they
  work). On the person's own computer there are far more knobs to turn (permissions, sleep, Keychain, Chrome
  profiles), and the parts above that need a server are missing. Say so plainly and recommend the server.

Do section 2 for "This Mac", section 3 for "A server". Then section 4 for both.

## 2. This Mac

Follow [SETUP.md](../SETUP.md) sections 1 and 2 (tools, then the install). In short:

```bash
xcode-select -p >/dev/null 2>&1 || xcode-select --install          # Person: confirm the dialog
command -v brew || echo "Homebrew missing: ask the person before installing it (https://brew.sh)"
brew install node pnpm ffmpeg gh                                     # Node 22.18 or newer
command -v claude || curl -fsSL https://claude.ai/install.sh | bash  # Claude Code runs the agents
git clone https://github.com/taskdeskdev/taskdesk.git ~/Source/taskdesk
cd ~/Source/taskdesk && ./scripts/install.sh
```

`install.sh` builds the UI, starts the service (http://127.0.0.1:5270), installs `~/Applications/Taskdesk.app`, links
the kit (command `taskdesk`) and opens the app. Read its output: every `!` or `✗` line is a step. Google Chrome:
**Person** installs it from google.com/chrome if it is missing.

Check: `curl -s -H 'x-taskdesk: 1' http://127.0.0.1:5270/api/setup` returns JSON.

## 3. A server + this Mac

### 3a. The desktop app first (agent, on the Mac)

Tools as in section 2 (Node, pnpm, git), then:

```bash
git clone https://github.com/taskdeskdev/taskdesk.git ~/Source/taskdesk
cd ~/Source/taskdesk && ./scripts/install.sh
```

### 3b. The server, without SSH (person, with the agent's help)

The desktop app sets the server up and joins it by itself ([deploy.md](deploy.md), "Without SSH"):

1. **Person:** in the app, File › Set Up a New Server… › Make a setup token. The page shows the user data with the token
   inside (`#cloud-config`, or a one-line bash variant).
2. **Person:** create an Ubuntu 24.04 machine with any cloud provider (the table in [deploy.md](deploy.md) says where the
   user data field is) and paste that user data. Without such a field: paste the one line into the provider's browser
   terminal.
3. The page shows each step of the install (10 to 15 minutes) and checks the firewall from the Mac. At the end the join
   link (`taskdesk://join?…`) appears; the app asks once, naming the server, and joins. From now on the app opens the
   server; the Mac's own service stays for private sessions.

Never ask the person for `root@<host>`, an SSH login, a host name or a Tailscale address for this: the join link is all
a computer or a phone needs. A server the person already has: they make a join link there (Settings › Taskdesk network
on a device that is in, or `sudo taskdesk-join` on the server) and paste it with File › Change Server….

What the install does: [scripts/bootstrap.sh](../scripts/bootstrap.sh) clones Taskdesk to `/opt/taskdesk-deploy`, runs
`install-server.sh` with the hardening and several-people mode, sets up the Taskdesk network ([mesh.md](mesh.md):
Headscale on 443/tcp and 3478/udp of `<ip>.sslip.io`, no Tailscale account), makes the first person (admin, id `admin`)
and ends with the join link and a QR code for the phone app (one device, 30 minutes; the setup page keeps a fresh one
until the first device joined).

Only when you were given root SSH to the machine (an agent with shell access to the server, no cloud console): the same
install in one line, `ssh -t root@<server> 'curl -fsSL https://taskdesk.dev/install.sh | bash'` (want: `ubuntu`
`24.04`, `x86_64` or `aarch64`, 2+ CPU, 4+ GB RAM, 20+ GB free); its end prints the join link, which the person pastes
with File › Change Server…. A person who wants their tailnet instead: run it with `TASKDESK_NETWORK=tailscale` (`-t`
gives Tailscale's sign-in link the terminal); then the web UI is on `https://<machine>.<tailnet>.ts.net/` and the
signed-in Tailscale user is the first person. Optional afterwards: `WITH_BACKUP=1`, `WITH_LIMITS=1`,
`WITH_DICTATION=1` with `install-server.sh` (every piece in `scripts/server/` also runs alone, with `--dry-run` first).

### 3c. Person only, one at a time

1. The phone app joined: scan the QR code of Settings › Places › Taskdesk network › P (a phone join link); with
   Tailscale instead: Tailscale on the Mac and the phone, the same account as the sign-in.
2. The model account: in the welcome tour the app shows once it joined, or by hand on the server: Claude:
   `sudo -u taskdesk -H /home/taskdesk/.local/bin/claude setup-token`, then `sudoedit /etc/taskdesk/env` and add
   `TASKDESK_ACCOUNT_MAIN_TOKEN=<the token>` (optional `_EMAIL=`, `_PLAN=`). Other providers in the app (⇧A).
3. GitHub for the agents: in the person's Taskdesk terminal, `gh auth login` (a fine-grained token for the repos they
   may change).

### 3d. Again, by hand (only when the install stopped half way, root shell on the server)

`sudo /opt/taskdesk-deploy/scripts/server/mesh-first.sh` repeats the network part alone (Headscale, the server's node,
the first person, the join code); with Tailscale `sudo /opt/taskdesk-deploy/scripts/server/tailnet.sh` (join,
`TASKDESK_PUBLIC_HOSTS`, `tailscale serve` to `unix:/run/taskdesk/http.sock`, the first person). Every step is skipped
when done. Running the one-liner again is safe too.

### 3e. Check until green (agent, with a shell on the server)

```bash
sudo /srv/taskdesk/app/scripts/doctor-server.sh   # ✓ / ! / ✗ per check; tries each Claude token once
```

Fix every `✗` and run it again; list the `!` lines for the person. Logs: `journalctl -u taskdesk -n 100`. The web UI
opens only from a device on the server's network: the desktop or phone app joined with a code, or a device in the
tailnet at `https://<machine>.<tailnet>.ts.net/` (on the server itself it answers 403).

### 3f. Pair the Mac (person)

In the app: ⇧D › Pair this Mac, and **Person** trusts it (one click, the same code on both sides). From then on, server
agents run Mac steps (Xcode builds, the 1Password CLI, Cua Driver) through `run_on_mac`, after the person's OK. With
Tailscale instead of the Taskdesk network: `TASKDESK_URL=https://<machine>.<tailnet>.ts.net ./scripts/install.sh` makes
the app open the server.

## 4. The full setup

Open the app. The first start asks the person's name and how they use Taskdesk (everyday work or software
development: the Developer switch), connects the model account and teaches the main keys. Then the
**setup checklist** (⇧S) shows every item below with its live state, and "Set up the rest with the agent" starts
Taskdesk's own setup agent, which does the open items and ticks them. You can hand over to it now (recommended: it
runs inside Taskdesk with its tools and ticks the checklist), or do the items yourself from here; on this Mac the
checklist API is `curl -s -H 'x-taskdesk: 1' http://127.0.0.1:5270/api/setup-items`, and
`POST /api/setup-items/agent` starts that agent.

Recommend all of these. Each line: what it gives, then what to do.

| Item | What it gives | How |
| --- | --- | --- |
| **Model account** | The account the agents think with. | ⇧A: a Claude account (several to switch at a usage limit), or OpenRouter, Codex, Google Antigravity, Ollama, LM Studio. Keys: `taskdesk secret set <NAME>` (person types). |
| **Desktop app** | The desktop app (Mac, Windows, Linux): its own window, keys, dictation, Chrome next to it. Recommended over the browser tab. | Done in section 2 or 3a. Ticks itself the first time the app talks to Taskdesk. |
| **Folders and repos** | Where tasks start. | Ask which repos; `gh auth login` (person, once), then `gh repo clone <owner>/<repo> ~/Source/<repo>`. |
| **Connectors** | GitHub, Linear, Slack, Notion, … for every agent. | `taskdesk search <service>`, `taskdesk add <name>`; keys with `taskdesk secret set`; browser sign-ins in ⇧M. Never `claude mcp add`, never claude.ai account connectors. |
| **GitHub** | Agents clone, push and open pull requests as the person. | Checklist › GitHub › Sign in to GitHub: a terminal in the app runs `gh auth login --web` (the person types a one-time code at github.com/login/device), then `gh auth setup-git`. |
| **Passwords** (server) | One password manager holds every login and payment card agents may use. Agents sign in (`login_fill`, `login_otp`) and pay (`card_fill`) without seeing a password or card number. Free vaults fill at once; on-request vaults ask the person each time, and **every payment** needs Face ID (iPhone) or Touch ID (Mac). Sites with "Sign in with Google / Microsoft / Apple" use that provider's login. | Default: Taskdesk's own vaults ([passwords.md](passwords.md)): Settings › Passwords, make a vault with a level (free, approval or never) and import the export file of the person's old manager. 1Password, Bitwarden (or Vaultwarden) or KeePassXC are the other way. Quickest 1Password start, in the browser: the person makes a read-only service account for one vault in 1Password and pastes its token in Settings › Passwords (hidden field; never in the chat). On-request vaults and cards ([logins.md](logins.md) "Setup"): Website logins on the iPhone (Settings › Protected), and `node ~/.taskdesk/app/scripts/logins-setup.ts --item "<account>:<vault>"` in the person's own Mac Terminal (you prepare the Mac: 1Password app with Settings › Developer › "Integrate with 1Password CLI", `brew install 1password-cli`). For "Sign in with Google" sites: the provider's login in a vault, or the person signs in to it once in the server browser (⇧B). |
| **Mail and calendar** (optional) | Gmail and Google Calendar or Microsoft 365 for the agents. | Server: **protected** connectors (recommended): the person adds the account on the iPhone (Settings › Protected › Add); the sign-in lives only in the iPhone Keychain and each task asks once with Face ID, read only or with writing. On a Mac only: `taskdesk add google` / `taskdesk add ms365` (`--account <a>` for a second one). |
| **Chrome for agents** (Mac) | Agents check their work in the person's real Chrome, with their tabs and sign-ins. | Chrome installed; `taskdesk add chrome-devtools`. **Person:** switch on `chrome://inspect/#remote-debugging` once, click Allow when Chrome asks (SETUP.md section 4). |
| **Computer use** (Mac) | Agents use Mac apps in the background, without taking the mouse. | `install.sh` installs Cua Driver (official installer, stable channel, no extension) and adds its connector (`taskdesk add cua-driver`); `TASKDESK_CUA=0` skips it. Person: switch on Accessibility and Screen Recording for Cua Driver. Read them with `cua-driver permissions status --json`; `cua-driver permissions grant` opens a guide. The welcome tour ("Allow Taskdesk on this Mac") asks for these and Taskdesk's own: Accessibility, Input Monitoring, Microphone, Notifications. |
| **Dictation** (Mac, optional) | Hold fn and speak; the text is typed where the cursor is. Runs on the Mac. | `install.sh` sets it up (whisper.cpp, clean-up model); check `GET /api/dictate`. **Person:** 🌐 key → Do Nothing in System Settings › Keyboard (SETUP.md section 5). |
| **Connect your computer** (server) | Server agents run things on your computer after an OK. | Section 3f. |
| **Phone app** | Answer cards, approve sign-ins, payments and computer jobs with the phone's face or fingerprint unlock, push when a task needs you. | Android: the APK ([android.md](android.md); Google Play coming soon); join with the phone code (Settings › Places › Taskdesk network › P) or pair with `⇧I`, scanned on the app's pairing screen. iPhone: TestFlight first (public beta, the link is at the top of [iphone.md](iphone.md); push works through the relay). Only to use the person's own Apple team and push key, build it on the Mac with their Apple ID, step by step in [iphone.md](iphone.md). Xcode with the iOS platform (`xcodebuild -downloadPlatform iOS`), `brew install xcodegen`; person: Apple ID in Xcode › Settings › Accounts, iPhone on the cable, Developer Mode on. Then `pnpm mobile:install` in `~/Source/taskdesk` (`TASKDESK_TEAM=<team id>`, `TASKDESK_BUNDLE_ID=<your bundle id>` if the default is taken; for a server add `TASKDESK_PAIR=skip` and pair with the QR code of ⇧I). A free Apple ID works for 7 days at a time; push needs a paid team and an APNs key (`scripts/push-key.sh`, person types it). |
| **WhatsApp** (optional) | Talk to an agent on WhatsApp, on a number of the person's own. | Settings › Personal assistant › WhatsApp (⇧H): link the number with its QR code. The allowlist (`POST /api/whatsapp/allow`) is the person's choice: ask which numbers, then set it. See [whatsapp.md](whatsapp.md). |
| **Keep awake** (Mac, optional) | The Mac does not sleep while a task works. | ⇧W; the person allows the one `pmset` sudo rule (`taskdesk setup --awake` prints it). |
| **Notifications** | A notification when a task needs you. | Person: Settings › General › Notifications › Allow (browser); on the iPhone, allow when the app asks. |


## 5. Hand over

1. `taskdesk doctor` (Mac) or `doctor-server.sh` (server): all green, or each `!` explained.
2. One small task in the app, for example "Tell me which git repos are in ~/Source": it ends with a done card.
3. Tell the person, short: what works, what was left out (they can do it later from ⇧S), and where the log is
   (`~/.taskdesk/service.log`, or `journalctl -u taskdesk` on a server).
