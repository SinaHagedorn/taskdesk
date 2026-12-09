// The setup checklist (docs/onboarding-research.md): a fixed list of setup items, coded here. Each item's state comes
// from a real check where one exists (`detect` in routes/setup.ts), plus a small file per person for what a check
// cannot see: "skipped", and "done" with who did it (the setup agent or the person). The definitions and `resolve`
// are pure (tested in setupitems.test.ts); the web draws them (web/SetupChecklist.tsx), and the setup agent gets the
// open ones in its prompt (setupPrompt.ts) and ticks them with `POST /api/setup-items/<id>`.
import { CATALOG } from '../web/connectorCatalog.ts';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './store.ts';

export type ItemId = 'model' | 'import' | 'github' | 'place' | 'desktop' | 'folders' | 'connectors' | 'chrome' | 'logins' | 'mail' | 'cua' | 'dictation' | 'mac' | 'iphone' | 'whatsapp' | 'awake' | 'notify';
export type ItemState = 'done' | 'todo' | 'skipped' | 'declined' | 'na';
export type DoneBy = 'agent' | 'person' | 'detected';
export type Platform = 'mac' | 'server';

export type SetupItem = {
  id: ItemId;
  title: string;
  /** One line: what it gives. */
  about: string;
  /** Not needed for a working Taskdesk; the checklist says "Optional". */
  optional?: boolean;
  /** Optional, but most people want it: the checklist says "Recommended" instead of "Optional". */
  recommended?: boolean;
  /** Only where its prerequisites can exist. Elsewhere the item is not shown at all. */
  only?: Platform;
  /** The manual path: the Settings section that does it (web `SettingsId`), and short steps. */
  manual: { open?: string; label: string; steps: string[]; terminal?: 'github' };
  /** For the setup agent: what it does, what the person still does, and how it checks. */
  agent: { how: string; you: string; check: string };
  /** Other words on a server (`itemsFor('server')`): the base item is for a local install (the desktop app's own service). */
  server?: Partial<Pick<SetupItem, 'title' | 'about' | 'recommended' | 'manual' | 'agent'>>;
};

/** The checklist, in its order: on a local install (the desktop app's own service) the model, GitHub, then the offer
 *  of a server of the person's own early, then the rest. A server has its own order (SERVER_FIRST). */
