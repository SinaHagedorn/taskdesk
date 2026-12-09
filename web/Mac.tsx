// The Mac channel in the web UI (server mode, server/macchannel.ts): a Mac command on a question card ("Run on computer",
// or "Approve for later" while the Mac is away), the person's Mac state, and ⇧D: pair the Mac, the log of what ran.
// An agent's run_on_mac asks on a card (Run on my computer / Always run on my computer / Don't run) unless the person switched on
// "Run on my computer without asking" here (or with "Always run on my computer" on a card).
import { Button } from "./ui/parts.tsx";
import { useCallback, useEffect, useRef, useState } from "react";
import { record } from "./undo.ts";
import { api, type ChromeBridgeStatus, type Command, type ChatEvent, type MacGuardState, type MacPage, type SiteLoginsPage, type UseMac } from "./api.ts";
import { ago } from "./md.tsx";
import { I } from "./icons.tsx";
import { CloseButton, Surface } from './surface.tsx';
import { RowMenu, rowMenuOpen } from './RowMenu.tsx';
import { clientOs, computerName } from "./device.ts";
import { isTyping } from './typing.ts';

type Ev<K extends ChatEvent["kind"]> = Extract<ChatEvent, { kind: K }>;
export const MAC_EVENT = "taskdesk:mac";
/** App fires it when the server says the person's Chrome extension connected, disconnected, or tab claims changed. */
export const CHROME_BRIDGE_EVENT = "taskdesk:chromebridge";
/** App fires it when the server says the person's website-login requests or Mac key changed. */
export const SITE_LOGINS_EVENT = "taskdesk:site-logins";
const inElectron = navigator.userAgent.includes("Electron");

/** The person's website logins (requests, the Mac's key), refreshed on SITE_LOGINS_EVENT. */
export function useSiteLogins(): [SiteLoginsPage | null, () => void] {
  const [p, setP] = useState<SiteLoginsPage | null>(null);
  const load = useCallback(() => void api.siteLogins().then(setP).catch(() => {}), []);
  useEffect(() => {
    load();
    window.addEventListener(SITE_LOGINS_EVENT, load);
    return () => window.removeEventListener(SITE_LOGINS_EVENT, load);
  }, [load]);
  return [p, load];
}

/** The app's card for open approvals (website logins, cards, 1Password changes, protected accounts, SMS codes). Each
 *  has a button that opens the approval itself: "Approve with Touch ID" shows the Mac's Touch ID dialog (when the Mac
 *  can approve it), "Open on iPhone" sends the iPhone a push that opens its Face ID approval. The web app itself cannot
 *  approve (only the two devices can open the tokens). */
export function SiteLoginRequests({ taskId }: { taskId?: string } = {}) {
  const [page] = useSiteLogins();
  const [note, setNote] = useState<{ id: string; ok: boolean; text: string } | null>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  // In a task's chat (taskId): only that task's approvals, as a card right above the reply box.
  const p = page?.available && taskId ? { ...page, requests: page.requests.filter((r) => r.taskId === taskId), phoneOnly: (page.phoneOnly ?? []).filter((r) => r.taskId === taskId) } : page;
  if (!p?.available || (!p.requests.length && !p.phoneOnly?.length)) return null;
  const run = (id: string, fn: () => Promise<{ ok: boolean }>, ok: string, bad: string) =>
    void fn()
      .then((x) => setNote({ id, ok: x.ok, text: x.ok ? ok : bad }))
      .catch((e) => setNote({ id, ok: false, text: (e as Error).message }));
  const phoneButton = (id: string) => (
    <button type="button" className="btn sm" data-tip="Send your phone a notification that opens this approval (fingerprint or face)" onClick={() => run(id, () => api.siteLoginsAskPhone(id), "Sent to your phone: tap the notification, then Approve (fingerprint or face).", "Your phone did not get it: open Taskdesk on the phone (Settings → Protected).")}>
      <I.phone /> Open on phone
    </button>
  );
  const toggle = (id: string) => setOpen((o) => ({ ...o, [id]: !o[id] }));
  const detail = (id: string, text: string) => (
    <>
      <button type="button" className="login-request-toggle" aria-expanded={!!open[id]} onClick={() => toggle(id)}>
        {open[id] ? "Hide details" : "Show details"}
      </button>
      {open[id] && <span className="hint login-request-detail">{text}</span>}
    </>
  );
  const dismissButton = (id: string) => (
    <button type="button" className="icon-btn sm login-request-x" aria-label="Remove" data-tip="Remove this request: the agent is told no" onClick={() => run(id, () => api.siteLoginsDeny(id), "Removed.", "Could not remove it.")}>
      <I.close />
    </button>
  );
  const head = (id: string, title: string) => (
    <span className="login-request-head"><b>{title}</b>{dismissButton(id)}</span>
  );
  const status = (id: string) => note?.id === id && <div className={note.ok ? "hint" : "field-error"}>{note.text}</div>;
  return (
    <div className={`login-requests${taskId ? " in-chat" : ""}`} aria-label="Approvals">
      {p.requests.map((r) => (
        <div className="login-request" key={r.id}>
          <span className="login-request-main">
            {head(r.id, r.kind === "change" ? "Change in 1Password?" : r.kind === "card" ? `Pay on ${r.sites.join(", ")}${r.amount ? ` (${r.amount})` : ""}?` : `Login for ${r.sites.join(", ")}?`)}
            {detail(r.id, `${r.taskTitle} · ${r.items.join(", ")} · ${r.reason}`)}
          </span>
          <span className="login-request-actions">
            {r.onMac && (
              <button type="button" className="btn sm primary" data-tip="Approve with fingerprint or face: shows the unlock dialog on your computer now" onClick={() => run(r.id, () => api.siteLoginsAskMac(r.id), "Sent to your computer: the unlock dialog opens there in a moment.", "Your computer is not connected or cannot approve this: use the phone.")}>
                <I.fingerprint /> Approve
              </button>
            )}
            {/* In the desktop app, Touch ID is the way: no iPhone button next to it. */}
            {!(inElectron && r.onMac) && phoneButton(r.id)}
          </span>
          {r.macError ? <div className="field-error">{r.macError}</div> : status(r.id)}
        </div>
      ))}
      {(p.phoneOnly ?? []).map((r) => (
        <div className="login-request" key={r.id}>
          <span className="login-request-main">
            {head(r.id, r.kind === "sms" ? "SMS code?" : "Protected account?")}
            {detail(r.id, `${r.taskTitle} · ${r.what} · ${r.reason}`)}
          </span>
          <span className="hint">Only your phone can approve this: {r.kind === "sms" ? "the code arrives there" : "the sign-in lives there"}.</span>
          <span className="login-request-actions">{phoneButton(r.id)}</span>
          {status(r.id)}
        </div>
      ))}
    </div>
  );
}

