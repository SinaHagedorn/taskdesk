// Settings › Personal assistant › Telegram (and the other messengers besides WhatsApp): talk to your Taskdesk agent from a messenger
// (server/channels.ts, one adapter per messenger). Three steps on one page: connect the bot (its key), link your own
// account (a one-time code you send to the bot once), and who may write. docs/channels.md.
import { useCallback, useEffect, useRef, useState } from "react";
import { api, type ChannelId, type ChannelStatus } from "./api.ts";
import { SetGroup, SetRow, SetTitle } from "./Settings.tsx";
import { Notice } from "./ui.tsx";

/** What differs per messenger: the words, the key field and the steps to get it. */
type Spec = {
  label: string;
  intro: string;
  /** The key fields of step 1 (the bot token; Slack has two; Email: address, app password and optional servers). */
  keys: { name: string; label: string; placeholder: string; text?: boolean; optional?: boolean; tip?: string }[];
  /** How to get the keys, one step per line (`manifest`: the server's link that creates the app, Slack). */
  keySteps: (st: ChannelStatus) => React.ReactNode[];
  /** What the link step asks: "tap Start" (a link that sends the code) or "send it the code" (Slack). */
  linkTaps: boolean;
  /** The commands as the person types them in this messenger. */
  commands: React.ReactNode;
  /** The account Taskdesk writes as, for the "Connected as" row. */
  botWord: (bot: string) => string;
  /** One allowed sender as shown, and the hint for adding one by hand. */
  idWord: string;
  idPlaceholder: string;
  /** The titles of step 1 and of the connected row ("Connect a bot" / "Bot"). */
  connectTitle: string;
  botTitle: string;
  /** A step before sending the code (Discord: add the bot to one of your servers first). */
  linkFirst?: (st: ChannelStatus) => React.ReactNode;
  /** What the person can send (default: voice notes, photos, files, buttons). */
  points?: string;
  /** The link step's first line, when it is not "open the bot and send the code" (Email: a mail with the code). */
  linkStep?: (st: ChannelStatus) => React.ReactNode;
  /** The key's word in the Privacy text (default token/tokens). */
  secretWord?: string;
  /** Email: "address" and "mail" instead of "account" and "chat". */
  email?: boolean;
};