export const SETUP_ITEMS: SetupItem[] = [
  {
    id: 'model',
    title: 'Model account',
    about: 'The account the agents think with: Claude, Google Antigravity, OpenAI Codex, OpenRouter or a local model.',
    manual: { open: 'accounts', label: 'Open accounts', steps: ['Settings › Accounts (⇧A)', 'Add: Claude, Google Antigravity, OpenAI Codex, OpenRouter, Ollama or LM Studio.'] },
    agent: {
      how: 'Check `GET /api/setup` (login) and `GET /api/providers`. With no account: a Claude login needs the person (`claude setup-token` in the embedded terminal, or the Accounts page); another provider\'s key goes into the key store only (`taskdesk secret set <NAME>`, hidden input), then add the provider with its defaults (`POST /api/providers` with only `kind`); a custom endpoint or another address needs an admin on a shared server.',
      you: 'Sign in to the provider (Claude, ChatGPT, Google), or type an API key into a hidden prompt',
      check: '`GET /api/providers`: the provider\'s status is ok; one short test turn answers',
    },
  },
  {
    id: 'github',
    title: 'GitHub',
    optional: true,
    recommended: true,
    about: 'Two levels. Signing in is all bug reports need: an agent opens the Taskdesk issue for you. Agents should code for you too? Pick the repositories they may work in, only those: they clone, push branches and open pull requests there as you.',
    manual: {
      terminal: 'github',
      label: 'Sign in to GitHub',
      steps: ['Sign in to GitHub opens a terminal here and github.com/login/device in your browser. Type the code the terminal shows on that page and authorize "Taskdesk Agents". That is all bug reports need (Report a bug, ⇧Q).', 'Agents should code for you too? Pick the repositories they may work in (all, or only some) on the page the terminal links. Only those: change them any time at github.com/settings/installations.'],
    },
    agent: {
      how: 'Check `gh auth status`. When it is not signed in, put the sign-in on a command card for the person: `taskdesk github login` (Taskdesk\'s GitHub App: the terminal shows a one-time code, the person types it at github.com/login/device; that alone is enough for bug reports). Then ask whether agents should code for them too; only then the person picks the repositories (the link the terminal shows, github.com/apps/taskdesk-agents/installations/new). A repository agents cannot reach later: the person adds it at github.com/settings/installations (Taskdesk Agents › Configure). Never ask for a token in the chat.',
      you: 'Type a one-time code at github.com/login/device (and, to let agents code, pick the repositories)',
      check: '`gh auth status` shows the login; `GET /api/setup-items`: github done',
    },
  },
  {
    id: 'place',
    title: 'Your own server',
    optional: true,
    recommended: true,
    about: 'Taskdesk runs on this computer now. A server of your own keeps your agents working while this computer sleeps, and adds passwords and payments with your approval, protected mail and SMS codes. This computer stays fully usable without one.',
    manual: {
      label: 'Show steps',
      steps: [
        'Rent a new Ubuntu 24.04 machine (4 vCPU, 8 GB RAM), e.g. Hetzner CX33 (about €8.49 a month) or Hostinger KVM 2 (about $9 a month on a 2-year plan, $15 after).',
        'Desktop app: File › Set Up a New Server… › Make a setup token (in a browser: taskdesk.dev/setup/), and paste the user data it shows into the new machine; docs/deploy.md says where for each provider.',
        'The setup page shows the install step by step (10 to 15 minutes). At the end the desktop app asks to join the server: confirm it.',
        'A server you already have: over SSH run curl -fsSL https://taskdesk.dev/install.sh | sudo bash, then paste the join code it prints (File › Change Server…).',
      ],
    },
    agent: {
      how: [
        'Taskdesk runs on this computer (the desktop app with its local service). The welcome tour\'s first screen already asked where agents run, and the person picked this computer (or started a new server there that has not joined yet: then ask, and go on at step 3): offer a server of their own once more here, briefly: recommended, never required; this computer stays fully usable when they say no. Explain why in two or three short lines: agents keep working while this computer sleeps or is closed; passwords and payment cards with the person\'s approval, protected mail and calendar, SMS codes and the server browser need a server; the phone app reaches it from anywhere. Recommend Hetzner Cloud CX33 (4 vCPU, 8 GB, about €8.49 a month) or Hostinger KVM 2 (2 vCPU, 8 GB, about $9 a month on a 2-year plan, $15 after; bought at Hostinger first). Options: "Set up a server (Recommended)", "I already have a server", "Later", "No, keep this computer". Then walk the person through it, one step per card, and keep them in Taskdesk: give the exact link and the few clicks of their provider only, never a whole guide to read.',
        '1. The machine: the person signs up at the provider of their pick and rents it (their own step, with their payment): give the exact sign-up and create page links of that provider only.',
        '2. The walkthrough of docs/deploy.md: the person opens File › Set Up a New Server… › Make a setup token (in a browser: taskdesk.dev/setup/); it shows the user data with the token inside, made on their device (never ask for it in the chat). One card with the provider\'s link and exact path to the user data field from the table in docs/deploy.md section 1; Ubuntu 24.04, 4 vCPU and 8 GB RAM (2 vCPU and 4 GB at least), a region near them. Hostinger and other VPS without a user data field: the one-line variant the page shows, pasted into the provider\'s browser terminal.',
        '3. The install takes 10 to 15 minutes: the setup page shows each step, checks 443/tcp and 3478/udp from this computer and says which ports to open in the provider\'s firewall (docs/deploy.md, the firewall table). Go on with the next checklist items meanwhile and come back to this one when the page shows the join code.',
        '4. Before the join, say plainly what moves over: tasks so far stay on this computer (the desktop app keeps them as private sessions, this computer only); new tasks run on the server. On the server its welcome tour connects the model account, offers to import connectors, keys and memory from this computer, and its own setup session sets up GitHub, repos and the rest.',
        '5. The join: the desktop app asks "Join <host>?" with the server\'s address; the person confirms. Tick this item right before (note: the provider and the server\'s address), then end this session with report_done: the items still open continue on the server.',
        '"I already have a server": Ubuntu 24.04 with root SSH. With SSH access you were given, run `curl -fsSL https://taskdesk.dev/install.sh | sudo bash` there yourself; it prints a join code at the end (`sudo taskdesk-join` makes a new one): the person pastes it into File › Change Server…, then steps 4 and 5. Or keep agents here and add the machine as a place to run tasks on over SSH (`POST /api/places`).',
      ].join('\n     '),
      you: 'Choose; for a server: rent the machine at the cloud provider and paste the user data, then confirm the join',
      check: '`GET /api/setup-items`: place done (the desktop app has a server, or a place is online); on the server, its welcome tour opens',
    },
    server: {
      title: 'Where agents run',
      recommended: false,
      about: 'A server (recommended: the full experience, keeps working while this computer sleeps), or this computer.',
      manual: { open: 'places', label: 'Open places', steps: ['Settings › Places (⇧P)', 'Keep this computer, or add a server over SSH. For a server of its own, see docs/deploy.md.'] },
      agent: {
        how: 'Server: nothing to do (agents already run on this server).',
        you: 'Nothing',
        check: '`GET /api/places`: the place is online',
      },
    },
  },
  {
    id: 'desktop',
    title: 'Desktop app',
    optional: true,
    about: 'The Taskdesk desktop app for Mac, Windows and Linux: its own window, keys and Chrome next to it. Recommended over the browser tab.',
    manual: {
      label: 'Show steps',
      steps: [
        'Windows: download and run TaskdeskSetup.exe (github.com/taskdeskdev/taskdesk/releases/download/desktop/TaskdeskSetup.exe). Linux: the AppImage, .deb or .rpm (github.com/taskdeskdev/taskdesk/releases/tag/desktop). On the first start paste your server\'s join link (taskdesk://join?…; a new one: Settings › Places › Taskdesk network, C). It updates itself.',
        'Mac: download github.com/taskdeskdev/taskdesk/releases/download/desktop/Taskdesk-arm64.dmg (Apple silicon) or Taskdesk-x64.dmg (Intel), open it and drag Taskdesk to Applications. On its first start the welcome tour asks where agents run: to use a server, pick "On my Taskdesk server" and paste its join link (later: File › Change Server…).',
        'The item ticks itself the first time the app opens Taskdesk.',
      ],
    },
    agent: {
      how: 'Windows or Linux (only with a server): give the person the installer link (Windows: github.com/taskdeskdev/taskdesk/releases/download/desktop/TaskdeskSetup.exe; Linux: the AppImage, .deb or .rpm of the release `desktop`); on the first start it takes a join link (taskdesk://join?…) the person makes in Settings › Places › Taskdesk network (C; only they can, never an agent). Only on a server in a tailnet (no Taskdesk network): this server\'s https address with Tailscale on. Mac: the app is /Applications/Taskdesk.app (or ~/Applications); if it is missing, give the person the download (github.com/taskdeskdev/taskdesk/releases/download/desktop/Taskdesk-arm64.dmg (Apple silicon) or Taskdesk-x64.dmg (Intel); open it, drag Taskdesk to Applications), or install it yourself with `run_on_mac` while the Mac is paired (the DMG steps of docs/AGENTS-SETUP.md, 2a). Then the person joins with a join link (C), pasted in the welcome tour\'s first screen ("On my Taskdesk server") or with File › Change Server…. Never ask for root@, SSH logins or a hostname. Taskdesk records the first request from the app.',
      you: 'Install the app (Mac: the DMG; Windows, Linux: the installer) and paste the join link',
      check: '`GET /api/setup-items`: desktop is done (Taskdesk saw a request from the desktop app)',
    },
  },
  {
    id: 'folders',
    title: 'Folders and repos',
    optional: true,
    about: 'The folders tasks start in: your git repos under ~/Source.',
    manual: { label: 'Show steps', steps: ['Clone your repos into ~/Source (gh repo clone <owner>/<repo> ~/Source/<repo>).', 'New tasks pick the folder by themselves (Auto), or you pick one.'] },
    agent: {
      how: 'Ask which repos the person works on (one card, input). Clone each into ~/Source with `gh repo clone` (sign in to GitHub first with `taskdesk github login` in the embedded terminal if needed; a repo it cannot reach: the person adds it to Taskdesk Agents at github.com/settings/installations).',
      you: 'Name the repos; sign in to GitHub once',
      check: '`GET /api/setup`: folders ≥ 1; `git -C ~/Source/<repo> status` works',
    },
  },
  // Server only, so it shows once Taskdesk runs on the server (after the place step); before connectors, since the
  // import brings them along.
  {
    id: 'import',
    title: 'Import from your computer',
    optional: true,
    recommended: true,
    about: 'Bring your setup over from your computer in one click: connectors and their keys, memory, your rules (CLAUDE.md), your git name, a password export.',
    only: 'server',
    manual: {
      open: 'import',
      label: 'Open Import',
      steps: [
        'Open the desktop app on your computer (Mac, Windows or Linux) and trust it in Settings › Your computer (⇧D).',
        'Settings › Import from your computer (⇧D, I): Scan, tick what you want, Import. Each part says done, skipped or failed.',
        'Without the desktop app: in a terminal on your Mac or Linux computer, taskdesk export-to <this server> brings the same over SSH.',
      ],
    },
    agent: {
      how: 'The import itself is the person\'s own click: its scan and run refuse agents. When the computer is not connected yet, help with the `mac` item first. Then open the list for the person with the app call `openImportComputer` (`POST /api/import-computer/open`) and ask them (one card) to scan, tick what they want and press Import; never read their keys or CLAUDE.md from the computer yourself. Without the desktop app, `taskdesk export-to <this server>` on their Mac or Linux computer does the same over SSH.',
      you: 'Open Settings › Import from your computer, tick what you want, press Import',
      check: '`GET /api/setup-items`: import done (Taskdesk marks it after an import with a part done)',
    },
  },
  {
    id: 'connectors',
    title: 'Connectors',
    optional: true,
    about: 'GitHub, Linear, Google, Slack, Notion, … for every agent.',
    manual: { open: 'connectors', label: 'Open connectors', steps: ['Settings › Connectors', 'Click Connect next to a service; sign in, or paste its key into the hidden field.'] },
    agent: {
      how: `Ask which services the person uses: one card with \`multi: true\`, the most used ones of Taskdesk's list as options (${CATALOG.filter((e) => e.popular).map((e) => e.title).join(', ')}), and an input field for others (the full list: ${CATALOG.filter((e) => !e.popular).map((e) => e.title).join(', ')}, or any other service). Add each with the kit: \`taskdesk add <id>\`, ids: ${CATALOG.map((e) => `${e.title} = \`${e.add}\``).join(', ')}; other services: \`taskdesk search <service>\`. Keys only through the key store (\`taskdesk secret set <NAME>\` on a command card with \`secret: true\`). Browser sign-ins: the Connectors page (Connect) or the server browser.`,
      you: 'Sign in per service, or type a key into a hidden prompt',
      check: '`taskdesk doctor` shows each connector ready',
    },
  },
  {
    id: 'chrome',
    title: 'Chrome for agents',
    optional: true,
    about: 'Agents check their work in your real Chrome, with your tabs and sign-ins.',
    only: 'mac',
    manual: { label: 'Show steps', steps: ['Install Google Chrome (google.com/chrome).', 'In Chrome open chrome://inspect/#remote-debugging and turn it on (Chrome 144 or newer).', 'In a terminal: taskdesk add chrome-devtools. Click Allow in Chrome when the first agent connects.'] },
    agent: {
      how: 'Check that Google Chrome is installed (the person installs it when not). Add the connector: `taskdesk add chrome-devtools`. The person opens chrome://inspect/#remote-debugging once and switches it on; open that page for them in Chrome. Then make one `chrome-devtools` call (list the pages): the person clicks Allow in Chrome once. Fallback only when this fails: the Claude in Chrome extension (SETUP.md section 4).',
      you: 'Switch on remote debugging in Chrome once and click Allow when Chrome asks',
      check: '`GET /api/setup-items`: chrome done (Chrome installed and the connector added); one `chrome-devtools` list_pages call works',
    },
  },
  {
    id: 'logins',
    title: 'Passwords',
    optional: true,
    recommended: true,
    about: 'Agents sign in and pay with logins and cards from Taskdesk\'s own vaults or your password manager (1Password, Bitwarden or KeePassXC), without ever seeing them. You decide which ones need your OK each time.',
    only: 'server',
    manual: {
      open: 'passwords',
      label: 'Open passwords',
      steps: [
        'Settings › Passwords is always listed on a server: opening it (or Settings › Features › Passwords) turns Passwords on, also before the first vault.',
        'Quickest: Settings › Passwords › a Taskdesk vault. Import the export file of your password manager, or add logins one by one, and pick its level: fills at once, asks you, or never for agents. Keep payment cards in a vault that asks you.',
        'Or connect your password manager: in it, a vault (Bitwarden: a folder or collection, KeePassXC: a group) with the logins agents may use. Then Settings › Passwords: pick 1Password, Bitwarden or KeePassXC and add the vault with its read-only credential (1Password: a service-account token, Bitwarden: an API key and the master password, KeePassXC: the .kdbx path and password). It fills at once (free).',
        'Vaults that should ask you each time (and your cards): phone app › Settings › Protected › Website logins. You approve each one with your fingerprint or face.',
        'Sites with "Sign in with Google" (or Microsoft, Apple): keep that account\'s login in a vault too, or sign in to it once in the server browser (⇧B).',
      ],
    },
    agent: {
      how: 'Do it for the person; they only choose. First `GET /api/passwords`: `phone` says whether the phone app is set up. Then one card (`ask_user`) where the person picks the level, never you, and never free without their pick. With the phone app: "Asks you each time (Recommended)" (level "approval": each sign-in waits for their fingerprint or face on the phone) / "Fills at once" (level "free": agents sign in without asking) / "Connect my password manager instead" / "Not now". Without the phone app, say that "Fills at once" is the only level until the phone app is set up (then a vault that asks can follow), and offer "Make a vault that fills at once" / "Set up the phone app first" / "Connect my password manager instead" / "Not now". Context, short: agents sign in to websites (login_fill, login_otp) and pay (card_fill) with logins and cards from the vault and never see a password or card number; payment cards only in a vault that asks. Recommend a small vault: only the logins agents need, not the whole password manager. On a pick, do every step yourself through the API (`api_list`, then `api`): 1) turn the Passwords feature on (`POST /api/settings` with `{features: {passwords: true}}`), 2) make the vault (`POST /api/passwords/vault` with `{name: "Agents", level}` as picked; an agent may make only the first vault), 3) logins in: add the few the person names (`login_change` create, with `generate: true` for new accounts), or import an export file: ask the person to export only the logins agents need (a folder or a selection in their manager; give the exact menu path, docs/passwords.md), find the file in Downloads, Desktop or Documents on their paired computer (`run_on_mac` with `ls`), check it with `POST /api/passwords/preview` and import it with `POST /api/passwords/import` with `{slug, macPath, deleteAfter: true}` (formats: `GET /api/passwords`). `deleteAfter` moves the plaintext export to the computer\'s Trash after a full import (nothing failed); say so in one line (the answer\'s `trashNote`), and when it stayed, ask the person to delete it. When the computer asks before each command, the call says so: then the person imports it with one click in Settings › Passwords and deletes the file. Never ask for a password, token or file content in the chat. Then open Settings › Passwords for them (always listed on a server) so they see the vault, and check. Connect instead: a vault in Settings › Passwords for 1Password (a read-only service account for one vault, developer.1password.com/docs/service-accounts/get-started), Bitwarden or Vaultwarden (the API key and master password; best a separate account for agents) or KeePassXC (a .kdbx on the server, its password, a group); the credential goes only into the page\'s hidden fields. Sites that sign in with Google, Microsoft or Apple need that provider\'s login: in a vault, or signed in once in the server browser (⇧B). "Not now": manual sign-ins in the server browser (⇧B) need nothing now: say so and mark the item done.',
      you: 'Pick the level on one card; export only the logins agents need when you want them imported',
      check: '`login_list` lists at least one login and `card_list` the cards when there are some (never print a secret)',
    },
  },
  {
    id: 'mail',
    title: 'Mail and calendar',
    about: 'Gmail and Google Calendar or Microsoft 365 for the agents. On a server the protected kind: the sign-in lives only on your phone, and each task asks you there once.',
    optional: true,
    manual: {
      open: 'connectors',
      label: 'Open connectors',
      steps: [
        'Server (recommended): phone app › Settings › Protected › Add Google or Microsoft account. Pick read only or with writing.',
        'Or an open connector: taskdesk search google (or ms365), then taskdesk add <name>, and sign in.',
      ],
    },
    agent: {
      how: 'Ask which mail and calendar the person uses (Google or Microsoft, which addresses). Server with the phone paired: recommend protected connectors (the sign-in stays in the phone Keychain, each task asks once with fingerprint or face, read only or with writing): the person adds the account on the phone under Settings › Protected; nothing to install here. Else (a Mac, no phone, or they want it always on): an open connector through the kit (`taskdesk search google` / `ms365`, `taskdesk add <name> --account <a>`), sign-in in the browser.',
      you: 'Sign in to the mail account (in the phone app for the protected kind)',
      check: '`GET /api/setup-items`: mail done (a Google or Microsoft connector, or a protected account); one read-only call (list the calendars) works',
    },
  },
  {
    id: 'cua',
    title: 'Computer use (Cua Driver)',
    optional: true,
    about: 'Only if you want it: agents use apps on this computer in the background, without taking your mouse. Off in Settings › Features › Computer use. (On a Windows PC the desktop app installs it by itself.)',
    only: 'mac',
    manual: { label: 'Show steps', steps: ['The welcome tour installs Cua Driver with the rest of what Taskdesk needs. If it is missing, open the welcome tour again (⌘K › Welcome tour) and let it install what is missing.', 'In a terminal: cua-driver permissions grant. It walks you through Accessibility and Screen Recording for Cua Driver in System Settings › Privacy & Security.', 'Then: taskdesk add cua-driver.'] },
    agent: {
      how: 'Ask first, in one card, whether agents should use apps on this computer at all (for apps without a website; most tasks need none). A no: turn computer use off (`POST /api/settings` with `{features: {computerUse: false}}`), decline this item and ask for no permission. A yes: before each macOS prompt, say in one sentence what it is for (Accessibility: Cua Driver presses buttons and types; Screen Recording: it sees the app). The desktop app installs Cua Driver itself (the welcome tour\'s install step, server/installer.ts: CuaDriver.app, ~/.local/bin/cua-driver and its connector). If `cua-driver` is missing, start that install: `POST /api/install` with `{only: ["cua"]}`, then `GET /api/install` until it is ready (an item that failed shows its error). Without its connector, add it (`taskdesk add cua-driver`). Read the two permissions with `cua-driver permissions status --json`; when one is off, run `cua-driver permissions grant` (opens a guide window).',
      you: 'Switch on Accessibility and Screen Recording for Cua Driver once in System Settings',
      check: '`GET /api/mac-permissions`: accessibility and screenRecording are true; `GET /api/setup-items`: cua done',
    },
  },
  {
    id: 'dictation',
    title: 'Dictation',
    about: 'Hold fn and speak: the text is typed where your cursor is, in any app. It runs on this computer.',
    only: 'mac',
    optional: true,
    manual: { label: 'Show steps', steps: ['Dictation needs whisper.cpp and llama.cpp (Homebrew: brew install whisper-cpp llama.cpp) and their models, about 3 GB in ~/.taskdesk/models. The setup session downloads them for you; a Taskdesk built from a checkout (./scripts/install.sh) has them already.', 'System Settings › Keyboard: "Press 🌐 key to" → Do Nothing.', 'Allow Accessibility, Input Monitoring and Microphone for Taskdesk (the welcome tour has a screen for it).'] },
    agent: {
      how: 'Check `GET /api/dictate` (installed). When it is not: the desktop app does not bring it (its install step has Claude Code, the GitHub CLI and Cua Driver only). With Homebrew, run `brew install whisper-cpp llama.cpp` and download the three models into ~/.taskdesk/models with the same URLs as the Dictation block of scripts/install.sh (github.com/taskdeskdev/taskdesk) (ggml-large-v3-turbo-q5_0.bin and ggml-silero-v5.1.2.bin for whisper.cpp, Qwen3-4B-Instruct-2507-Q4_K_M.gguf for the clean-up; about 3 GB, wait for it). Without Homebrew, ask the person once whether they want it, and decline the item when not. A Taskdesk run from a checkout: `./scripts/install.sh` again does all of it. Then tell the person to set System Settings › Keyboard › "Press 🌐 key to" to Do Nothing, hold fn once and speak. The permissions are the welcome tour\'s screen; point to it when one is off.',
      you: 'Set the 🌐 key to Do Nothing; hold fn and say a sentence',
      check: '`GET /api/dictate`: installed true; the person says the test sentence appeared',
    },
  },
  {
    id: 'mac',
    title: 'Connect your computer',
    optional: true,
    about: 'Agents on the server can run things on your computer (Mac, Windows or Linux), after your OK.',
    only: 'server',
    manual: {
      open: 'mac',
      label: 'Open Your computer',
      steps: [
        'Make a join link for the computer: Settings › Places › Taskdesk network › C (here).',
        'Windows: install the desktop app (TaskdeskSetup.exe from github.com/taskdeskdev/taskdesk/releases/download/desktop/TaskdeskSetup.exe) and paste the join link on its first page. The app connects by itself while it is open. (Only when this server uses your tailnet instead: Tailscale on and this server\'s address.)',
        'Linux: install the desktop app (AppImage, .deb or .rpm from github.com/taskdeskdev/taskdesk/releases/tag/desktop) and join as on Windows.',
        'Mac: download github.com/taskdeskdev/taskdesk/releases/download/desktop/Taskdesk-arm64.dmg (Apple silicon) or Taskdesk-x64.dmg (Intel), drag Taskdesk to Applications, open it and paste the join link on the welcome tour\'s first screen ("On my Taskdesk server"), or later with File › Change Server….',
        'Settings › Your computer (⇧D) here: trust it. On Windows and Linux the desktop app also asks once per task before an agent runs something there.',
      ],
    },
    agent: {
      how: 'Windows or Linux: the desktop app is the computer\'s end (it connects by itself while it is open): give the installer link (Windows: github.com/taskdeskdev/taskdesk/releases/download/desktop/TaskdeskSetup.exe; Linux: the AppImage, .deb or .rpm of the release `desktop`). It joins with a computer join link the person makes in Settings › Places › Taskdesk network (C; only they can, never an agent), or, only on a server in a tailnet, with this server\'s https address and Tailscale signed in. Mac: the desktop app too (github.com/taskdeskdev/taskdesk/releases/download/desktop/Taskdesk-arm64.dmg (Apple silicon) or Taskdesk-x64.dmg (Intel)), with the same join link pasted on the welcome tour\'s first screen ("On my Taskdesk server") or with File › Change Server…. Never ask for root@, an SSH login or a hostname. Then wait for the computer in `GET /api/mac` and ask the person to trust it (⇧D); only they can (an agent cannot).',
      you: 'Install the desktop app and paste a join link; one click to trust it',
      check: '`GET /api/mac`: online; one harmless `run_on_mac` works (Mac: kit.doctor; Windows, Linux: a file.read of a file in the home folder)',
    },
  },
  {
    id: 'iphone',
    title: 'Phone app',
    optional: true,
    about: 'Answer cards from your phone, approve sign-ins, payments and jobs on your computer, and get a push when a task needs you.',
    manual: {
      open: 'phone',
      label: 'Show QR code',
      steps: [
        'iPhone: the public beta on TestFlight (testflight.apple.com/join/5MjGPRa6), or build it on a Mac with Xcode (SETUP.md, "iPhone and iPad app"): iPhone on the cable, then pnpm mobile:install in ~/Source/taskdesk.',
        'Android: Google Play is coming soon; until then the Taskdesk team adds testers to its internal test on Google Play (ask in an issue on github.com/taskdeskdev/taskdesk), or build it yourself (docs/android.md).',
        'On a server with the Taskdesk network: Settings › Places › Taskdesk network › P shows a phone join code; one scan joins and pairs, no Tailscale on the phone. Otherwise Tailscale on the phone, in the same tailnet.',
        'Settings › Phone app (⇧I) shows the pairing QR code: scan it on the app\'s pairing screen, then confirm in the app. On the iPhone the Camera app opens it too; on Android scan it in the app, not with the camera app.',
      ],
    },
    agent: {
      how: 'Android: Google Play is not live yet; the Taskdesk team adds testers to its internal test on Google Play (the person asks in an issue on github.com/taskdeskdev/taskdesk), or it is built from android/ (docs/android.md). iPhone: the public TestFlight beta (testflight.apple.com/join/5MjGPRa6), else: Check that the Mac has Xcode with the iOS platform and xcodegen (`brew install xcodegen`); install what is missing (through `run_on_mac` on a server). The person plugs the phone in, unlocked, with Developer Mode on; then run `pnpm mobile:install` in their Taskdesk checkout on the Mac (`TASKDESK_TEAM=<their Apple team id>` and `TASKDESK_BUNDLE_ID=<a bundle id of theirs>` when the default one is taken; on a server add `TASKDESK_PAIR=skip`). Then the person opens the pairing QR code with ⇧I, or on a server with the Taskdesk network the phone join code (Settings › Places › Taskdesk network, P), which joins and pairs in one scan (both carry the phone key, so agents never fetch them). Push needs their own APNs key (`scripts/push-key.sh`, they type it).',
      you: 'Android: join the internal test on Google Play (ask the Taskdesk team). iPhone: TestFlight, or sign in to Xcode with your Apple ID, plug in the iPhone and allow Developer Mode. Then scan the QR code on the app\'s pairing screen',
      check: 'The phone shows up (`GET /api/setup-items`: iphone done) and a test push arrives',
    },
  },
  {
    id: 'whatsapp',
    title: 'WhatsApp agent',
    about: 'Talk to an agent on WhatsApp, on a number of your own.',
    optional: true,
    manual: { open: 'whatsapp', label: 'Open WhatsApp', steps: ['Link a number of your own as a WhatsApp linked device (QR code).', 'Add your own number to the allowlist.'] },
    agent: {
      how: 'Start the link (`POST /api/whatsapp/link`; the QR code also in `GET /api/whatsapp/status`) and show the QR code on a card (the `qrFile` as media). The allowlist is the person\'s own step in the app: tell them where (never set it yourself).',
      you: 'Scan the QR code in WhatsApp; add your own number to the allowlist',
      check: '`GET /api/whatsapp`: linked, state connected, allowed ≥ 1',
    },
  },
  {
    id: 'awake',
    title: 'Keep awake',
    about: 'This computer does not sleep while a task works, also with the lid closed.',
    only: 'mac',
    optional: true,
    manual: { open: 'general', label: 'Open settings', steps: ['Settings › General: turn on Keep the computer awake (⇧W).'] },
    agent: {
      how: 'Turn on keep awake (`POST /api/settings` with keepAwake: true); if the sudoers rule is missing, put its one command on a card for the person (it needs their password).',
      you: 'Type your computer password once',
      check: '`GET /api/settings`: keepAwake true; `GET /api/awake` ready',
    },
  },
  {
    id: 'notify',
    title: 'Notifications',
    optional: true,
    about: 'A notification when a task needs you.',
    manual: { open: 'general', label: 'Open notifications', steps: ['Settings › General › Notifications: allow notifications in this browser.', 'On the phone: allow them when the phone app asks.'] },
    agent: {
      how: 'This needs a click in the person\'s browser: ask them to open Settings › General › Notifications and allow them. With the phone paired, send a test push (`POST /api/push/test`).',
      you: 'Click Allow once',
      check: 'The person sees the test notification',
    },
  },
];

