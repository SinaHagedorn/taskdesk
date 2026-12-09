// The Inbox page (docs/inbox.md), like Superhuman: one list of every conversation from every channel (#/inbox, G I);
// a row opens the whole thread in the middle, with its draft under it, next to that conversation's own session (App.tsx
// puts its chat on the right). Taskdesk reads the channels itself (server/inboxsync.ts), no agent fills the list. Keys: J/K move, ↵ opens, E done, H snooze, Esc back; in a thread ↵ sends the draft,
// R edits it, A asks the agent about the thread, J/K the next and previous thread. The rules are in inbox-rules.ts.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, type InboxAuto, type ProviderStatus } from "./api.ts";
import { I } from "./icons.tsx";
import { Select, Notice } from "./ui.tsx";
import { ago, Md } from "./md.tsx";
import {
  avatarHue,
  channelBadge,
  channelLogo,
  channelName,
  initials,
  GROUPS,
  lastAt,
  neighbour,
  snoozeChoices,
  sourceName,
  STYLE_SECTIONS,
  readable,
  threadOrder,
  viewThreads,
  sourceCounts,
  focusDm,
  foldThread,
  isSlackDm,
  slackDmTarget,
  type InboxData,
  type InboxMessage,
  type InboxSource,
  type InboxThread,
  type InboxView,
} from "./inbox-rules.ts";
import { isTyping } from "./typing.ts";
import { quote, recordCant, undoable } from "./undo.ts";


/** "sonnet" → "Sonnet"; full model ids stay as they are. */
const niceModel = (m: string) => (/^[a-z]+$/.test(m) ? m[0].toUpperCase() + m.slice(1) : m);

export type InboxState = { sources: InboxSource[]; threads: (InboxThread & { count?: number })[]; auto?: InboxAuto; rules?: string };

const LEVELS = ["Read only", "Drafts", "Sends routine replies", "Sends replies"];
const ADD_CHANNELS = ["email", "slack", "telegram", "whatsapp", "linkedin", "discord", "teams", "sms"];

/** A channel's logo on a small white tile (the brand's own mark), or its letter when the brand is not known. */
export function Badge({ channel, connector, account, small }: { channel: string; connector?: string; account?: string; small?: boolean }) {
  const logo = channelLogo(channel, connector, account);
  if (logo)
    return (
      <span className={`ib-ch logo${small ? " small" : ""}`} title={channelName(channel)} aria-hidden>
        <img src={`/channels/${logo}.svg`} alt="" draggable={false} />
      </span>
    );
  const b = channelBadge(channel);
  return (
    <span className={`ib-ch ib-ch-${b.key}${small ? " small" : ""}`} title={channelName(channel)} aria-hidden>
      {b.letter}
    </span>
  );
}
const SrcBadge = ({ s, small }: { s?: InboxSource; small?: boolean }) => <Badge channel={s?.channel ?? "other"} connector={s?.connector} account={s?.account} small={small} />;

/** A person's round avatar with their initials; the channel's logo sits on its corner. */
function Avatar({ name, me, s }: { name: string; me?: boolean; s?: InboxSource }) {
  const hue = avatarHue(name);
  return (
    <span className={`ib-av${me ? " me" : ""}`} style={me ? undefined : { background: `hsl(${hue} 42% 46%)` }} aria-hidden>
      {me ? "You" : initials(name)}
      {s && <SrcBadge s={s} small />}
    </span>
  );
}

const time = (ts: number, now: number) => {
  const d = new Date(ts);
  const n = new Date(now);
  if (d.toDateString() === n.toDateString()) return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  if (now - ts < 6 * 86400e3) return d.toLocaleDateString([], { weekday: "short" });
  return d.toLocaleDateString([], { day: "numeric", month: "short" });
};

/** Inside a thread: the day and always the clock time. */
const timeFull = (ts: number, now: number) => {
  const d = new Date(ts);
  const clock = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const t = time(ts, now);
  return new Date(now).toDateString() === d.toDateString() ? clock : `${t}, ${clock}`;
};

const STATE_TAG: Record<string, { cls: string; label: string }> = {
  needs: { cls: "need", label: "Needs you" },
  draft: { cls: "draft", label: "Draft" },
  handled: { cls: "auto", label: "Handled" },
  fyi: { cls: "fyi", label: "FYI" },
  done: { cls: "fyi", label: "Done" },
};

/** The row's one pill: what is going on now (researching, sending, failed), else the state. In the Inbox the group header
 *  already says Needs you / Drafts ready / Handled / FYI, so only a pill that adds something shows there. */
function rowTag(t: InboxThread, view: string) {
  if (t.researching && !t.draft) return <span className="ib-tag work">Researching</span>;
  if (t.draft?.state === "sending") return <span className="ib-tag draft">Sending…</span>;
  if (t.draft?.state === "failed") return <span className="ib-tag urg">Not sent</span>;
  if (t.waits && !t.draft && view !== "inbox") return <span className="ib-tag need">Needs you</span>;
  if (view === "inbox") return t.draft && t.state !== "draft" ? <span className="ib-tag draft">Draft ready</span> : null;
  const tag = STATE_TAG[t.state];
  return tag ? <span className={`ib-tag ${tag.cls}`}>{t.state === "draft" ? "Draft ready" : tag.label}</span> : null;
}

/** The row's gray text: what the agent is doing or needs, else its summary, else the newest message. */
const rowLine = (t: InboxThread, last?: InboxMessage) =>
  t.researching && !t.draft ? t.summary || "Its agent reads the conversation…" : t.waits && !t.draft ? t.waits : readable(t.summary || last?.text || "").replace(/\s+/g, " ").slice(0, 200);

const typing = () => isTyping();

/** Puts text into the agent's reply box (Chat.tsx listens) and focuses it. */
export function askAgent(agent: string, text: string) {
  window.dispatchEvent(new CustomEvent("taskdesk:draft", { detail: { taskId: agent, text } }));
}

export const who = (t: Pick<InboxThread, "people" | "messages">) => t.people.join(", ") || t.messages.at(-1)?.from || "Unknown";

/** The thread's own session: the one it has, else a new one (made by the service). */
async function sessionOf(t: Pick<InboxThread, "id" | "task">): Promise<string> {
  return t.task ?? (await api.inboxSession(t.id)).task;
}

type Flash = (m: string, opts?: { undo?: boolean }) => void;
/** Done and snooze are steps of the app's one undo history (undo.ts): Z puts the conversation back as it was, in the
 *  Inbox and in the mailbox (the same edit mirrors it), and goes back to it like Superhuman and a task's Archive:
 *  `back` opens it again (thread view) or puts the cursor on its row (list). Without a step, Z took back the action
 *  before it. */