export const MESSENGERS: Partial<Record<ChannelId, Spec>> = {
  telegram: {
    label: "Telegram",
    intro: "Talk to your personal assistant from Telegram. You make a Telegram bot of your own (free, one minute with @BotFather), connect it here, and link your Telegram account to it. The assistant answers there, with the same access as your tasks.",
    keys: [{ name: "token", label: "Bot token", placeholder: "123456789:AA…" }],
    linkTaps: true,
    commands: (
      <>
        <b>/new</b> starts a fresh chat, <b>/stop</b> stops the agent, <b>/help</b> lists them
      </>
    ),
    keySteps: () => [
      <>
        In Telegram, open{" "}
        <a href="https://t.me/BotFather" target="_blank" rel="noreferrer">
          @BotFather
        </a>{" "}
        and send <b>/newbot</b>.
      </>,
      "Give it a name and a username that ends in “bot”.",
      "Copy the token BotFather sends and paste it here.",
    ],
    botWord: (b) => `@${b}`,
    idWord: "Telegram user ID",
    idPlaceholder: "123456789",
    connectTitle: "Connect a bot",
    botTitle: "Bot",
  },
  slack: {
    label: "Slack",
    intro: "Talk to your personal assistant in a direct message in Slack. You add a small Slack app of your own to your workspace (two minutes, from the link below), connect it here, and link your Slack account to it. The assistant answers there, with the same access as your tasks.",
    keys: [
      { name: "app", label: "App-level token", placeholder: "xapp-1-…" },
      { name: "bot", label: "Bot token", placeholder: "xoxb-…" },
    ],
    linkTaps: false,
    commands: (
      <>
        <b>new</b> starts a fresh chat, <b>stop</b> stops the agent, <b>help</b> lists them (or <b>/taskdesk new</b> …)
      </>
    ),
    keySteps: (st) => [
      <>
        <a href={st.manifest} target="_blank" rel="noreferrer" data-testid="ch-manifest">
          Create the Taskdesk app
        </a>{" "}
        in Slack: pick your workspace, then Next and Create.
      </>,
      <>
        Basic Information › App-Level Tokens › <b>Generate Token and Scopes</b>: any name, add the scope <span className="mono">connections:write</span>, Generate. Paste the <span className="mono">xapp-</span> token below.
      </>,
      <>
        Install App › <b>Install to your workspace</b> › Allow. Paste the Bot User OAuth Token (<span className="mono">xoxb-</span>) below.
      </>,
    ],
    botWord: (b) => `@${b}`,
    idWord: "Slack member ID",
    idPlaceholder: "U012AB3CD",
    connectTitle: "Connect a Slack app",
    botTitle: "App",
  },
  discord: {
    label: "Discord",
    intro: "Talk to your personal assistant in a direct message in Discord. You make a Discord bot of your own (free, two minutes in Discord's developer portal), connect it here, add it to one of your servers and link your Discord account to it. The assistant answers there, with the same access as your tasks.",
    keys: [{ name: "token", label: "Bot token", placeholder: "MTA…" }],
    linkTaps: false,
    commands: (
      <>
        <b>/new</b> starts a fresh chat, <b>/stop</b> stops the agent, <b>/help</b> lists them
      </>
    ),
    keySteps: () => [
      <>
        Open the{" "}
        <a href="https://discord.com/developers/applications?new_application=true" target="_blank" rel="noreferrer">
          Discord developer portal
        </a>{" "}
        and make a <b>New Application</b> (any name, e.g. Taskdesk).
      </>,
      <>
        Bot › turn off <b>Public Bot</b>, then <b>Reset Token</b> › Copy, and paste it below.
      </>,
    ],
    linkFirst: (st) =>
      st.invite ? (
        <>
          <a href={st.invite} target="_blank" rel="noreferrer" data-testid="ch-invite">
            Add the bot to one of your servers
          </a>{" "}
          (Discord lets you write to a bot only when you share a server),
        </>
      ) : null,
    botWord: (b) => `@${b}`,
    idWord: "Discord user ID",
    idPlaceholder: "123456789012345678",
    connectTitle: "Connect a Discord bot",
    botTitle: "Bot",
  },
  email: {
    label: "Email",
    intro: "Talk to your personal assistant by email. You give it a new mailbox of its own (at Gmail, iCloud, Fastmail, GMX, …), connect it here with an app password, and link your own address. The assistant answers your mails in the same thread, with the same access as your tasks.",
    keys: [
      { name: "address", label: "Mailbox address", placeholder: "agent@example.com", text: true },
      { name: "password", label: "App password", placeholder: "abcd efgh ijkl mnop", tip: "It stays on this server, readable only by Taskdesk" },
      { name: "imapHost", label: "IMAP server", placeholder: "Optional: imap.example.com", text: true, optional: true, tip: "Only for other providers (Gmail, iCloud, Fastmail, Yahoo, GMX and web.de need none); host or host:port" },
      { name: "smtpHost", label: "SMTP server", placeholder: "Optional: smtp.example.com", text: true, optional: true, tip: "Only for other providers; host or host:port (465 by default)" },
    ],
    linkTaps: false,
    commands: (
      <>
        a mail that only says <b>new</b> starts a fresh chat, <b>stop</b> stops the agent, <b>help</b> lists them
      </>
    ),
    keySteps: () => [
      "Make a new mailbox for the assistant, or use a spare one (never your main one: the assistant reads every mail that comes in).",
      <>
        Make an app password for it in the provider's security settings (Gmail:{" "}
        <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noreferrer">
          App passwords
        </a>
        , iCloud:{" "}
        <a href="https://account.apple.com/account/manage" target="_blank" rel="noreferrer">
          Sign-In and Security
        </a>
        ).
      </>,
      "Type the address and paste the app password here. Outlook and Hotmail do not allow app passwords any more.",
    ],
    botWord: (b) => b,
    idWord: "Email address",
    idPlaceholder: "you@example.com",
    connectTitle: "Connect a mailbox",
    botTitle: "Mailbox",
    points: "Photos and files come and go as attachments, voice notes too. Questions come as a numbered list: answer with the number.",
    linkStep: (st) => (
      <>
        From your own address, write a mail to{" "}
        {st.link ? (
          <a href={st.link} data-testid="ch-open">
            {st.bot}
          </a>
        ) : (
          st.bot
        )}{" "}
        with this code (as the subject or the text):
      </>
    ),
    secretWord: "app password",
    email: true,
  },
};