/** The order on a server: what a fresh server needs first (a model, GitHub, the password manager, the phone), then
 *  the rest in the list's order. */
export const SERVER_FIRST: ItemId[] = ['model', 'github', 'logins', 'iphone'];

export const itemsFor = (platform: Platform, list: SetupItem[] = SETUP_ITEMS) => {
  const here = list.filter((i) => !i.only || i.only === platform).map(({ server, ...i }): SetupItem => (server && platform === 'server' ? { ...i, ...server } : i));
  return platform === 'server' ? orderServer(here) : here;
};
const orderServer = (here: SetupItem[]) => {
  const rank = (i: SetupItem) => (SERVER_FIRST.includes(i.id) ? SERVER_FIRST.indexOf(i.id) : SERVER_FIRST.length);
  return here.map((i, n) => ({ i, n })).sort((a, b) => rank(a.i) - rank(b.i) || a.n - b.n).map((x) => x.i);
};
export const isItemId = (id: string): id is ItemId => SETUP_ITEMS.some((i) => i.id === id);

/** What a real check found. `na`: the prerequisite is missing here (with the reason). */
export type Detected = { ok: boolean; detail?: string; na?: string };
/** The stored part: what no check can see. */
export type Stored = {
  skipped: Partial<Record<ItemId, number>>;
  /** "No, I don't need it": the person turned the item down (shown as not wanted; the agent never offers it again). */
  declined?: Partial<Record<ItemId, number>>;
  done: Partial<Record<ItemId, { by: 'agent' | 'person'; at: number; note?: string }>>;
  /** The person's setup task (the session that sets up the rest), kept so the app can show the checklist next to it. */
  task?: string;
  /** When Taskdesk first saw a request from the desktop app (Electron) of this person: the `desktop` item. */
  desktopAt?: number;
};
export type ItemStatus = { id: ItemId; state: ItemState; by?: DoneBy; detail?: string; at?: number };