function putAway(t: InboxThread, what: string, fields: Parameters<typeof api.inboxEditThread>[1], back?: () => void) {
  const before = { state: t.state, unread: t.unread, snoozeUntil: t.snoozeUntil ?? null };
  return undoable(`${what} ${quote(t.subject || who(t))}`, () => api.inboxEditThread(t.id, fields), () => (back?.(), api.inboxEditThread(t.id, before)));
}

/** A new channel: Z removes it again (only one this action made; one that was there already stays). */
function addSource(what: string, fields: Parameters<typeof api.inboxAddSource>[0]) {
  return undoable(what, () => api.inboxAddSource(fields), (r) => (r.created ? api.inboxRemoveSource(r.source.id) : undefined));
}
/** An action that has gone out (to an agent, to a channel): Z says so instead of taking back the step before it. */
const cant = (what: string, why: string) => void recordCant(what, why);

export const threadRef = (t: Pick<InboxThread, "id" | "subject" | "people">) => `[Inbox thread ${t.id}: ${t.subject || t.people.join(", ") || "conversation"}] `;

// ---------------- The list ----------------

function readKept<T>(key: string, initial: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw == null ? initial : (JSON.parse(raw) as T);
  } catch {
    return initial;
  }
}

/** State kept on this device across the list's unmount (opening a thread) and reloads. */
function useKept<T>(key: string, initial: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => readKept(key, initial));
  const set = useCallback(
    (x: T) => {
      setV(x);
      try {
        localStorage.setItem(key, JSON.stringify(x));
      } catch {}
    },
    [key],
  );
  return [v, set];
}

export function InboxList(props: {
  data: InboxState | null;
  now: number;
  onOpen: (id: string) => void;
  flash: Flash;
}) {
  const { data, now, flash } = props;
  // The view and the channel filter survive opening a conversation and coming back (this device, `kept`).
  const [view, setView] = useKept<InboxView | "channels">("inbox:view", "inbox");
  const [source, setSource] = useKept<string | null>("inbox:source", null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [snoozing, setSnoozing] = useState<string | null>(null);
  const threads = data?.threads ?? [];
  const sources = data?.sources ?? [];
  // A channel that was removed since falls back to All.
  const src = source && sources.some((s) => s.id === source) ? source : null;
  // Done and snooze act at once, like Superhuman: the row slides out and folds up (`leaving`, ~200 ms, styles.css
  // `.ib-row-wrap.leaving`), then stays hidden (`gone`) until the server's list no longer has it in this view; the
  // cursor is on the next row from the first frame. A failed call brings the row back.
  const [leaving, setLeaving] = useState<ReadonlySet<string>>(new Set());
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const shownAll = useMemo(() => (view === "channels" ? [] : viewThreads(threads, view, now, src)), [threads, view, now, src]);
  useEffect(() => {
    // The server caught up: forget hidden rows it no longer lists here (a thread that comes back shows again).
    setGone((g) => {
      if (!g.size) return g;
      const ids = new Set(shownAll.map((t) => t.id));
      const next = new Set([...g].filter((id) => ids.has(id)));
      return next.size === g.size ? g : next;
    });
  }, [shownAll]);
  const list = useMemo(() => shownAll.filter((t) => !gone.has(t.id)), [shownAll, gone]);
  // Keys and the cursor skip rows on their way out.
  const live = useMemo(() => list.filter((t) => !leaving.has(t.id)), [list, leaving]);
  const byId = useMemo(() => new Map(sources.map((s) => [s.id, s])), [sources]);
  const cur = live.find((t) => t.id === cursor) ?? live[0];

  const away = useCallback(
    (t: InboxThread, ok: string, fields: Parameters<typeof api.inboxEditThread>[1]) => {
      // Z brings the row back at once, also before the server's list caught up.
      const back = () => {
        setGone((g) => {
          const n = new Set(g);
          n.delete(t.id);
          return n;
        });
        setCursor(t.id);
      };
      const call = () => putAway(t, ok, fields, back);
      setCursor(neighbour(live, t.id));
      setLeaving((l) => new Set(l).add(t.id));
      const ms = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? 0 : 200;
      window.setTimeout(() => {
        setGone((g) => new Set(g).add(t.id));
        setLeaving((l) => {
          const n = new Set(l);
          n.delete(t.id);
          return n;
        });
      }, ms);
      call().then(
        () => flash(ok, { undo: true }),
        (e: Error) => {
          setGone((g) => {
            const n = new Set(g);
            n.delete(t.id);
            return n;
          });
          flash(e.message);
        },
      );
    },
    [live, flash],
  );
  const done = useCallback(
    (t: InboxThread) =>
      away(t, t.state === "done" ? "Back in the Inbox" : "Done", { state: t.state === "done" ? "needs" : "done", unread: false }),
    [away],
  );
  const snooze = useCallback(
    (t: InboxThread, until: number, label: string) => {
      setSnoozing(null);
      away(t, `Snoozed: ${label.toLowerCase()}`, { snoozeUntil: until });
    },
    [away],
  );

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (typing() || e.metaKey || e.ctrlKey || e.altKey || document.querySelector(".scrim")) return;
      const take = () => {
        e.preventDefault();
        e.stopPropagation();
      };
      const k = e.key;
      if (snoozing) {
        const t = list.find((x) => x.id === snoozing);
        const n = Number(k);
        const c = snoozeChoices(Date.now());
        if (t && n >= 1 && n <= c.length) return take(), snooze(t, c[n - 1].until, c[n - 1].label);
        if (k === "Escape") return take(), setSnoozing(null);
        return;
      }
      if (k === "Escape" && view !== "inbox") return take(), setView("inbox");
      if (view === "channels") return;
      const i = cur ? live.indexOf(cur) : -1;
      if (k === "j" || k === "ArrowDown") return take(), setCursor(live[Math.min(live.length - 1, i + 1)]?.id ?? null);
      if (k === "k" || k === "ArrowUp") return take(), setCursor(live[Math.max(0, i - 1)]?.id ?? null);
      if (!cur) return;
      if (k === "Enter" || k === "o") return take(), props.onOpen(cur.id);
      if (k === "e") return take(), done(cur);
      if (k === "h") return take(), setSnoozing(cur.id);
    };
    window.addEventListener("keydown", on, true);
    return () => window.removeEventListener("keydown", on, true);
  }, [list, live, cur, view, snoozing, done, snooze, props]);

  const counts = useMemo(() => sourceCounts(threads, now), [threads, now]);

  let lastGroup = "";
  return (
    <div className="ib-page">
      <header className="ib-head">
        <h1>Inbox</h1>
        <nav className="ib-views" role="tablist">
          {(["inbox", "done", "snoozed"] as const).map((v) => (
            <button key={v} type="button" role="tab" aria-selected={view === v} className={view === v ? "on" : ""} onClick={() => setView(v)}>
              {v === "inbox" ? "Inbox" : v === "done" ? "Done" : "Snoozed"}
            </button>
          ))}
        </nav>
        <span className="ib-sp" />
        <button type="button" className={`btn sm ib-chan ${view === "channels" ? "on" : ""}`} aria-label="Channels and style" data-tip="Channels and style" onClick={() => setView(view === "channels" ? "inbox" : "channels")}>
          <I.gear /> <span className="ib-chan-label">Channels and style</span>
        </button>
      </header>
      {view !== "channels" && sources.length > 1 && (
        <div className="ib-filter">
          <button type="button" className={`ib-chip ${!src ? "on" : ""}`} onClick={() => setSource(null)}>
            All
          </button>
          {sources.map((s) => (
            <button key={s.id} type="button" className={`ib-chip ${src === s.id ? "on" : ""}`} onClick={() => setSource(src === s.id ? null : s.id)}>
              <SrcBadge s={s} small /> {s.label || s.account}
              {!!counts.get(s.id) && <span className="ib-n">{counts.get(s.id)}</span>}
            </button>
          ))}
        </div>
      )}
      {!data ? (
        <div className="ib-empty muted">Loading…</div>
      ) : !sources.length ? (
        <SetupCard flash={flash} />
      ) : view === "channels" ? (
        <Channels sources={sources} auto={data.auto} rules={data.rules ?? ""} flash={flash} />
      ) : !list.length ? (
        <div className="ib-empty">
          <div className="ib-empty-ico">{view === "inbox" && sources.length ? <I.check /> : view === "snoozed" ? <I.clock /> : <I.tray />}</div>
          <h2>{view === "inbox" ? (sources.length ? "Inbox zero" : "No channel yet") : view === "done" ? "Nothing done yet" : "Nothing snoozed"}</h2>
          <p className="muted">
            {view !== "inbox"
              ? ""
              : sources.length
                ? "New messages come in here by themselves, every 2 minutes."
                : "Add a channel under Channels and style."}
          </p>
        </div>
      ) : (
        <div className="ib-list" role="listbox" aria-label="Conversations">
          {list.map((t) => {
            const g = view === "inbox" ? GROUPS.find((x) => x.state === t.state)?.label ?? "" : "";
            const head = g && g !== lastGroup ? ((lastGroup = g), g) : null;
            const s = byId.get(t.source);
            const last = t.messages.at(-1);
            return (
              <div key={t.id} className={`ib-row-wrap ${leaving.has(t.id) ? "leaving" : ""}`}>
                {head && <div className="ib-group">{head}</div>}
                <div
                  role="option"
                  aria-selected={cur?.id === t.id}
                  className={`ib-row ${cur?.id === t.id ? "sel" : ""} ${t.unread ? "unread" : ""}`}
                  onClick={() => props.onOpen(t.id)}
                  onMouseMove={() => cur?.id !== t.id && setCursor(t.id)}
                >
                  <SrcBadge s={s} small />
                  <span className="ib-who">{who(t)}</span>
                  <span className="ib-line">
                    {rowTag(t, view)}
                    <span className="ib-subj">{t.subject || (last && readable(last.text).replace(/\s+/g, " ").slice(0, 120)) || "Conversation"}</span>
                    <span className="ib-pv">— {rowLine(t, last)}</span>
                  </span>
                  <span className="ib-time">{view === "snoozed" && t.snoozeUntil ? `until ${time(t.snoozeUntil, now)}` : time(lastAt(t), now)}</span>
                  <span className="ib-acts">
                    <button type="button" className="icon-btn" data-tip={t.state === "done" ? "Back to Inbox · E" : "Done · E"} aria-label="Done" onClick={(e) => (e.stopPropagation(), done(t))}>
                      <I.check />
                    </button>
                    <button type="button" className="icon-btn" data-tip="Snooze · H" aria-label="Snooze" onClick={(e) => (e.stopPropagation(), setSnoozing(t.id))}>
                      <I.clock />
                    </button>
                  </span>
                </div>
                {snoozing === t.id && <SnoozeMenu onPick={(until, label) => snooze(t, until, label)} onClose={() => setSnoozing(null)} />}
              </div>
            );
          })}
        </div>
      )}
      <footer className="ib-keys muted">
        <span><kbd>J</kbd><kbd>K</kbd> move</span>
        <span><kbd>↵</kbd> open</span>
        <span><kbd>E</kbd> done</span>
        <span><kbd>H</kbd> snooze</span>
        <span><kbd>Esc</kbd> back</span>
      </footer>
    </div>
  );
}