/** Your Chrome (server/chromebridge.ts): the Taskdesk extension from the Chrome Web Store connects with a one-time code
 *  (its own confirm page asks the person); live tab/claim status; the developer install (onto the paired computer, or a
 *  preconfigured ZIP) stays in the row's menu. */
function ChromeBridgeRow({ online }: { online: boolean }) {
  const [st, setSt] = useState<ChromeBridgeStatus | null>(null);
  const [busy, setBusy] = useState<"install" | "reload" | "rotate" | "download" | "code" | null>(null);
  const [offer, setOffer] = useState<{ pasteCode: string; opened: boolean } | null>(null);
  const [steps, setSteps] = useState<{ dir: string; opened: boolean; mode: "mac" | "zip" } | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(() => {
    api.chromeBridge().then((next) => {
      setSt(next);
      if (next.connected) {
        setSteps(null);
        setOffer(null);
      }
    }).catch(() => {});
  }, []);

  useEffect(() => {
    load();
    window.addEventListener(CHROME_BRIDGE_EVENT, load);
    return () => window.removeEventListener(CHROME_BRIDGE_EVENT, load);
  }, [load]);

  const install = async () => {
    setBusy("install");
    setMsg(null);
    try {
      const r = await api.chromeBridgeInstall();
      setSt((prev) => ({ ...(prev ?? { macOnline: online, dir: r.dir, serverUrl: "" }), ...r.status, dir: r.dir }));
      if (r.reloaded) {
        setMsg({ ok: true, text: "Extension updated and reloaded in Chrome." });
      } else {
        setSteps({ dir: r.dir, opened: r.openedChrome, mode: "mac" });
      }
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(null);
      load();
    }
  };

  const download = async () => {
    setBusy("download");
    setMsg(null);
    try {
      await api.chromeBridgeDownload();
      setSteps({ dir: "taskdesk-chrome-extension", opened: false, mode: "zip" });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const reloadExt = async () => {
    setBusy("reload");
    setMsg(null);
    try {
      const r = await api.chromeBridgeReload();
      setMsg({ ok: r.ok, text: r.ok ? "Reload sent to Chrome." : "Chrome extension is not connected." });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const disconnect = async () => {
    setBusy("rotate");
    setMsg(null);
    try {
      const r = await api.chromeBridgeRotate();
      setSt((prev) => (prev ? { ...prev, ...r.status } : null));
      setSteps(null);
      setMsg({ ok: true, text: "Disconnected and rotated the token. Click Connect to link again." });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  // Connect: a one-time code; with the store id known, the extension's confirm page opens right away.
  const connectCode = async () => {
    setBusy("code");
    setMsg(null);
    try {
      const o = await api.chromeBridgeCode();
      const opened = !!o.connectUrl && !!window.open(o.connectUrl, "_blank", "noopener");
      setOffer({ pasteCode: o.pasteCode, opened });
      setSteps(null);
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const copyPath = (text: string) => {
    void navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }).catch(() => {});
  };

  const connected = !!st?.connected;
  const tabLabel = st?.tabCount != null ? `${st.tabCount} ${st.tabCount === 1 ? "tab" : "tabs"}` : "";
  const claimLabel = st?.claims.length ? `${st.claims.length} in use` : "";
  const badgeText = connected ? ["Connected", tabLabel, claimLabel].filter(Boolean).join(" · ") : "Not connected";
  const tip = connected
    ? `Agents can use your real Chrome tabs in the background through browser_mac (${st?.version || "Chrome"}${st?.extensionVersion ? `, extension v${st.extensionVersion}` : ""}). Each tab is claimed by one agent at a time.`
    : "Lets agents see and drive your real Chrome tabs in the background through browser_mac (several agents at once, per-tab claims, never steals focus).";

  const storeUrl = st?.storeUrl || "";
  const menuItems = [
    ...(!connected ? [{ label: "Copy connect code", run: () => void connectCode() }] : []),
    ...(!connected && online ? [{ label: "Developer install on your computer", run: () => void install() }] : []),
    ...(connected && online ? [{ label: "Update & reload extension", run: () => void install() }] : []),
    ...(connected ? [{ label: "Reload extension", run: () => void reloadExt() }] : []),
    { label: "Download extension (.zip, developer install)", run: () => void download() },
    ...(connected ? [{ label: "Disconnect Chrome", danger: true, confirm: "Click again: rotates token and disconnects", run: () => void disconnect() }] : []),
  ];

  return (
    <div className="mrow" data-tip={tip}>
      <div className="mrow-main">
        <span className={`team-state ${connected ? "ok" : "wait"}`} />
        <span className="set-label">Your Chrome</span>
        <span className={`badge ${connected ? "ok" : ""}`}>{badgeText}</span>
        {!connected && storeUrl && (
          <a className="btn sm" href={storeUrl} target="_blank" rel="noreferrer" data-tip="Install the Taskdesk extension from the Chrome Web Store">
            Add to Chrome
          </a>
        )}
        {!connected && (
          <button type="button" className="btn sm primary" disabled={!!busy} onClick={() => void connectCode()} data-tip="Makes a one-time connect code (10 minutes). The extension asks you before it connects">
            {busy === "code" ? <span className="spin sm" /> : null} Connect
          </button>
        )}
        <RowMenu label="Your Chrome" items={menuItems} />
        {busy && connected && <span className="spin sm" />}
      </div>
      {connected && st && st.claims.length > 0 && (
        <div className="mrow-note muted">
          In use: {st.claims.map((c) => `${c.label || `agent #${c.cid}`}${c.title ? ` (${c.title})` : ""}`).join(" · ")}
        </div>
      )}
      {offer && !connected && (
        <div className="mrow-note">
          <div>
            {offer.opened
              ? "Confirm in the Chrome tab that opened. No tab? Click the Taskdesk button in Chrome's toolbar and paste this code (valid 10 minutes, once):"
              : storeUrl
                ? "Click the Taskdesk button in Chrome's toolbar and paste this code (valid 10 minutes, once):"
                : "Install the Taskdesk extension, click its button in Chrome's toolbar and paste this code (valid 10 minutes, once):"}
          </div>
          <div className="cmd-box" style={{ marginTop: 6 }}>
            <code>{offer.pasteCode}</code>
            <button type="button" className="icon-btn" onClick={() => copyPath(offer.pasteCode)} data-tip={copied ? "Copied" : "Copy connect code"} aria-label="Copy connect code">
              {copied ? <I.check /> : <I.copy />}
            </button>
          </div>
        </div>
      )}
      {steps && !connected && (
        <div className="mrow-note">
          <div>
            {steps.mode === "mac"
              ? steps.opened
                ? "Extension ready. In the Chrome window that opened: 1) switch on Developer mode (top right), 2) drag the chrome-extension folder from Finder onto the page (or click Load unpacked)."
                : "Extension files written. Open chrome://extensions in Chrome, switch on Developer mode (top right), and click Load unpacked on:"
              : "Unzip taskdesk-chrome-extension.zip, open chrome://extensions in Chrome, switch on Developer mode (top right), and click Load unpacked on that folder."}
          </div>
          {steps.mode === "mac" && (
            <div className="cmd-box" style={{ marginTop: 6 }}>
              <code>{steps.dir}</code>
              <button type="button" className="icon-btn" onClick={() => copyPath(steps.dir)} data-tip={copied ? "Copied" : "Copy path"} aria-label="Copy extension folder path">
                {copied ? <I.check /> : <I.copy />}
              </button>
            </div>
          )}
        </div>
      )}
      {msg && <div className={`mrow-note ${msg.ok ? "" : "bad"}`}>{msg.text}</div>}
    </div>
  );
}

/** ⇧D's part for website logins: whether this Mac approves on-request logins with Touch ID. No step of its own: pairing
 *  the iPhone with the Mac (iPhone → Settings → Your Mac) adds it. */
function MacLogins() {
  const [p, reload] = useSiteLogins();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  if (!p?.available || !p.vaults.some((v) => v.tier === "request")) return null;
  const run = async (fn: () => Promise<string>) => {
    setBusy(true);
    setMsg(null);
    try {
      setMsg({ ok: true, text: await fn() });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
      reload();
    }
  };
  const missing = p.mac ? p.vaults.filter((v) => v.tier === "request" && !v.sealedMac) : [];
  const tip = p.mac
    ? `Unlock on ${p.mac.host} approves logins on request · key ${p.mac.code}${missing.length ? ` · not yet for ${missing.map((v) => v.name).join(", ")} (run the setup again)` : ""}`
    : p.macToAdd
      ? "Open Taskdesk on your phone (Settings › Your computer) and confirm with your fingerprint or face"
      : "Turn on Computer guard in the phone app (Settings › Your computer): then approving on this computer works too";
  return (
    <div className="mrow" data-tip={tip}>
      <div className="mrow-main">
        <span className={`team-state ${p.mac ? "ok" : p.macToAdd ? "wait" : "bad"}`} />
        <span className="set-label">Website logins</span>
        <span className={`badge ${p.mac ? (missing.length ? "bad" : "ok") : ""}`}>{p.mac ? (missing.length ? "Not all vaults" : "On this computer") : p.macToAdd ? "Waits for your phone" : "Phone only"}</span>
        <RowMenu
          label="Website logins"
          items={p.mac ? [{ label: "Remove this computer", danger: true, confirm: "Click again: only the phone approves", run: () => void run(async () => (await api.siteLoginsRemoveMac(), "Removed: only the phone approves now. Pair again on the phone to add it back.")) }] : []}
        />
        {busy && <span className="spin sm" />}
      </div>
      {msg && <div className={`mrow-note ${msg.ok ? "" : "bad"}`}>{msg.text}</div>}
    </div>
  );
}

/** Which waiting computer's notice the person hid in the sidebar (this device): it stays hidden until another one asks. */
const HIDDEN_PENDING = "macPendingHidden";

/**
 * The sidebar's "<computer> waits for your OK": Allow and Not mine right there, × hides it (⇧D still lists it). A
 * computer that joined with the person's own code never shows it (macchannel.ts pairs it at once); this is for one
 * that joined some other way.
 */
export function PendingComputerNotice({ onOpen }: { onOpen: () => void }) {
  const mac = useMac();
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(HIDDEN_PENDING) ?? "";
    } catch {
      return "";
    }
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const p = mac?.side === "server" ? mac.pending : null;
  if (!p || p.id === hidden) return null;
  const name = p.hostName ?? p.name;
  const answer = async (allow: boolean) => {
    setBusy(true);
    setError("");
    try {
      await api.macPairing(allow, p.id);
      await refreshMac();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const hide = () => {
    setHidden(p.id);
    try {
      localStorage.setItem(HIDDEN_PENDING, p.id);
    } catch {
      // private window: hidden for this session only
    }
  };
  return (
    <div className="login-requests" aria-label="Computer waiting for your OK">
      <div className="login-request">
        <span className="login-request-head">
          <b>{name} waits for your OK to run your tasks</b>
          <button type="button" className="icon-btn sm login-request-x" aria-label="Hide" data-tip="Hide this notice (Your computer, ⇧D, still lists it)" onClick={hide}>
            <I.close />
          </button>
        </span>
        <span className="login-request-actions">
          <button type="button" className="btn sm primary" disabled={busy} data-tip="It is yours: agents can run commands on it" onClick={() => void answer(true)}>
            Allow
          </button>
          <button type="button" className="btn sm" disabled={busy} data-tip="Not yours: it stops asking (you can still allow it in Your computer)" onClick={() => void answer(false)}>
            Not mine
          </button>
          <button type="button" className="btn sm" data-tip="Your computer · ⇧D" onClick={onOpen}>
            Details <kbd>⇧D</kbd>
          </button>
        </span>
        {error && <div className="field-error">{error}</div>}
      </div>
    </div>
  );
}

// One shared copy of the Mac state; App fires MAC_EVENT when the server says it changed.
let cache: MacPage | null = null;
let loading: Promise<void> | null = null;
const subs = new Set<(p: MacPage | null) => void>();
export function refreshMac() {
  loading ??= api
    .mac()
    .then((p) => {
      cache = p;
      for (const f of subs) f(p);
    })
    .catch(() => {})
    .finally(() => (loading = null));
  return loading;
}
if (typeof window !== "undefined") window.addEventListener(MAC_EVENT, () => void refreshMac());

export function useMac(): MacPage | null {
  const [p, setP] = useState(cache);
  useEffect(() => {
    subs.add(setP);
    if (!cache) void refreshMac();
    return () => void subs.delete(setP);
  }, []);
  return p;
}

const macOnline = (p: MacPage | null) => p?.side === "server" && p.online;

/** A command of a card that runs on the person's Mac. */
export function MacCmd({
  c,
  run,
  state,
  n,
  live,
  can,
  tip,
  onRun,
  cardButtons,
}: {
  c: Command;
  run?: Ev<"command">;
  state?: { state: "queued" | "running"; by: string };
  n: number | null;
  live: boolean;
  can: boolean;
  tip: string;
  onRun: () => void;
  /** A run_on_mac card: its options (Run on my computer / Always / Don't run) start it; the button only shows the state. */
  cardButtons?: boolean;
}) {
  const mac = useMac();
  const online = macOnline(mac);
  // Instant: the click shows the approved state at once; the service's state (or a run) takes over when it comes.
  const [clicked, setClicked] = useState<{ state: "queued" | "running"; by: string } | null>(null);
  useEffect(() => setClicked(null), [state?.state, run?.id]);
  useEffect(() => {
    if (!clicked) return;
    const t = setTimeout(() => setClicked(null), 15_000);
    return () => clearTimeout(t);
  }, [clicked]);
  const shown = state ?? clicked ?? undefined;
  const ok = run?.exitCode === 0;
  const name = mac?.side === "server" ? (mac.host ?? mac.paired?.name ?? "your computer") : "your computer";
  const label = shown?.state === "running" ? "Running on the computer…" : shown?.state === "queued" ? "Waits for the computer" : run ? "Run again on computer" : online ? "Run on computer" : "Approve for later";
  return (
    <div className={`cmd mac${run ? (ok ? " ok" : " failed") : ""}`}>
      <div className="cmd-label">
        <span className="badge mac-badge">
          <I.laptop /> Computer
        </span>
        {c.label}
        {c.secret && <span className="badge">secret</span>}
        {run && (
          <span className={`cmd-state ${ok ? "ok" : "failed"}`} data-tip={`Last run on the computer: exit code ${run.exitCode ?? "none"}`}>
            {ok ? <I.check /> : "✗"} exit {run.exitCode ?? "–"}
          </span>
        )}
      </div>
      <div className="cmd-box">
        <code>{c.command}</code>
        <button type="button" className="icon-btn" onClick={() => navigator.clipboard.writeText(c.command)} data-tip="Copy" aria-label="Copy the command">
          <I.copy />
        </button>
        {live && (!cardButtons || shown) && (
          <button
            type="button"
            className={`btn sm ${ok || shown ? "" : "primary"}`}
            disabled={!can || !!shown}
            onClick={() => {
              setClicked({ state: online ? "running" : "queued", by: "you" });
              onRun();
            }}
            data-tip={
              !can
                ? tip
                : shown?.state === "queued"
                  ? `Approved by ${shown?.by}; runs as soon as ${name} connects`
                  : online
                    ? `Runs on ${name} now; the agent gets the output and exit code`
                    : "Your computer is not connected: approve it now, it runs when the computer is back"
            }
          >
            {shown?.state === "running" ? <span className="spin sm" /> : run ? <I.repeat /> : <I.play />} {label} {!shown && n && <kbd>{n}</kbd>}
          </button>
        )}
      </div>
      {live && !shown && !run && (
        <div className="mac-foot">
          <span className={`mac-dot ${online ? "on" : ""}`} /> <span className="hint">{online ? `${name} is connected` : "Computer offline"}</span>
        </div>
      )}
    </div>
  );
}

/** The Computer guard, a setting of the Mac: switched there, each time with Touch ID (the server only asks). */
function MacGuard({ guard, online }: { guard: MacGuardState | null; online: boolean }) {
  const [busy, setBusy] = useState<"on" | "off" | "forget" | null>(null);
  const [error, setError] = useState("");
  const go = async (what: "on" | "off" | "forget") => {
    setBusy(what);
    setError("");
    try {
      await (what === "forget" ? api.macGuardForget() : api.macGuard(what === "on"));
      await refreshMac();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const tip = !guard
    ? "Its state shows when the computer is connected"
    : `${guard.on ? `Nothing runs on the computer for the server without your approval: unlock on the computer${guard.paired ? " or on your paired phone" : ""}` : "The server runs commands, sessions and tools on the computer without asking you"} · Phone approvals ${guard.paired ? "on" : "off: phone app › Settings › Your computer › Turn on Computer guard"}${guard.unpairQueued ? " (stopping, waits for the computer)" : ""}`;
  const can = !!guard && online && guard.setOnMac;
  return (
    <div className="mrow" data-tip={tip}>
      <div className="mrow-main">
        <span className={`team-state ${guard?.on ? "ok" : guard ? "bad" : "wait"}`} />
        <span className="set-label">Computer guard</span>
        <span className={`badge ${guard?.on ? "ok" : ""}`}>{!guard ? "Computer offline" : `${guard.on ? "On" : "Off"}${guard.live === false ? " · offline" : ""}`}</span>
        {can && (
          <button type="button" className={`btn sm ${guard.on ? "ghost" : "primary"}`} disabled={!!busy} onClick={() => void go(guard.on ? "off" : "on")} data-tip="Your computer asks you to unlock (fingerprint, face or password); only then it changes">
            {busy === "on" || busy === "off" ? <span className="spin sm" /> : null} {guard.on ? "Turn off" : "Turn on"}
          </button>
        )}
        <RowMenu label="Computer guard" items={can && guard.paired ? [{ label: "Forget the phone", run: () => void go("forget") }] : []} />
      </div>
      {busy && <div className="mrow-note">Confirm on your computer (fingerprint, face or password)…</div>}
      {error && <div className="mrow-note bad">{error}</div>}
      {guard && online && !guard.setOnMac && <div className="mrow-note">Update Taskdesk on your computer to switch the guard there.</div>}
    </div>
  );
}

/** ⌘K "What ran on my computer": the dialog opens with the log unfolded. */
let logWish = false;
export const openMacLog = () => void (logWish = true);

/** ⇧D: the Mac channel. */
export function MacDialog({ onClose, onImport }: { onClose: () => void; onImport?: () => void }) {
  const mac = useMac();
  const [error, setError] = useState("");
  const [allLog, setAllLog] = useState(false);
  // "What ran" starts folded: the log is long and only sometimes needed. W opens and closes it.
  const [logOpen, setLogOpen] = useState(() => {
    const w = logWish;
    logWish = false;
    return w;
  });
  // Instant: a click shows its result at once (this overlay); the call and the refresh run in the background.
  // A failure drops the overlay (the old state shows again) and shows the error.
  type Over = { auto?: boolean; pendingGone?: string; unpaired?: string; refusedGone?: string };
  const [over, setOver] = useState<Over>({});
  useEffect(() => void refreshMac(), []);
  const act = useCallback(async (p: () => Promise<unknown>, o: Over) => {
    setOver((x) => ({ ...x, ...o }));
    setError("");
    try {
      await p();
      await refreshMac();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setOver((x) => {
        const next = { ...x };
        for (const k of Object.keys(o) as (keyof Over)[]) delete next[k];
        return next;
      });
    }
  }, []);
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || rowMenuOpen()) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener("keydown", on, true);
    return () => window.removeEventListener("keydown", on, true);
  }, [onClose]);

  const real = mac?.side === "server" ? mac : null;
  // Several Macs can be paired; an older server sends only `paired` (one row).
  const rows = real ? (real.macs ?? (real.paired ? [{ ...real.paired, primary: true, online: real.online, host: real.host, since: real.since }] : [])).filter((m) => over.unpaired !== "*" && m.id !== over.unpaired) : [];
  const waiting = real ? (real.pendingList ?? (real.pending ? [real.pending] : [])).filter((p) => p.id !== over.pendingGone) : [];
  const refused = real ? (real.refused ?? []).filter((p) => p.id !== over.refusedGone) : [];
  const s = real && { ...real, paired: rows[0] ?? null, online: rows.some((m) => m.online) };
  // Every desktop pairs the same way: the Taskdesk app (Mac: its local service; Windows, Linux: the desktop app).
  const pairHint = clientOs() === "mac" ? "Open Taskdesk on this Mac with this server set: it asks here once." : clientOs() === "windows" || clientOs() === "linux" ? "Keep the Taskdesk desktop app open on this computer with this server set (Tailscale on): it asks here once." : "Open the Taskdesk app on your computer (Mac, Windows or Linux) with this server set: it asks here once.";
  // The paired computer by its platform ("Run on my Mac"), "computer" while none is paired.
  const cw = computerName(rows.length ? (rows.find((m) => m.primary) ?? rows[0]).platform ?? "mac" : null);
  const auto = { ...(s?.auto ?? { on: false }), ...(over.auto !== undefined ? { on: over.auto } : {}) };
  const setAuto = useCallback((on: boolean) => void act(() => api.macAuto(on), { auto: on }), [act]);
  // A: run without asking (while no field has the focus).
  useEffect(() => {
    if (!s) return;
    const on = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isTyping(e)) return;
      const k = e.key.toLowerCase();
      if (k === "a") setAuto(!auto.on);
      else if (k === "w") setLogOpen((o) => !o);
      else if (k === "i" && onImport) onImport();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [s, auto.on, setAuto, onImport]);
  return (
      <Surface onClose={onClose} className="team-dialog mac-dialog">
        <div className="mpage-head">
          <h2>Your computer</h2>
        </div>
        {error && <div className="field-error">{error}</div>}
        {mac?.side === "mac" && (
          <div className="mgroup">
            <div className="mrow set-row" data-tip="Trust it and see the log in Taskdesk on the server">
              <span className="set-label">Channel to {mac.agent.server ?? "a server"}</span>
              <span className={`badge ${mac.agent.state === "connected" ? "ok" : ""}`}>{mac.agent.state === "waiting-for-ok" ? "Waiting for your OK on the server" : mac.agent.state}</span>
            </div>
            {mac.agent.error && <div className="mrow mrow-note bad">{mac.agent.error}</div>}
          </div>
        )}
        {s && (
          <>
            {waiting.map((p) => (
              <div className="mac-pending" key={p.id}>
                <span>
                  <b>{p.hostName ?? p.name}</b> waits for your OK to run your tasks{rows.length ? " (as another computer)" : ""}. Allow it if it is yours.
                </span>
                <button type="button" className="btn sm primary" data-tip="Trust this computer: agents can run commands on it" onClick={() => void act(() => api.macPairing(true, p.id), { pendingGone: p.id })}>
                  Allow
                </button>
                <button type="button" className="btn sm" data-tip="Not yours: it stops asking (you can still allow it below)" onClick={() => void act(() => api.macPairing(false, p.id), { pendingGone: p.id })}>
                  Refuse
                </button>
              </div>
            ))}
            {refused.length > 0 && (
              <div className="mgroup">
                {refused.map((p) => (
                  <div className="mrow" key={p.id}>
                    <div className="mrow-main">
                      <span className="team-state bad" />
                      <span className="set-label">{p.hostName ?? p.name}</span>
                      <span className="badge">Refused</span>
                      <span className="mrow-actions">
                        <button type="button" className="btn sm" data-tip="Trust it after all: it connects within a minute" onClick={() => void act(() => api.macPairing(true, p.id), { refusedGone: p.id })}>
                          Allow
                        </button>
                        <button type="button" className="btn sm" data-tip="Let it ask again next time it connects" onClick={() => void act(() => api.macForgetRefused(p.id), { refusedGone: p.id })}>
                          Forget
                        </button>
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
            <div className="mgroup">
              {rows.length === 0 && (
                <div className="mrow">
                  <div className="mrow-main">
                    <span className="team-state bad" />
                    <span className="set-label">No computer connected</span>
                  </div>
                  <div className="mrow-note muted">{pairHint}</div>
                </div>
              )}
              {rows.map((m) => (
                <div className="mrow" key={m.id} data-tip={`Agents run a command on your computer only when it concerns that machine; the computer connects by itself while Taskdesk runs on it${rows.length > 1 ? (m.primary ? " · Default: agents use it when they name no computer" : " · Agents use it when they name it") : ""}`}>
                  <div className="mrow-main">
                    <span className={`team-state ${m.online ? "ok" : "wait"}`} />
                    <span className="set-label">{m.host ?? m.name}</span>
                    <span className="badge">{computerName(m.platform ?? "mac")}</span>
                    <span className={`badge ${m.online ? "ok" : ""}`}>{m.online ? "Connected" : "Offline"}</span>
                    {rows.length > 1 && m.primary && <span className="badge">Default</span>}
                    {m.online && m.since && <span className="mrow-usage">since {ago(m.since)}</span>}
                    <RowMenu
                      label="Computer"
                      items={[
                        ...(rows.length > 1 && !m.primary ? [{ label: "Make default", run: () => void act(() => api.macPrimary(m.id), {}) }] : []),
                        { label: "Forget this computer", danger: true, confirm: "Click again to forget", run: () => void act(() => api.macUnpair(m.id), { unpaired: m.id }) },
                      ]}
                    />
                  </div>
                </div>
              ))}
              <label className="mrow set-row" data-tip="Commands of your agents (shell syntax and file writes too), named actions and moves of a task to your computer run at once, without a card. Offline, they wait for the computer · A">
                <span className="set-label">
                  Run on my {cw} without asking <kbd>A</kbd>
                </span>
                <input type="checkbox" role="switch" className="switch" checked={auto.on} onChange={(e) => setAuto(e.target.checked)} />
              </label>
              {rows.some((m) => (m.platform ?? "mac") !== "windows") && <UseMacRow cw={cw} />}
              {rows.some((m) => m.online) && <ClosingRow cw={cw} />}
              {onImport && rows.length > 0 && (
                <div className="mrow set-row" data-tip={`Connectors and their keys, memory, your rules and git from your ${cw} · I`}>
                  <span className="set-label">
                    Import from your {cw} <kbd>I</kbd>
                  </span>
                  <Button size="sm" onClick={onImport}>
                    Open ›
                  </Button>
                </div>
              )}
              <MacGuard guard={s.guard ?? null} online={s.online} />
              <ChromeBridgeRow online={s.online} />
              <MacLogins />
            </div>

            <div className="mgroup mac-log">
              <button type="button" className={`mgroup-head mac-log-head${logOpen ? " open" : ""}`} aria-expanded={logOpen} onClick={() => setLogOpen((o) => !o)} data-tip={`${logOpen ? "Hide" : "Show"} the commands that ran on your ${cw} · W`}>
                <span className="chev">
                  <I.chevron />
                </span>
                What ran{s.log.length ? ` (${s.log.length})` : ""}
                <span className="mrow-fill" />
                <kbd>W</kbd>
              </button>
              {logOpen && s.log.length === 0 && <div className="mrow muted">Nothing yet.</div>}
              {(!logOpen ? [] : allLog ? s.log : s.log.slice(0, 15)).map((e, i) => (
                <div className="mrow" key={e.at + ":" + i} data-tip={`${e.mac ? `${e.mac} · ` : ""}${e.taskTitle ? `${e.taskTitle} · ` : ""}approved by ${e.approvedBy} · ${Math.round(e.ms / 100) / 10} s${e.secret ? " · output not kept" : ""}`}>
                  <div className="mrow-main">
                    <span className={`team-state ${e.exitCode === 0 ? "ok" : "bad"}`} />
                    <code className="mrow-name mono">{e.command}</code>
                    <span className="mrow-fill" />
                    <span className="mrow-usage">
                      {e.exitCode === null ? (e.error ?? "did not run") : `exit ${e.exitCode}`} · {ago(e.at)}
                    </span>
                  </div>
                </div>
              ))}
              {logOpen && !allLog && s.log.length > 15 && (
                <button type="button" className="mrow team-more" onClick={() => setAllLog(true)}>
                  Show all {s.log.length}
                </button>
              )}
            </div>
          </>
        )}
        <div className="dialog-bar">
          <span style={{ flex: 1 }} />
          <CloseButton onClose={onClose} />
        </div>
    </Surface>
  );
}

/** What "I'm closing my computer" says it did. */
export const closingText = (r: { moving: number; working: number }, cw: string) =>
  r.moving === 0 ? `No task runs on your ${cw}: close it whenever you like.` : `Moving ${r.moving === 1 ? "1 task" : `${r.moving} tasks`} to this server${r.working ? `: ${r.working === 1 ? "the working one finishes its step" : `the ${r.working} working ones finish their step`}, pushes and goes on here (up to a minute)` : ""}.`;

/** "I'm closing my computer" (server/closing.ts): every task there moves to this server. C. */
function ClosingRow({ cw }: { cw: string }) {
  const [note, setNote] = useState<string | null>(null);
  const close = useCallback(() => {
    setNote("Moving…");
    api
      .macClosing()
      .then((r) => setNote(closingText(r, cw)))
      .catch((e) => setNote((e as Error).message));
  }, [cw]);
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || isTyping(e) || e.key.toLowerCase() !== "c") return;
      e.preventDefault();
      close();
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [close]);
  return (
    <div className="mrow set-row" data-tip={`Every task on your ${cw} finishes its current step, pushes its work to its branch and goes on on this server. No new tasks go there until it connects again · C`}>
      <span className="set-label">
        {note ?? `Closing your ${cw}? Move its tasks here first`} <kbd>C</kbd>
      </span>
      <button type="button" className="btn sm" onClick={close}>
        I'm closing my {cw}
      </button>
    </div>
  );
}

export const USE_MAC: [UseMac, string, string][] = [
  ["off", "Off", "New tasks always start on this server"],
  ["busy", "When the server is busy", "A new task or a message to an idle task goes to your computer while the server is busy (CPU over 80 % for 5 min, under 20 % of its memory free) and your computer has room (its CPU and memory under 80 %, fewer than 3 tasks there)"],
  ["prefer", "Prefer my computer", "New tasks and messages to idle tasks go to your computer whenever it has room"],
];

/** "Use my computer" (server/placement.ts): when new turns go to the paired computer. U steps through the choices. */
function UseMacRow({ cw }: { cw: string }) {
  const [mode, setMode] = useState<UseMac | null>(null);
  useEffect(() => {
    void api.settings().then((v) => setMode(v.useMac ?? "off")).catch(() => setMode("off"));
  }, []);
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const pick = useCallback((m: UseMac) => {
    const was = modeRef.current;
    if (was && was !== m)
      record(`Use my computer: ${m}`, () => {
        setMode(was);
        return api.saveSettings({ useMac: was });
      });
    setMode(m);
    void api.saveSettings({ useMac: m }).catch(() => {});
  }, []);
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || isTyping(e) || e.key.toLowerCase() !== "u" || !mode) return;
      e.preventDefault();
      pick(USE_MAC[(USE_MAC.findIndex(([m]) => m === mode) + 1) % USE_MAC.length][0]);
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [mode, pick]);
  const tip = USE_MAC.find(([m]) => m === mode)?.[2] ?? "";
  return (
    <div className="mrow set-row" data-tip={`${tip}. Bots, workflows, browser work and folders with work that is not pushed stay on this server · U`}>
      <span className="set-label">
        Use my {cw} for tasks <kbd>U</kbd>
      </span>
      <span className="seg" role="radiogroup" aria-label={`Use my ${cw} for tasks`}>
        {USE_MAC.map(([m, label]) => (
          <button type="button" key={m} role="radio" aria-checked={mode === m} className={mode === m ? "on" : ""} onClick={() => pick(m)}>
            {label}
          </button>
        ))}
      </span>
    </div>
  );
}