/** One item's state: a passing check wins (done, by whoever marked it, else "detected"), then a mark, then "no", then a skip. */
export function resolveOne(id: ItemId, det: Detected | undefined, stored: Stored): ItemStatus {
  if (det?.na) return { id, state: 'na', detail: det.na };
  const mark = stored.done[id];
  if (det?.ok) return { id, state: 'done', by: mark?.by ?? 'detected', detail: det.detail, ...(mark ? { at: mark.at } : {}) };
  if (mark) return { id, state: 'done', by: mark.by, detail: mark.note ?? det?.detail, at: mark.at };
  if (stored.declined?.[id]) return { id, state: 'declined', detail: det?.detail, at: stored.declined[id] };
  if (stored.skipped[id]) return { id, state: 'skipped', detail: det?.detail, at: stored.skipped[id] };
  return { id, state: 'todo', detail: det?.detail };
}

export const resolve = (items: SetupItem[], detected: Partial<Record<ItemId, Detected>>, stored: Stored): ItemStatus[] => items.map((i) => resolveOne(i.id, detected[i.id], stored));

/** The items the setup agent still has to do: open, not skipped, not marked. */
export const openItems = (items: SetupItem[], statuses: ItemStatus[]) => items.filter((i) => statuses.find((s) => s.id === i.id)?.state === 'todo');