function SnoozeMenu({ onPick, onClose }: { onPick: (until: number, label: string) => void; onClose: () => void }) {
  const choices = snoozeChoices(Date.now());
  return (
    <div className="ib-snooze" role="menu">
      {choices.map((c, i) => (
        <button key={c.label} type="button" role="menuitem" onClick={() => onPick(c.until, c.label)}>
          <kbd>{i + 1}</kbd> {c.label}
        </button>
      ))}
      <button type="button" className="ghost" onClick={onClose}>
        Cancel <kbd>Esc</kbd>
      </button>
    </div>
  );
}

type Offer = Awaited<ReturnType<typeof api.inboxConnectors>>["connectors"][number];

/** The person's Gmail and Slack connectors not added yet, one click each (GET /api/inbox/connectors). */
function useOffers(): [Offer[] | null, () => void] {
  const [offers, setOffers] = useState<Offer[] | null>(null);
  const load = useCallback(() => {
    api.inboxConnectors().then(
      (r) => setOffers(r.connectors),
      () => setOffers([]),
    );
  }, []);
  useEffect(load, [load]);
  return [offers, load];
}

/** One click adds a connector as a channel: Taskdesk reads it at once and every 2 minutes after. */
function Offers({ offers, reload, flash }: { offers: Offer[] | null; reload: () => void; flash: Flash }) {
  const [busy, setBusy] = useState<string | null>(null);
  if (!offers) return <p className="muted">Looking at your connectors…</p>;
  const add = (o: Offer) => {
    setBusy(o.connector);
    addSource(`Added the channel ${quote(o.label)}`, { channel: o.channel, account: o.account, label: o.label, connector: o.connector }).then(
      (r) => (reload(), flash(r.created ? "Added. Its messages come in now." : "That channel is there already.", { undo: r.created })),
      (e: Error) => flash(e.message),
    ).finally(() => setBusy(null));
  };
  return (
    <>
      {offers.length > 0 && (
        <div className="ib-offers">
          {offers.map((o) => (
            <button key={`${o.connector}|${o.account}`} type="button" className="btn" disabled={busy === o.connector} onClick={() => add(o)}>
              <Badge channel={o.channel} connector={o.connector} account={o.account} small /> {o.label}
              {o.account !== o.label && <span className="muted">{o.account}</span>}
            </button>
          ))}
        </div>
      )}
      <p className="muted">
        {offers.length ? "Another account?" : "No Gmail or Slack connector to add."} Connect Gmail or Slack under Connectors (<kbd>⇧M</kbd>); it shows here then.
      </p>
      <p className="muted">
        These are your own accounts. To write with your personal assistant itself (its own WhatsApp, Telegram, Slack, Discord or mailbox), see <a href="#/settings/whatsapp">Settings › Personal assistant</a>.
      </p>
    </>
  );
}