/** The words for a messenger's state. */
export function channelStateText(s: Pick<ChannelStatus, "state" | "bot" | "linked">): { text: string; tone: "ok" | "bad" | "" } {
  if (!s.bot) return { text: "Not set up", tone: "" };
  if (s.state === "error") return { text: "Problem", tone: "bad" };
  if (s.state !== "connected") return { text: "Connecting…", tone: "" };
  return s.linked ? { text: "Linked", tone: "ok" } : { text: "Not linked yet", tone: "" };
}

/** The line on top of every personal assistant channel page: this is the assistant's own channel, not one of the
 * person's accounts. Agents that read the person's own mail or Slack and write drafts live in the Inbox. */
export function AssistantNote({ mail }: { mail?: boolean }) {
  return (
    <Notice tone="info" as="p" className="pa-note">
      <b>Personal assistant channel.</b> The assistant has {mail ? "this mailbox" : "this account"} for itself and writes here only with you and the people you allow.
      {mail ? " Not your own mailbox:" : " Not your own accounts:"} agents that read your own mail and Slack and write drafts for you are set up in the <a href="#/inbox">Inbox</a> › Channels and style.
    </Notice>
  );
}

export function MessengerPage({ id, onChanged, flash }: { id: ChannelId; onChanged: () => void; flash: (m: string) => void }) {
  const spec = MESSENGERS[id]!;
  const [st, setSt] = useState<ChannelStatus | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [keys, setKeys] = useState<Record<string, string>>({});
  const filled = spec.keys.every((k) => k.optional || keys[k.name]?.trim());
  const [add, setAdd] = useState("");
  const live = useRef(true);

  const load = useCallback(
    () =>
      api
        .channel(id)
        .then((s) => {
          if (!live.current) return;
          setSt((old) => {
            // The code was used: the account is linked now.
            if (old?.code && s.allow.length > old.allow.length) {
              onChanged();
              flash(`${spec.label} linked.`);
              return s;
            }
            // The code is only in the answer to the link request: keep showing it while it is valid.
            return old?.code && (old.until ?? 0) > Date.now() ? { ...s, code: old.code, link: old.link, until: old.until } : s;
          });
        })
        .catch((e) => live.current && setError((e as Error).message)),
    [id, onChanged, flash, spec.label],
  );
  useEffect(() => {
    live.current = true;
    setSt(null);
    void load();
    return () => {
      live.current = false;
    };
  }, [load]);
  // While a link code waits (or the bot connects), look again every 2 s.
  useEffect(() => {
    if (!st || !(st.code || (st.bot && st.state === "connecting"))) return;
    const t = setInterval(() => void load(), 2000);
    return () => clearInterval(t);
  }, [st, load]);

  const run = (p: Promise<ChannelStatus>, done?: string) => {
    setBusy(true);
    setError("");
    return p
      .then((s) => {
        setSt(s);
        onChanged();
        if (done) flash(done);
        return true;
      })
      .catch((e) => {
        setError((e as Error).message);
        return false;
      })
      .finally(() => setBusy(false));
  };
  const connect = async () => {
    if (await run(api.channelSetup(id, Object.fromEntries(spec.keys.map((k) => [k.name, (keys[k.name] ?? "").trim()]))), `${spec.label} connected.`)) setKeys({});
  };
  const unlink = () => {
    if (!window.confirm(`Disconnect ${spec.label}? Taskdesk forgets the ${spec.botTitle.toLowerCase()}'s ${spec.secretWord ?? "token"} and who may write. Connect it again any time.`)) return;
    void run(api.channelUnlink(id), `${spec.label} disconnected.`);
  };
  const saveAllow = (list: string[]) => run(api.channelAllow(id, list), "Saved who may write to the assistant.");

  if (!st) {
    return (
      <>
        <SetTitle title={spec.label} />
        {error ? <Notice tone="danger" inline as="p" className="mrow">{error}</Notice> : <span className="skel-line w40" />}
      </>
    );
  }
  const state = channelStateText(st);
  const acct = spec.email ? "address" : "account";
  const minutes = st.until ? Math.max(1, Math.round((st.until - Date.now()) / 60000)) : 0;
  return (
    <>
      <SetTitle title={spec.label}>
        <span className={`badge ${state.tone}`} data-testid="ch-state">
          {state.text}
        </span>
      </SetTitle>
      <AssistantNote mail={spec.email} />
      <SetGroup>
        <p className="wa-intro">{spec.intro}</p>
        <ul className="wa-points">
          <li>Only the {spec.email ? "addresses" : "accounts"} you link or allow below reach the assistant. Every other {spec.email ? "mail" : "chat"} is ignored.</li>
          <li>{spec.points ?? "Voice notes work (Taskdesk writes them down), and so do photos and files. Questions come with buttons."}</li>
          <li>
            Commands: {spec.commands}.
          </li>
        </ul>
      </SetGroup>

      {!st.bot ? (
        <SetGroup title={spec.connectTitle}>
          <div className="mrow">
            <ol className="wa-steps ch-steps">
              {spec.keySteps(st).map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ol>
          </div>
          {spec.keys.map((k, i) => (
            <SetRow key={k.name} label={k.label} tip={k.tip ?? "It stays on this server, readable only by Taskdesk"}>
              <input
                className="set-input mono"
                type={k.text ? "text" : "password"}
                autoComplete="off"
                value={keys[k.name] ?? ""}
                onChange={(e) => setKeys((v) => ({ ...v, [k.name]: e.target.value }))}
                onKeyDown={(e) => e.key === "Enter" && filled && void connect()}
                placeholder={k.placeholder}
                aria-label={k.label}
                spellCheck={false}
                data-testid={`ch-key-${k.name}`}
              />
              {i === spec.keys.length - 1 && (
                <button type="button" className="btn sm primary" onClick={() => void connect()} disabled={busy || !filled} data-testid="ch-connect">
                  {busy ? "Connecting…" : "Connect"}
                </button>
              )}
            </SetRow>
          ))}
        </SetGroup>
      ) : (
        <SetGroup title={spec.botTitle}>
          <SetRow label={<span className="mono">{spec.botWord(st.bot)}{st.team ? <span className="ch-id"> · {st.team}</span> : null}</span>} tip={`The ${spec.botTitle.toLowerCase()} Taskdesk answers as`}>
            <span className={`badge ${st.state === "connected" ? "ok" : st.state === "error" ? "bad" : ""}`}>{st.state === "connected" ? "Connected" : st.state === "error" ? "Problem" : "Connecting…"}</span>
            <button type="button" className="btn sm" onClick={unlink} disabled={busy} data-tip="Forget the bot's token and who may write">
              Disconnect
            </button>
          </SetRow>
          {st.error && <Notice tone="danger" inline as="p" className="mrow">{st.error}</Notice>}
        </SetGroup>
      )}

      {st.bot && (
        <SetGroup title={spec.email ? "Link your address" : "Link your account"} note={st.code ? undefined : spec.email ? "Links the address you send the code from. Do it once per address." : `Links the ${spec.label} account you send the code from. Do it once per account.`}>
          {st.code ? (
            <div className="mrow wa-code-box">
              <ol className="wa-steps">
                {spec.linkFirst?.(st) && <li>{spec.linkFirst(st)}</li>}
                <li>
                  {spec.linkStep ? spec.linkStep(st) : st.link && spec.linkTaps ? (
                    <>
                      Open{" "}
                      <a href={st.link} target="_blank" rel="noreferrer" data-testid="ch-open">
                        {spec.botWord(st.bot)}
                      </a>{" "}
                      in {spec.label} and tap Start,
                    </>
                  ) : (
                    <>
                      Open{" "}
                      {st.link ? (
                        <a href={st.link} target="_blank" rel="noreferrer" data-testid="ch-open">
                          {spec.botWord(st.bot)}
                        </a>
                      ) : (
                        spec.botWord(st.bot)
                      )}{" "}
                      in {spec.label}
                    </>
                  )}{" "}
                  {spec.linkStep ? null : spec.linkTaps ? "or send it this code:" : "and send it this code in a direct message:"}
                </li>
                <li>This page shows “Linked” by itself. The code works for {minutes} min.</li>
              </ol>
              <span className="wa-code mono" data-testid="ch-code">
                {st.code}
              </span>
            </div>
          ) : (
            <SetRow label="">
              <button type="button" className={`btn sm ${st.allow.length ? "" : "primary"}`} onClick={() => void run(api.channelLink(id))} disabled={busy || st.state !== "connected"} data-testid="ch-link">
                {st.allow.length ? `Link another ${acct}` : spec.email ? "Link my address" : `Link my ${spec.label}`}
              </button>
            </SetRow>
          )}
        </SetGroup>
      )}

      {st.bot && (
        <SetGroup title="Who may write to the assistant" note={st.allow.length ? undefined : "Nobody yet: link your account above."}>
          {st.allow.map((n) => (
            <SetRow
              key={n}
              label={
                <span>
                  {st.names?.[n] ? <>{st.names[n]} </> : null}
                  <span className="mono ch-id">{n}</span>
                </span>
              }
              tip={spec.idWord}
            >
              <button type="button" className="btn sm ghost" onClick={() => void saveAllow(st.allow.filter((x) => x !== n))} disabled={busy} data-tip={`Remove this ${acct}`}>
                Remove
              </button>
            </SetRow>
          ))}
          <SetRow label={spec.email ? "Add an address" : "Add an account by ID"} tip={`A ${spec.idWord}; linking with a code is easier`}>
            <input
              className="set-input mono"
              value={add}
              onChange={(e) => setAdd(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && add.trim()) void saveAllow([...st.allow, add.trim()]).then((ok) => ok && setAdd(""));
              }}
              placeholder={spec.idPlaceholder}
              aria-label={spec.email ? "Add an address" : "Add an account by ID"}
              spellCheck={false}
            />
            <button type="button" className="btn sm" onClick={() => void saveAllow([...st.allow, add.trim()]).then((ok) => ok && setAdd(""))} disabled={busy || !add.trim()}>
              Add
            </button>
          </SetRow>
        </SetGroup>
      )}
      {error && <Notice tone="danger" inline as="p" className="mrow">{error}</Notice>}

      <SetGroup title="Privacy">
        <p className="wa-intro wa-privacy">
            Messages go through {id === "email" ? "your mail provider's" : `${spec.label}'s`} servers to your {spec.botTitle.toLowerCase()}, and from there to this server; its {spec.secretWord ?? (spec.keys.length > 1 ? "tokens" : "token")} and the chat log stay in Taskdesk's data folder here. Use one chat: the messengers share one assistant chat, which answers where you wrote last. An
            admin turns {spec.label} off for the whole server with <span className="mono">TASKDESK_{id.toUpperCase()}=off</span>.
        </p>
      </SetGroup>
    </>
  );
}