export type Action = 'done' | 'undone' | 'skip' | 'decline' | 'unskip';
export const ACTIONS: Action[] = ['done', 'undone', 'skip', 'decline', 'unskip'];
/** A change to the stored part. `by` only for done. */
export function applyAction(s: Stored, id: ItemId, action: Action, by: 'agent' | 'person', note?: string, now = Date.now()): Stored {
  const skipped = { ...s.skipped };
  const declined = { ...(s.declined ?? {}) };
  const done = { ...s.done };
  if (action === 'done') {
    done[id] = { by, at: now, ...(note?.trim() ? { note: note.trim().slice(0, 200) } : {}) };
    delete skipped[id];
    delete declined[id];
  } else if (action === 'undone') delete done[id];
  else if (action === 'skip' || action === 'decline') {
    (action === 'skip' ? skipped : declined)[id] = now;
    delete (action === 'skip' ? declined : skipped)[id];
    delete done[id];
  } else {
    // unskip: back on the list, from "later" and from "no".
    delete skipped[id];
    delete declined[id];
  }
  return { ...s, skipped, declined, done };
}

// The file: <data>/setup-items.json (single user) or <data>/people/<person>/setup-items.json.
const fileOf = (person: string | null) => (person ? path.join(DATA_DIR, 'people', person, 'setup-items.json') : path.join(DATA_DIR, 'setup-items.json'));