function SetupCard({ flash }: { flash: Flash }) {
  const [offers, reload] = useOffers();
  return (
    <div className="ib-setup">
      <h2>Set up your Inbox</h2>
      <p className="muted">
        Add your mail and Slack. Taskdesk reads them every 2 minutes and keeps each conversation here with its whole thread. Every new message gets its own agent, which writes a reply draft in
        your style for that channel. You read, edit and press Send.
      </p>
      <Offers offers={offers} reload={reload} flash={flash} />
    </div>
  );
}

/** When Taskdesk last read a channel, or why it could not. */
function SyncLine({ s }: { s: InboxSource }) {
  const y = s.sync;
  if (!s.connector || !["email", "slack"].includes(s.channel)) return <span className="muted">Not read by Taskdesk (no Gmail or Slack connector)</span>;
  if (!y?.at) return <span className="muted">Not read yet</span>;
  if (y.ok) return <span className="muted">Read {ago(y.at)} ago</span>;
  return <span className="ib-sync-err">{y.unsupported ? "Taskdesk cannot read this connector" : `Could not read: ${y.error ?? "failed"}`} · {ago(y.at)} ago</span>;
}

// ---------------- Channels and their writing style ----------------

/** Drafts on their own: on or off, and the model they run on (default: the cheaper model of your provider). */
function DraftSettings({ auto, flash }: { auto?: InboxAuto; flash: Flash }) {
  const [providers, setProviders] = useState<ProviderStatus[]>([]);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (open && !providers.length) api.providers().then((r) => setProviders(r.providers), () => {});
  }, [open, providers.length]);
  const on = auto?.on !== false;
  const r = auto?.resolved;
  const prov = providers.find((p) => p.id === (auto?.provider ?? r?.provider));
  const set = (f: { on?: boolean; provider?: string; model?: string }) => {
    const before = { on, provider: auto?.provider ?? "", model: auto?.model ?? "" };
    const what = f.on !== undefined ? `Turned drafts on their own ${f.on ? "on" : "off"}` : "Changed the drafts' model";
    return undoable(what, () => api.inboxSetAuto(f), () => api.inboxSetAuto(before)).catch((e: Error) => flash(e.message));
  };
  return (
    <section className="ib-src ib-auto">
      <div className="ib-src-head">
        <span className="ib-auto-ico" aria-hidden>
          ✦
        </span>
        <div className="ib-src-name">
          <b>Drafts on their own</b>
          <span className="muted">
            {on
              ? `Every new message gets its own agent: it researches it and writes a draft, or says what it needs. Runs on ${r ? `${niceModel(r.model)}${auto?.model ? "" : " (the cheaper model)"}` : "the cheaper model"}.`
              : "Off: an agent works on a conversation only when you ask (Draft it for me)."}
          </span>
        </div>
        <span className="ib-sp" />
        <button type="button" className="btn sm ghost" onClick={() => setOpen((x) => !x)}>
          {open ? "Close" : "Model"}
        </button>
        <button type="button" role="switch" aria-checked={on} className={`ib-switch ${on ? "on" : ""}`} onClick={() => set({ on: !on })} aria-label="Drafts on their own">
          <i />
        </button>
      </div>
      {open && (
        <div className="row ib-auto-model">
          <select value={auto?.provider ?? ""} onChange={(e) => set({ provider: e.target.value })} aria-label="Provider">
            <option value="">Your default provider</option>
            {providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select value={auto?.model ?? ""} onChange={(e) => set({ model: e.target.value })} aria-label="Model">
            <option value="">Cheaper model{r ? ` (${r.model})` : ""}</option>
            {(prov?.models ?? []).map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </div>
      )}
    </section>
  );
}

/** The person's sorting rules: what needs them, what is only to know, what goes to the archive. Every conversation's
 *  agent sorts by them (and its memory); `done` archives in the channel. */
function SortRules({ rules, flash }: { rules: string; flash: Flash }) {
  const [text, setText] = useState(rules);
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (!editing) setText(rules);
  }, [rules, editing]);
  const save = () =>
    undoable("Saved the sorting rules", () => api.inboxSetRules(text), () => api.inboxSetRules(rules)).then(
      () => (setEditing(false), flash("Sorting rules saved", { undo: true })),
      (e: Error) => flash(e.message),
    );
  return (
    <section className="ib-src ib-rules">
      <div className="ib-src-head">
        <span className="ib-auto-ico" aria-hidden>
          <I.tray />
        </span>
        <div className="ib-src-name">
          <b>Sorting rules</b>
          <span className="muted">
            {rules.trim()
              ? "Every conversation's agent sorts by these and by what it learned: Needs you, Draft ready, Handled, FYI, or Done (archived in Gmail)."
              : "None yet: the agents sort by their own judgement. Write what needs you, what is only to know and what goes to the archive."}
          </span>
        </div>
        <span className="ib-sp" />
        {!editing && (
          <button type="button" className="btn sm" onClick={() => setEditing(true)}>
            {rules.trim() ? "Edit" : "Write rules"}
          </button>
        )}
      </div>
      {editing ? (
        <div className="ib-style-edit">
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={16} placeholder={"## Keep\n- A real person writes and waits for an answer\n\n## Archive\n- Newsletters, receipts, sign-in codes"} />
          <div className="row">
            <button type="button" className="btn primary sm" onClick={save}>
              Save
            </button>
            <button type="button" className="btn sm ghost" onClick={() => (setEditing(false), setText(rules))}>
              Cancel
            </button>
          </div>
        </div>
      ) : rules.trim() ? (
        <details className="ib-style-text">
          <summary>Show the rules</summary>
          <Md className="ib-profile" text={rules} />
        </details>
      ) : null}
    </section>
  );
}

