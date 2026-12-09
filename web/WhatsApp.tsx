// ⇧H · Settings › Personal assistant › WhatsApp: talk to your Taskdesk agent from WhatsApp (server/whatsapp.ts). A number of your own is
// linked to Taskdesk as a WhatsApp linked device (QR code, or a pairing code for the number); only numbers you allow
// reach your agent. Shows what it is, the link step, who may write, the state, and Unlink. docs/whatsapp.md.
import { useCallback, useEffect, useRef, useState } from "react";
import { api, type WhatsAppStatus } from "./api.ts";
import { SetGroup, SetRow, SetTitle } from "./Settings.tsx";
import { AssistantNote } from "./Messenger.tsx";
import { getMe } from "./team.ts";
import { Notice } from "./ui.tsx";

/** The words for a state: linked and up, linked but down, or not linked. */
export function waStateText(s: { linked?: boolean; state: WhatsAppStatus["state"]; number?: string | null }): { text: string; tone: "ok" | "bad" | "" } {
  if (s.state === "connected") return { text: "Linked", tone: "ok" };
  if (s.state === "linking") return { text: "Waiting for the scan", tone: "" };
  if (s.linked || s.number) return { text: s.state === "connecting" ? "Connecting…" : "Disconnected", tone: "bad" };
  return { text: "Not linked", tone: "" };
}