export function loadStored(person: string | null): Stored {
  try {
    const raw = JSON.parse(fs.readFileSync(fileOf(person), 'utf8')) as Partial<Stored>;
    return { skipped: raw.skipped ?? {}, declined: raw.declined ?? {}, done: raw.done ?? {}, ...(typeof raw.task === 'string' ? { task: raw.task } : {}), ...(typeof raw.desktopAt === 'number' ? { desktopAt: raw.desktopAt } : {}) };
  } catch {
    return { skipped: {}, done: {} };
  }
}

export function saveStored(person: string | null, s: Stored) {
  const f = fileOf(person);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify(s, null, 2));
}

/** A Google or Microsoft mail/calendar connector by its kit name (google, google-work, ms365, outlook-private, …). */
export const isMailConnector = (name: string) => /^(google|gmail|gcal|ms-?365|microsoft|outlook)(-|$)/i.test(name);

/** The desktop app's User-Agent carries "Electron/<version>" (electron/main.cjs keeps it for the main window). */
export const isDesktopAgent = (ua: string | undefined) => !!ua && /\bElectron\//.test(ua);

// People whose desktop app is already recorded: one file write per person, not one per request.
const desktopKnown = new Set<string>();

/** Called for every API request: the first request from the desktop app ticks the `desktop` item. */
export function noteClient(person: string | null, ua: string | undefined, now = Date.now()) {
  if (!isDesktopAgent(ua)) return;
  const key = person ?? '';
  if (desktopKnown.has(key)) return;
  desktopKnown.add(key);
  try {
    const s = loadStored(person);
    if (!s.desktopAt) saveStored(person, { ...s, desktopAt: now });
  } catch {
    desktopKnown.delete(key);
  }
}