function Channels({ sources, auto, rules, flash }: { sources: InboxSource[]; auto?: InboxAuto; rules: string; flash: Flash }) {
  const [adding, setAdding] = useState({ channel: "email", account: "", connector: "" });
  const [editing, setEditing] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [removing, setRemoving] = useState<string | null>(null);
  const [offers, reload] = useOffers();
  const [syncing, setSyncing] = useState(false);
  const syncNow = () => {
    setSyncing(true);
    api.inboxSync().then(
      () => flash("Read every channel"),
      (e: Error) => flash(e.message),
    ).finally(() => setSyncing(false));
  };
  const add = () => {
    if (!adding.account.trim()) return flash("Name the account: the address, workspace or number.");
    const account = adding.account.trim();
    addSource(`Added the channel ${quote(account)}`, { channel: adding.channel, account, connector: adding.connector.trim() || undefined }).then(
      (r) => {
        setAdding({ ...adding, account: "", connector: "" });
        flash(r.created ? (r.studying ? "Added. The agent studies your writing style there now." : "Added.") : "That channel is there already.", { undo: r.created });
      },
      (e: Error) => flash(e.message),
    );
  };
  return (
    <div className="ib-channels">
      <p className="muted ib-lead">
        Each channel has its own writing style: people write differently in mail and in Slack. When a channel is added, the agent reads your own sent messages there and writes a profile; every draft
        for that channel follows it. Read it, change it, or let the agent study again.
      </p>
      <Notice tone="info" as="p" className="pa-note">
        <b>Your own accounts.</b> Here agents read your mail and Slack and write drafts for you. The personal assistant's own channels, where you write with it (WhatsApp, Telegram, Slack, Discord,
        Email), are in <a href="#/settings/whatsapp">Settings › Personal assistant</a>.
      </Notice>
      <DraftSettings auto={auto} flash={flash} />
      <SortRules rules={rules} flash={flash} />
      <div className="row ib-sync-row">
        <span className="muted">Taskdesk reads your mail and Slack every 2 minutes, with each connector's own sign-in.</span>
        <span className="ib-sp" />
        <button type="button" className="btn sm" disabled={syncing} onClick={syncNow} title="Read every channel now">
          <I.refresh /> {syncing ? "Reading…" : "Sync now"}
        </button>
      </div>
      {sources.map((s) => (
        <section key={s.id} className="ib-src">
          <div className="ib-src-head">
            <SrcBadge s={s} />
            <div className="ib-src-name">
              <b>{s.label || `${channelName(s.channel)}`}</b>
              <span className="muted">
                {s.account}
                {s.connector ? ` · ${s.connector}` : ""}
              </span>
              <SyncLine s={s} />
            </div>
            <span className="ib-sp" />
            <Select
              className="ib-level"
              tip="What the agent may do in this channel"
              ariaLabel="Level"
              value={String(s.level)}
              onChange={(v) =>
                undoable(`Set ${quote(s.label || s.account)} to level ${v}`, () => api.inboxEditSource(s.id, { level: Number(v) }), () => api.inboxEditSource(s.id, { level: s.level })).catch(
                  (er: Error) => flash(er.message),
                )
              }
              options={LEVELS.map((l, i) => ({ value: String(i), label: `${i} · ${l}` }))}
            />
            <button
              type="button"
              className={`btn sm ${removing === s.id ? "danger" : "ghost"}`}
              onClick={() => {
                if (removing !== s.id) return setRemoving(s.id);
                setRemoving(null);
                api.inboxRemoveSource(s.id).then(
                  () => flash("Channel removed with its threads"),
                  (e: Error) => flash(e.message),
                );
              }}
              onBlur={() => setRemoving(null)}
            >
              {removing === s.id ? "Click again to remove" : "Remove"}
            </button>
          </div>
          <div className="ib-style">
            <div className="ib-style-head">
              <span className={`ib-tag ${s.styleState === "ready" ? "auto" : s.styleState === "failed" ? "urg" : s.styleState === "studying" ? "draft" : "need"}`}>
                {s.styleState === "ready" ? "Style ready" : s.styleState === "studying" ? "Studying your style…" : s.styleState === "failed" ? "Could not study" : "Style not studied"}
              </span>
              {s.style && (
                <span className="muted">
                  {s.style.by === "person" ? "edited by you" : `from ${s.style.samples} of your messages`} · {ago(s.style.at)}
                </span>
              )}
              {s.styleError && <span className="muted">{s.styleError}</span>}
              <span className="ib-sp" />
              {s.style && editing !== s.id && (
                <button type="button" className="btn sm ghost" onClick={() => (setEditing(s.id), setText(s.style?.text ?? ""))}>
                  <I.pencil /> Edit
                </button>
              )}
              <button
                type="button"
                className="btn sm"
                disabled={s.styleState === "studying"}
                onClick={() =>
                  api.inboxStudyStyle(s.id).then(
                    () => flash("The agent studies your writing style now."),
                    (e: Error) => flash(e.message),
                  )
                }
              >
                <I.refresh /> {s.style ? "Study again" : "Study my style"}
              </button>
            </div>
            {editing === s.id ? (
              <div className="ib-style-edit">
                <textarea value={text} onChange={(e) => setText(e.target.value)} rows={14} autoFocus />
                <div className="row">
                  <button
                    type="button"
                    className="btn primary sm"
                    onClick={() =>
                      undoable(`Edited the style of ${quote(s.label || s.account)}`, () => api.inboxEditSource(s.id, { style: text }), () =>
                        api.inboxEditSource(s.id, { style: s.style?.text ?? "" }),
                      ).then(
                        () => (setEditing(null), flash("Style saved", { undo: true })),
                        (e: Error) => flash(e.message),
                      )
                    }
                  >
                    Save
                  </button>
                  <button type="button" className="btn sm ghost" onClick={() => setEditing(null)}>
                    Cancel
                  </button>
                </div>
              </div>
            ) : s.style ? (
              <details className="ib-style-text">
                <summary>Show the profile</summary>
                <Md className="ib-profile" text={s.style.text} />
              </details>
            ) : (
              <p className="muted ib-style-what">The profile covers: {STYLE_SECTIONS.map((x) => x.split(" (")[0].toLowerCase().replace("the person uses", "you use")).join(", ")}.</p>
            )}
          </div>
        </section>
      ))}
      <section className="ib-src ib-add">
        <b>Add a channel</b>
        <Offers offers={offers} reload={reload} flash={flash} />
        <details>
          <summary className="muted">Another channel by hand</summary>
        <div className="row">
          <Select value={adding.channel} onChange={(v) => setAdding({ ...adding, channel: v })} ariaLabel="Channel" options={ADD_CHANNELS.map((c) => ({ value: c, label: channelName(c) }))} />
          <input placeholder="Account (address, workspace, number)" value={adding.account} onChange={(e) => setAdding({ ...adding, account: e.target.value })} onKeyDown={(e) => e.key === "Enter" && add()} />
          <input placeholder="Connector (optional)" value={adding.connector} onChange={(e) => setAdding({ ...adding, connector: e.target.value })} onKeyDown={(e) => e.key === "Enter" && add()} />
          <button type="button" className="btn primary sm" onClick={add}>
            Add
          </button>
        </div>
        <p className="muted">Taskdesk reads only Gmail and Slack by itself; a channel added here gets its threads from an agent or your own script through POST /api/inbox/threads.</p>
        </details>
      </section>
    </div>
  );
}