export function WhatsAppPage({ onChanged, flash }: { onChanged: () => void; flash: (m: string) => void }) {
  const [st, setSt] = useState<WhatsAppStatus | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [phone, setPhone] = useState("");
  const [byCode, setByCode] = useState(false);
  const [add, setAdd] = useState("");
  const live = useRef(true);

  const load = useCallback(
    () =>
      api
        .whatsappStatus()
        .then((s) => {
          if (!live.current) return;
          setSt((old) => {
            if (old && old.state !== "connected" && s.state === "connected") onChanged();
            return s;
          });
        })
        .catch((e) => live.current && setError((e as Error).message)),
    [onChanged],
  );
  useEffect(() => {
    live.current = true;
    void load();
    return () => {
      live.current = false;
    };
  }, [load]);
  // While a link waits for the scan (or reconnects), look again every 2 s.
  useEffect(() => {
    if (!st || (st.state !== "linking" && st.state !== "connecting")) return;
    const t = setInterval(() => void load(), 2000);
    return () => clearInterval(t);
  }, [st, load]);

  const run = (p: Promise<WhatsAppStatus>, done?: string) => {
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
  const link = () => run(api.whatsappLink(byCode ? phone : undefined));
  const unlink = () => {
    if (!window.confirm("Unlink WhatsApp? Taskdesk logs out as a linked device of that number. Link it again any time.")) return;
    void run(api.whatsappUnlink(), "WhatsApp unlinked.");
  };
  const saveAllow = (list: string[]) => run(api.whatsappAllow(list), "Saved who may write to the assistant.");

  if (!st) {
    return (
      <>
        <SetTitle title="WhatsApp" />
        {error ? <Notice tone="danger" inline as="p" className="mrow">{error}</Notice> : <span className="skel-line w40" />}
      </>
    );
  }
  const state = waStateText(st);
  const linked = st.state === "connected" || !!st.number;
  const linking = st.state === "linking";
  return (
    <>
      <SetTitle
        title="WhatsApp"
        sub="Talk to your personal assistant from WhatsApp."
        info={
          <>
            Give Taskdesk a WhatsApp number of its own (a second SIM, an eSIM or a WhatsApp Business number) and link it here. Then you write to that number from your own WhatsApp: the assistant answers
            there, with the same access as your tasks.
            <ul className="wa-points">
              <li>Only the numbers you allow below reach the assistant. Every other chat, group or status is ignored.</li>
              <li>Voice notes work (Taskdesk writes them down), and so do photos and files.</li>
              <li>
                Commands: <b>/new</b> starts a fresh chat, <b>/stop</b> stops the agent, <b>/help</b> lists them.
              </li>
            </ul>
          </>
        }
      >
        <span className={`badge ${state.tone}`} data-testid="wa-state">
          {state.text}
        </span>
      </SetTitle>
      <AssistantNote />

      {st.line ? (
        <SetGroup title="Your chat">
          <SetRow label="Runs on the number of" tip="Someone on this server shares their linked number with you; your messages go to your own agent">
            <span className="mono">{st.line}</span>
          </SetRow>
        </SetGroup>
      ) : linked ? (
        <SetGroup title="Linked number">
          <SetRow label={<span className="mono">{st.number ? `+${st.number}` : "—"}</span>} tip="The number Taskdesk is linked to as a WhatsApp linked device">
            <span className={`badge ${state.tone}`}>{state.text}</span>
            <button type="button" className="btn sm" onClick={unlink} disabled={busy} data-tip="Log Taskdesk out of this number">
              Unlink
            </button>
          </SetRow>
        </SetGroup>
      ) : (
        <SetGroup
          title="Link a number"
          note="Taskdesk shows up on the phone as a linked device (like WhatsApp Web), named “Taskdesk”. You can remove it there any time: Settings › Linked devices."
        >
          {!linking && (
            <>
              <SetRow label="How">
                <span className="wa-how">
                  <button type="button" className={`btn sm ${!byCode ? "primary" : ""}`} onClick={() => setByCode(false)}>
                    QR code
                  </button>
                  <button type="button" className={`btn sm ${byCode ? "primary" : ""}`} onClick={() => setByCode(true)}>
                    Code by phone number
                  </button>
                </span>
              </SetRow>
              {byCode && (
                <SetRow label="The number Taskdesk uses" tip="With the country code">
                  <input
                    className="set-input"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+1 555 0100"
                    inputMode="tel"
                    aria-label="The number Taskdesk uses"
                    spellCheck={false}
                  />
                </SetRow>
              )}
              <SetRow label="">
                <button type="button" className="btn sm primary" onClick={() => void link()} disabled={busy || (byCode && !phone.trim())} data-testid="wa-link">
                  {busy ? "Starting…" : byCode ? "Get the code" : "Show the QR code"}
                </button>
              </SetRow>
            </>
          )}
          {linking && (
            <>
              {st.code ? (
                <div className="mrow wa-code-box">
                  <ol className="wa-steps">
                    <li>On the phone with the number Taskdesk uses, open WhatsApp › Settings › Linked devices › Link a device.</li>
                    <li>Tap “Link with phone number instead” and type this code:</li>
                  </ol>
                  <span className="wa-code mono">{st.code}</span>
                </div>
              ) : (
                <div className="mrow wa-qr-box">
                  <div className="pair-qr">{st.qr ? <img src={st.qr} width={220} height={220} alt="WhatsApp link QR code" /> : <span className="skel-line w40" />}</div>
                  <ol className="wa-steps">
                    <li>On the phone with the number Taskdesk uses, open WhatsApp.</li>
                    <li>Settings › Linked devices › Link a device.</li>
                    <li>Scan this code. This page turns to “Linked” by itself.</li>
                  </ol>
                </div>
              )}
              <SetRow label="">
                <button type="button" className="btn sm ghost" onClick={() => void run(api.whatsappUnlink())} disabled={busy}>
                  Cancel
                </button>
              </SetRow>
            </>
          )}
          {st.error && <Notice tone="danger" inline as="p" className="mrow">{st.error}</Notice>}
        </SetGroup>
      )}

      {!st.line && linked && <ShareLine number={st.number} />}

      {!st.line && (
        <AllowList
          allow={st.allow}
          busy={busy}
          add={add}
          setAdd={setAdd}
          onSave={async (list) => {
            if (await saveAllow(list)) setAdd("");
          }}
        />
      )}
      {error && <Notice tone="danger" inline as="p" className="mrow">{error}</Notice>}

      <SetGroup
        title="Privacy"
        note={
          <>
            Linking uses the WhatsApp Web protocol through an unofficial library (Baileys), not a WhatsApp business API. WhatsApp may limit or block numbers that act like bots, so use a number of its own, not your main one. The link keys and the
            chat log stay on this server, in Taskdesk's data folder. An admin turns WhatsApp off for the whole server with <span className="mono">TASKDESK_WHATSAPP=off</span>.
          </>
        }
      >
        <SetRow label="Agent's folder for this chat" tip="Where the chat agent keeps its notes (threads.md, reminders); change it with `notes` in the WhatsApp config.json">
          <span className="mono">{st.notes}</span>
        </SetRow>
      </SetGroup>
    </>
  );
}

function AllowList({ allow, busy, add, setAdd, onSave }: { allow: string[]; busy: boolean; add: string; setAdd: (v: string) => void; onSave: (list: string[]) => void }) {
  const submit = () => {
    const v = add.trim();
    if (v) onSave([...allow, v]);
  };
  return (
    <SetGroup title="Who may write to the assistant" note={allow.length ? undefined : "Nobody yet: add your own WhatsApp number, with the country code."}>
      {allow.map((n) => (
        <SetRow key={n} label={<span className="mono">+{n}</span>}>
          <button type="button" className="btn sm ghost" onClick={() => onSave(allow.filter((x) => x !== n))} disabled={busy} data-tip="Remove this number">
            Remove
          </button>
        </SetRow>
      ))}
      <SetRow label="Add a number">
        <input
          className="set-input"
          value={add}
          onChange={(e) => setAdd(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && submit()}
          placeholder="+1 555 0100"
          inputMode="tel"
          aria-label="Add a number"
          spellCheck={false}
          data-testid="wa-allow-input"
        />
        <button type="button" className="btn sm" onClick={submit} disabled={busy || !add.trim()}>
          Add
        </button>
      </SetRow>
    </SetGroup>
  );
}

/** Shared server: give another person of this server a one-time code (24 h) to use this number with their own agent.
 *  Only here, the person's own click: the server refuses agents (a code lets a number into someone's agent). */
function ShareLine({ number }: { number: string | null }) {
  const others = (getMe().people ?? []).filter((p) => p.id !== getMe().person);
  const [who, setWho] = useState("");
  const [made, setMade] = useState<{ person: string; code: string; until: number } | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  if (!others.length) return null;
  const make = () => {
    if (!who) return;
    setBusy(true);
    setErr("");
    api
      .whatsappInvite(who)
      .then((r) => setMade({ person: who, ...r }))
      .catch((e) => setErr((e as Error).message))
      .finally(() => setBusy(false));
  };
  const name = (id: string) => others.find((p) => p.id === id)?.name ?? id;
  return (
    <SetGroup title="Share this number" note="Another person of this server writes to their own agent through your number. Their messages never reach yours.">
      <SetRow label="Invite" tip="Makes a one-time code, valid 24 h. They send it from their own WhatsApp to this number.">
        <select className="set-input" value={who} onChange={(e) => setWho(e.target.value)} aria-label="Person to invite" disabled={busy}>
          <option value="">Pick a person</option>
          {others.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <button type="button" className="btn sm" onClick={make} disabled={busy || !who}>
          Make code
        </button>
      </SetRow>
      {made && (
        <SetRow label={`Code for ${name(made.person)}`} tip={`Valid until ${new Date(made.until).toLocaleString()}`}>
          <span className="mono" data-testid="wa-invite-code">{made.code}</span>
          <span className="muted">
            They send it from their WhatsApp to {number ? <span className="mono">+{number}</span> : "this number"}.
          </span>
        </SetRow>
      )}
      {err && <Notice tone="danger" inline as="p" className="mrow">{err}</Notice>}
    </SetGroup>
  );
}
