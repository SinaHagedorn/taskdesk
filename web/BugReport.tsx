// Report a bug (docs/bug-reports.md): the web's and the desktop app's report dialog. ⇧Q, ⌘K "Report a bug", Help ›
// Report a Bug…, a task's "See it first" on an offer card, and the error screen. The picture is taken before the dialog
// shows (App passes it in); "See what is sent" shows the exact report the server would send.
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "./api.ts";
import {
  canSend,
  clientInfo,
  reportBody,
  statusText,
  type Parts,
} from "./bugreport.ts";
import { CloseButton } from "./surface.tsx";
import { useT, useTN } from "./i18n.ts";

export type ReportOpen = {
  task: string | null;
  offer?: string | null;
  shot: Promise<string | null> | string | null;
  kind?: "bug" | "idea";
  /** from the error screen: its error goes along */ crash?: string;
};

const desktop = () =>
  !!(window as Window & { taskdeskApp?: unknown }).taskdeskApp;

export function BugReport({
  open,
  build,
  onClose,
  onSent,
  onGithub,
}: {
  open: ReportOpen;
  build?: string;
  onClose: () => void;
  onSent: (text: string) => void;
  /** Taken to GitHub: the new task that does it (opened by App). Without it (the crash screen) only Send privately. */
  onGithub?: (task: string) => void;
}) {
  const tr = useT();
  const tn = useTN();
  const [kind, setKind] = useState<"bug" | "idea">(open.kind ?? "bug");
  const [text, setText] = useState("");
  const [contact, setContact] = useState("");
  const [parts, setParts] = useState<Parts>({
    system: true,
    errors: true,
    steps: true,
    screenshot: true,
  });
  const [shot, setShot] = useState<string | null | "taking">(
    typeof open.shot === "string" || open.shot === null ? open.shot : "taking",
  );
  const [summary, setSummary] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const [sending, setSending] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const textRef = useRef<HTMLTextAreaElement>(null);
  const client = useMemo(() => clientInfo(window, desktop(), build), [build]);
  // GitHub (the preferred way): the repo and whether the person is signed in to GitHub (agents use that login).
  const [gh, setGh] = useState<{ repo: string; login: string | null } | null>(null);
  useEffect(() => {
    if (!onGithub) return;
    void api
      .bugReports()
      .then((r) => setGh({ repo: r.repo ?? "taskdeskdev/taskdesk", login: r.github ?? null }))
      .catch(() => setGh({ repo: "taskdeskdev/taskdesk", login: null }));
  }, [onGithub]);

  useEffect(() => {
    if (open.shot && typeof open.shot !== "string")
      void open.shot.then((s) => setShot(s));
  }, [open.shot]);
  useEffect(() => {
    if (open.offer)
      void api
        .bugOffered(open.offer)
        .then((r) => setSummary(r.report.summary ?? null))
        .catch(() => {});
  }, [open.offer]);

  const body = () =>
    reportBody({
      kind,
      text,
      contact,
      task: open.task,
      parts,
      client,
      screenshot: typeof shot === "string" && shot !== "taking" ? shot : null,
      offer: open.offer,
      ...(open.crash ? { source: "crash" as const } : {}),
    });
  const refresh = () =>
    api
      .bugPreview(body())
      .then((r) => {
        setPreview(JSON.stringify(r.report, null, 2));
        setSending(r.sending);
      })
      .catch((e) =>
        setPreview(tr("Could not build the preview: {error}", { error: (e as Error).message })),
      );
  // The preview follows every change while it is open.
  useEffect(() => {
    if (!showPreview) return;
    const t = setTimeout(refresh, 250);
    return () => clearTimeout(t);
  }, [showPreview, kind, text, contact, parts, shot]); // eslint-disable-line react-hooks/exhaustive-deps

  const ready =
    canSend(text, open.task, open.offer, !!open.crash) &&
    !busy &&
    shot !== "taking";
  const send = async () => {
    if (!ready) {
      if (!text.trim()) textRef.current?.focus();
      return;
    }
    setBusy(true);
    setError("");
    try {
      const r = await api.bugSend(body());
      onSent(statusText(r.status));
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
        // ⌘↵ the main action (GitHub when it is there), ⌘⇧↵ the other one.
        e.preventDefault();
        e.stopPropagation();
        if (onGithub && !e.shiftKey) void github();
        else void send();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  const github = async () => {
    if (!onGithub || !canSend(text, open.task, open.offer, !!open.crash) || busy) {
      if (!text.trim()) textRef.current?.focus();
      return;
    }
    setBusy(true);
    setError("");
    try {
      const r = await api.bugGithub({ ...body(), screenshot: undefined });
      onGithub(r.task);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  const toggle = (k: keyof Parts) => setParts((p) => ({ ...p, [k]: !p[k] }));
  return (
    <div className="scrim" data-no-shot onMouseDown={onClose}>
      <div
        className="dialog bug-dialog"
        role="dialog"
        aria-label={tr("Report a bug")}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="bug-head">
          <h2>{kind === "bug" ? tr("Report a bug") : tr("Share an idea")}</h2>
          <div className="seg" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={kind === "bug"}
              className={kind === "bug" ? "on" : ""}
              onClick={() => setKind("bug")}
            >
              {tr("Bug")}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={kind === "idea"}
              className={kind === "idea" ? "on" : ""}
              onClick={() => setKind("idea")}
            >
              {tr("Idea")}
            </button>
          </div>
          <CloseButton onClose={onClose} />
        </div>
        <p className="dialog-lede">
          {open.task
            ? tr("Goes to the Taskdesk team. Keys, emails, names and addresses are masked; nothing you or the agent wrote in the task goes along.")
            : tr("Goes to the Taskdesk team. Keys, emails, names and addresses are masked.")}
        </p>
        {(summary ?? open.crash) && (
          <p className="bug-summary">{summary ?? open.crash}</p>
        )}
        <textarea
          ref={textRef}
          className="bug-text"
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={
            kind === "bug"
              ? open.task || open.offer
                ? tr("What were you doing? (optional)")
                : tr("What happened, and what did you expect?")
              : tr("What would make Taskdesk better for you?")
          }
          maxLength={5000}
          rows={5}
        />
        <div className="fields">
          <label>
            {tr("Email for a reply (optional)")}
            <input
              type="email"
              value={contact}
              onChange={(e) => setContact(e.target.value)}
              placeholder="name@example.com" // i18n-ignore
              spellCheck={false}
            />
          </label>
        </div>
        <div className="bug-parts">
          <label className="bug-part bug-shot">
            <input
              type="checkbox"
              checked={parts.screenshot && shot !== null}
              disabled={shot === null}
              onChange={() => toggle("screenshot")}
            />
            <span>{tr("Screenshot")}</span>
            {shot === "taking" && <span className="hint">{tr("taking…")}</span>}
            {shot === null && <span className="hint">{tr("not available")}</span>}
            {typeof shot === "string" && shot !== "taking" && (
              <img
                src={shot}
                alt={tr("The screenshot that goes along")}
                className={parts.screenshot ? "" : "off"}
              />
            )}
          </label>
          <div className="bug-checks">
            <label className="bug-part">
              <input
                type="checkbox"
                checked={parts.system}
                onChange={() => toggle("system")}
              />{" "}
              <span>{tr("Versions and system")}</span>
            </label>
            <label className="bug-part">
              <input
                type="checkbox"
                checked={parts.errors}
                onChange={() => toggle("errors")}
              />{" "}
              <span>{tr("Errors and logs")}</span>
            </label>
            {open.task && (
              <label className="bug-part">
                <input
                  type="checkbox"
                  checked={parts.steps}
                  onChange={() => toggle("steps")}
                />{" "}
                <span>{tr("This task’s steps")}</span>
              </label>
            )}
          </div>
        </div>
        <button
          type="button"
          className="btn sm ghost bug-see"
          onClick={() => setShowPreview((v) => !v)}
          aria-expanded={showPreview}
        >
          {showPreview ? tr("Hide what is sent") : tr("See what is sent")}
        </button>
        {showPreview && (
          <pre className="bug-preview">{preview ?? tr("Building…")}</pre>
        )}
        {onGithub && (
          <p className="bug-github">
            {tn(
              gh && !gh.login
                ? "{pref} A new task opens a public issue in {repo} and, when it can, a pull request with the fix; you see the text first and sign in to GitHub. The screenshot only goes along privately."
                : "{pref} A new task opens a public issue in {repo} and, when it can, a pull request with the fix; you see the text first. The screenshot only goes along privately.",
              { pref: <b>{tr("Preferred: GitHub.")}</b>, repo: <code>{gh?.repo ?? "taskdeskdev/taskdesk"}</code> }, // i18n-ignore
            )}
          </p>
        )}
        {!sending && (
          <p className="hint">
            {desktop()
              ? tr("Sending is off on this computer (TASKDESK_REPORT_URL=off): the report is kept here.")
              : tr("Sending is off on this server (TASKDESK_REPORT_URL=off): the report is kept here.")}
          </p>
        )}
        {error && <div className="field-error">{error}</div>}
        <div className="dialog-bar">
          <span className="composer-hint">
            <kbd>⌘</kbd>
            <kbd>↵</kbd> {onGithub ? "GitHub" : tr("send")}
          </span>
          <button type="button" className="btn ghost" onClick={onClose}>
            {tr("Cancel")}
          </button>
          <button
            type="button"
            className={onGithub ? "btn" : "btn primary"}
            disabled={!ready}
            onClick={() => void send()}
            data-testid="bug-send"
            title={onGithub ? tr("Only to the Taskdesk team, not public (⌘⇧↵)") : tr("Send (⌘↵)")}
          >
            {busy ? tr("Sending…") : onGithub ? tr("Send privately") : tr("Send")}
          </button>
          {onGithub && (
            <button
              type="button"
              className="btn primary"
              disabled={!canSend(text, open.task, open.offer, !!open.crash) || busy}
              onClick={() => void github()}
              data-testid="bug-github"
              title={tr("An agent opens the issue and, when it can, the fix (⌘↵)")}
            >
              {tr("Take it to GitHub")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