// ---------------- One thread ----------------

export function InboxThreadPane(props: {
  id: string;
  data: InboxState;
  now: number;
  onBack: () => void;
  onOpen: (id: string) => void;
  flash: Flash;
  /** Opened from the task list (not the Inbox): J/K, E and Esc stay the list's keys, for the session. */
  inList?: boolean;
  /** Its session has an open question card (shown in its chat on the right). */
  asking?: boolean;
}) {
  const { id, data, now, flash } = props;
  const brief = data.threads.find((t) => t.id === id);
  const [full, setFull] = useState<InboxThread | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [dirty, setDirty] = useState(false);
  const [snoozing, setSnoozing] = useState(false);
  const [posting, setPosting] = useState(false);
  // Messages the person clicked open (folded ones), per thread.
  const [opened, setOpened] = useState<Set<string>>(new Set());
  const [unfold, setUnfold] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  // J/K and the next conversation after Done or Send stay in the view and channel picked in the list.
  const list = useMemo(() => {
    const k = readKept<InboxView | "channels">("inbox:view", "inbox");
    const s = readKept<string | null>("inbox:source", null);
    return viewThreads(data.threads, k === "channels" ? "inbox" : k, now, s && data.sources.some((x) => x.id === s) ? s : null);
  }, [data.threads, data.sources, now]);
  const source = data.sources.find((s) => s.id === (full ?? brief)?.source);

  useEffect(() => {
    setDirty(false);
    setFull(null);
    setError(null);
    setOpened(new Set());
    setUnfold(false);
  }, [id]);
  // The agent's reply box focuses itself when its chat opens; in the Inbox the keys belong to the thread first
  // (J/K, E, H, ⌘↵). A click into the agent's box still types there.
  useEffect(() => {
    const free = () => {
      const a = document.activeElement as HTMLElement | null;
      if (a?.closest(".ib-agent")) a.blur();
    };
    const ts = [0, 150, 500].map((ms) => window.setTimeout(free, ms));
    return () => ts.forEach((x) => window.clearTimeout(x));
  }, [id]);
  // Read the whole thread when it opens and whenever it changed.
  useEffect(() => {
    let live = true;
    api.inboxThread(id).then(
      (t) => live && setFull(t),
      (e: Error) => live && setError(e.message),
    );
    return () => {
      live = false;
    };
  }, [id, brief?.updatedAt]);
  useEffect(() => {
    if (!dirty) setDraft(full?.draft?.text ?? "");
  }, [full?.draft?.text, full?.draft?.at, dirty]);
  // Opening marks it read.
  useEffect(() => {
    if (brief?.unread) void api.inboxEditThread(id, { unread: false }).catch(() => {});
  }, [id, brief?.unread]);
  // Like Slack: a conversation opens at its newest message (and the draft below it), also once a late draft or a
  // new message changes the height. The list scrolls itself, never the page around it.
  useEffect(() => {
    if (!full) return;
    const down = () => {
      const el = bottom.current?.closest(".ib-msgs");
      if (el) el.scrollTop = el.scrollHeight;
    };
    down();
    const f = requestAnimationFrame(down);
    return () => cancelAnimationFrame(f);
  }, [full?.id, full?.messages.length, !!full?.draft]);

  const t = full ?? (brief as InboxThread | undefined);
  const goNext = useCallback(() => {
    const n = neighbour(list, id);
    if (n && n !== id) props.onOpen(n);
    else props.onBack();
  }, [list, id, props]);
  // Z after Done or snooze comes back to this conversation, wherever the person went since (props.onOpen is App's go).
  const onOpen = props.onOpen;
  const reopen = useCallback((tid: string) => () => onOpen(tid), [onOpen]);
  const sendIt = useCallback(() => {
    if (!t) return;
    const text = draft.trim();
    if (!text) return flash("Nothing to send: write a reply or ask the agent for a draft.");
    setDirty(false);
    setPosting(true);
    const via = source ? channelName(source.channel) : "the channel";
    api.inboxSend(t.id, text).then(
      (r) => {
        setPosting(false);
        // Gmail and Slack answer with the result at once; other channels hand it to the agent ("sending").
        if (r?.draft?.state === "failed") return flash(`Not sent: ${r.draft.error ?? "failed"}`);
        flash(r?.draft?.state === "sending" ? `Sending via ${via}…` : `Sent via ${via}`);
        goNext();
      },
      (e: Error) => (setPosting(false), flash(e.message)),
    );
  }, [t, draft, source, flash, goNext]);
  const saveDraft = useCallback(() => {
    if (!t || !dirty) return;
    const old = t.draft?.text ?? null;
    undoable(`Edited the draft of ${quote(t.subject || who(t))}`, () => api.inboxEditThread(t.id, { draft: draft.trim() ? draft : null }), () =>
      api.inboxEditThread(t.id, { draft: old }),
    ).then(() => setDirty(false), (e: Error) => flash(e.message));
  }, [t, dirty, draft, flash]);
  const done = useCallback(() => {
    if (!t) return;
    putAway(t, "Done", { state: "done", unread: false }, reopen(t.id)).then(() => flash("Done", { undo: true }), (e: Error) => flash(e.message));
    goNext();
  }, [t, flash, goNext, reopen]);
  // A: put the cursor into this conversation's own session (on the right), made when it has none yet.
  const ask = useCallback(
    (what = "") => {
      if (!t) return;
      sessionOf(t).then((task) => askAgent(task, what), (e: Error) => flash(e.message));
    },
    [t, flash],
  );
  // Shorter, More formal: straight to the session, which rewrites the draft.
  const tell = useCallback(
    (what: string) => {
      if (!t) return;
      sessionOf(t)
        .then((task) => api.reply(task, what, "continue"))
        .then(() => (cant(`Asked for a new draft of ${quote(t.subject || who(t))}`, "The agent already has the message."), flash("The agent rewrites the draft")), (e: Error) => flash(e.message));
    },
    [t, flash],
  );
  const researchNow = useCallback(() => {
    if (!t) return;
    api.inboxResearch(t.id).then(
      () => flash("The agent researches it and writes a draft"),
      (e: Error) => flash(e.message),
    );
  }, [t, flash]);

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (document.querySelector(".scrim")) return;
      const take = () => {
        e.preventDefault();
        e.stopPropagation();
      };
      // In the draft: ⌘↵ sends, Esc leaves the box (and saves).
      if (document.activeElement === box.current) {
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) return take(), sendIt();
        if (e.key === "Escape") return take(), saveDraft(), box.current?.blur();
        return;
      }
      // ⌘↵ sends from anywhere in the thread; a plain ↵ never sends (one ↵ opens the thread, a second must not send it).
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !typing() && t?.draft && t.draft.state !== "sending") return take(), sendIt();
      if (typing() || e.metaKey || e.ctrlKey || e.altKey) return;
      if (snoozing) {
        const n = Number(e.key);
        const c = snoozeChoices(Date.now());
        if (t && n >= 1 && n <= c.length) {
          take();
          setSnoozing(false);
          const said = `Snoozed: ${c[n - 1].label.toLowerCase()}`;
          putAway(t, said, { snoozeUntil: c[n - 1].until }, reopen(t.id)).then(() => flash(said, { undo: true }), (er: Error) => flash(er.message));
          return goNext();
        }
        if (e.key === "Escape") return take(), setSnoozing(false);
        return;
      }
      const k = e.key;
      if (props.inList && (k === "Escape" || k === "j" || k === "k" || k === "e")) return;
      if (k === "Escape") return take(), props.onBack();
      const i = list.findIndex((x) => x.id === id);
      if (k === "j") return take(), list[i + 1] && props.onOpen(list[i + 1].id);
      if (k === "k") return take(), i > 0 && props.onOpen(list[i - 1].id);
      if (k === "r") return take(), box.current?.focus();
      if (k === "e") return take(), done();
      if (k === "h") return take(), setSnoozing(true);
      if (k === "a") return take(), ask();
    };
    window.addEventListener("keydown", on, true);
    return () => window.removeEventListener("keydown", on, true);
  }, [list, id, t, snoozing, sendIt, saveDraft, done, ask, goNext, flash, props, reopen]);

  if (!t) {
    return (
      <section className="ib-thread">
        <div className="ib-empty">
          <h2>{error ? "This conversation is gone" : "Loading…"}</h2>
          <button type="button" className="btn" onClick={props.onBack}>
            Back to the Inbox <kbd>Esc</kbd>
          </button>
        </div>
      </section>
    );
  }
  const shown = threadOrder(full?.messages ?? t.messages);
  const chat = !!source && source.channel !== "email";
  const dm = isSlackDm(source?.channel, t.ext);
  const fold = dm ? focusDm(shown, unfold) : foldThread(shown, chat, opened, unfold);
  // A Slack DM: the reply goes into the thread of the newest message from the other side.
  const target = dm ? slackDmTarget(shown) : undefined;
  const sending = posting || t.draft?.state === "sending";
  const openIds = (ids: string[]) => setOpened((o) => new Set([...o, ...ids]));
  const toWho = (() => {
    if (target) return `Reply in the thread of ${target.from}'s message · ${timeFull(target.at, now)}`;
    if (source?.channel === "slack") return "Reply in the thread";
    const last = [...shown].reverse().find((m) => !m.fromMe);
    return last ? `To: ${last.from.replace(/\s*<.*>$/, "")}` : "";
  })();
  const msg = (m: (typeof shown)[number]) => (
    <article key={m.id} className={`ib-msg ${m.fromMe ? "me" : ""} ${m.depth ? "reply" : ""} ${target?.id === m.id ? "target" : ""}`}>
      <Avatar name={m.from} me={m.fromMe} />
      <div className="ib-msg-main">
        <header>
          <b>{m.fromMe ? "You" : m.from.replace(/\s*<.*>$/, "")}</b>
          {m.to && <span className="ib-to muted">to {m.to}</span>}
          <span className="ib-sp" />
          {m.url ? (
            <a className="ib-at" href={m.url} target="_blank" rel="noreferrer">
              {timeFull(m.at, now)}
            </a>
          ) : (
            <span className="ib-at" title={new Date(m.at).toLocaleString()}>
              {timeFull(m.at, now)}
            </span>
          )}
        </header>
        <div className="ib-body">{readable(m.text)}</div>
        {m.files?.length ? (
          <div className="ib-files">
            {m.files.map((f) => (
              <span key={f} className="ib-file">
                <I.clip /> {f}
              </span>
            ))}
          </div>
        ) : null}
      </div>
    </article>
  );
  return (
    <section className="ib-thread" aria-label="Conversation">
      <header className="ib-thread-head">
        <button type="button" className="btn sm ghost ib-back" onClick={props.onBack} data-tip="Back to the Inbox · Esc">
          <I.back /> <span className="ib-btn-label">Inbox</span> <kbd>Esc</kbd>
        </button>
        <span className="ib-sp" />
        {t.url && (
          <a className="icon-btn" href={t.url} target="_blank" rel="noreferrer" data-tip="Open the original" aria-label="Open the original">
            <I.external />
          </a>
        )}
        <button type="button" className="btn sm ghost" onClick={() => setSnoozing((x) => !x)} data-tip="Snooze · H">
          <I.clock /> <span className="ib-btn-label">Snooze</span> <kbd>H</kbd>
        </button>
        <button type="button" className="btn sm ghost" onClick={done} data-tip="Done · E">
          <I.check /> <span className="ib-btn-label">Done</span> <kbd>E</kbd>
        </button>
      </header>
      {snoozing && (
        <SnoozeMenu
          onPick={(until, label) => {
            setSnoozing(false);
            const said = `Snoozed: ${label.toLowerCase()}`;
            putAway(t, said, { snoozeUntil: until }, reopen(t.id)).then(() => flash(said, { undo: true }), (e: Error) => flash(e.message));
            goNext();
          }}
          onClose={() => setSnoozing(false)}
        />
      )}
      <div className="ib-msgs">
        <div className="ib-thread-title">
          <h2>{t.subject || t.people.join(", ") || "Conversation"}</h2>
          <span className="ib-thread-sub muted">
            <SrcBadge s={source} small />
            {source ? sourceName(source) : ""}
            {t.people.length ? ` · ${t.people.join(", ")}` : ""}
            {full && full.messages.length > 1 ? ` · ${full.messages.length} messages` : ""}
          </span>
        </div>
        {t.summary && (
          <div className="ib-summary">
            <span className="ib-spark" aria-hidden>✦</span> {readable(t.summary)}
          </div>
        )}
        {!full && <p className="muted ib-known">Loading the whole conversation…</p>}
        <div className={`ib-stack ${chat ? "flat" : ""}`}>
          {fold.map((f) =>
            f.kind === "open" ? (
              msg(f.m)
            ) : f.kind === "line" ? (
              <button key={f.m.id} type="button" className="ib-fold" onClick={() => openIds([f.m.id])}>
                <b>{f.m.fromMe ? "You" : f.m.from.replace(/\s*<.*>$/, "")}</b>
                <span className="ib-fold-text">{readable(f.m.text).replace(/\s+/g, " ").slice(0, 200)}</span>
                <span className="ib-at">{timeFull(f.m.at, now)}</span>
              </button>
            ) : (
              <button key={`more-${f.ids[0]}`} type="button" className="ib-more" onClick={() => setUnfold(true)}>
                <span>{dm ? `↑ Show ${f.ids.length} earlier message${f.ids.length > 1 ? "s" : ""}` : `${f.ids.length} more messages`}</span>
              </button>
            ),
          )}
        </div>
        <div className={`ib-draft ${t.draft?.state === "failed" ? "failed" : ""} ${t.draft ? "" : "empty"}`}>
          <div className="ib-draft-head">
            <span className="ib-tag draft">{t.draft ? (t.draft.by === "person" ? "Your draft" : "Draft") : "Reply"}</span>
            {t.draft?.by === "agent" && (
              <span className="ib-by">
                by its agent
                {source?.styleState === "ready" ? ` · your ${source.label || channelName(source.channel)} style` : ""}
              </span>
            )}
            {t.draft?.state === "failed" && <span className="ib-err">Not sent: {t.draft.error}</span>}
          </div>
          {toWho && <div className="ib-draft-to muted">{toWho}</div>}
          {t.researching && !t.draft && (
            <div className="ib-working">
              <span className="ib-dots" aria-hidden>
                <i />
                <i />
                <i />
              </span>
              The agent reads the conversation, checks the facts and writes a draft. Its reasoning shows on the right.
            </div>
          )}
          {t.waits && !t.draft && (
            <div className="ib-waits">
              <b>The agent needs you</b>
              <span>{t.waits}</span>
              {props.asking && <span className="ib-waits-card">Answer on its card on the right (1–9).</span>}
            </div>
          )}
          <textarea
            ref={box}
            value={draft}
            disabled={sending}
            placeholder={t.draft ? "" : t.researching ? "Or write it yourself…" : "Write a reply yourself, or let the agent draft it…"}
            onChange={(e) => (setDraft(e.target.value), setDirty(true))}
            onBlur={saveDraft}
            rows={Math.min(18, Math.max(3, draft.split("\n").length + 1))}
          />
          <div className="ib-draft-acts">
            <button type="button" className="btn primary sm" disabled={sending || !draft.trim()} onClick={sendIt} data-tip="Send · ⌘↵">
              {sending ? "Sending…" : t.draft?.state === "failed" ? "Send again" : "Send"} <kbd>⌘↵</kbd>
            </button>
            {t.draft ? (
              <>
                <button type="button" className="btn sm ghost" onClick={() => tell("Make the draft shorter, same style.")}>
                  Shorter
                </button>
                <button type="button" className="btn sm ghost" onClick={() => tell("Make the draft a bit more formal, same style otherwise.")}>
                  More formal
                </button>
                <button type="button" className="btn sm ghost" onClick={() => ask("Rewrite the draft: ")} data-tip="Ask for other changes · A">
                  Other changes <kbd>A</kbd>
                </button>
              </>
            ) : (
              <button type="button" className="btn sm ghost" onClick={researchNow} disabled={!!t.researching}>
                {t.waits ? "Draft anyway" : "Draft it for me"}
              </button>
            )}
            <span className="ib-sp" />
            {t.draft && (
              <button
                type="button"
                className="icon-btn ib-discard"
                title="Discard the draft"
                aria-label="Discard the draft"
                onClick={() => {
                  setDirty(false);
                  const old = t.draft?.text ?? null;
                  undoable(`Discarded the draft of ${quote(t.subject || who(t))}`, () => api.inboxEditThread(t.id, { draft: null }), () => api.inboxEditThread(t.id, { draft: old })).then(
                    () => flash("Draft discarded", { undo: true }),
                    (e: Error) => flash(e.message),
                  );
                }}
              >
                <I.trash />
              </button>
            )}
          </div>
          {t.draft?.note && <div className="ib-used">Used: {t.draft.note}</div>}
        </div>
        <div ref={bottom} />
      </div>
    </section>
  );
}

/** The right side of a conversation that has no session yet (from before drafts on their own, or with them off). */
export function InboxNoSession({ id, data, flash }: { id: string; data: InboxState; flash: Flash }) {
  const t = data.threads.find((x) => x.id === id);
  const [busy, setBusy] = useState(false);
  const model = data.auto?.resolved?.model;
  return (
    <div className="ib-nosession-wrap">
      <header className="ib-nosession-head">{t?.subject || t?.people.join(", ") || "Conversation"}</header>
      <div className="ib-nosession">
      <div className="ib-empty-ico">
        <I.message />
      </div>
      <h3>No agent on this conversation yet</h3>
      <p className="muted">
        Its own agent reads the whole conversation, researches what it needs and writes a reply in your style. You see its reasoning here and can ask it anything about this conversation.
      </p>
      <div className="row">
        <button
          type="button"
          className="btn primary sm"
          disabled={busy || !t}
          onClick={() => {
            if (!t) return;
            setBusy(true);
            api.inboxResearch(t.id).then(
              () => flash("The agent researches it and writes a draft"),
              (e: Error) => (setBusy(false), flash(e.message)),
            );
          }}
        >
          Research and draft
        </button>
        <button
          type="button"
          className="btn sm"
          disabled={busy || !t}
          onClick={() => {
            if (!t) return;
            setBusy(true);
            api.inboxSession(t.id).then(
              () => {},
              (e: Error) => (setBusy(false), flash(e.message)),
            );
          }}
        >
          Just open a chat
        </button>
      </div>
      {model && <p className="muted ib-model-line">Runs on {niceModel(model)}. Change it in Inbox › Channels and style.</p>}
      </div>
    </div>
  );
}

/** The sidebar's count and the page's data, kept fresh by the `inbox` live message. */
export function useInbox(on: boolean): [InboxState | null, () => void] {
  const [data, setData] = useState<InboxState | null>(null);
  const load = useCallback(() => {
    api.inbox().then(setData, () => {});
  }, []);
  useEffect(() => {
    if (!on) return;
    load();
    const h = () => load();
    window.addEventListener(INBOX_EVENT, h);
    const iv = setInterval(load, 120_000);
    return () => {
      window.removeEventListener(INBOX_EVENT, h);
      clearInterval(iv);
    };
  }, [on, load]);
  return [data, load];
}
export const INBOX_EVENT = "taskdesk:inbox";
export type { InboxData };
