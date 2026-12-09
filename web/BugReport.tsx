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
import { Notice } from "./ui.tsx";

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
        setPreview(`Could not build the preview: ${(e as Error).message}`),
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
        aria-label="Report a bug"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="bug-head">
          <h2>{kind === "bug" ? "Report a bug" : "Share an idea"}</h2>
          <div className="seg" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={kind === "bug"}
              className={kind === "bug" ? "on" : ""}
              onClick={() => setKind("bug")}
            >
              Bug
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={kind === "idea"}
              className={kind === "idea" ? "on" : ""}
              onClick={() => setKind("idea")}
            >
              Idea
            </button>
          </div>
          <CloseButton onClose={onClose} />
        </div>
        <p className="dialog-lede">
          Goes to the Taskdesk team. Keys, emails, names and addresses are
          masked
          {open.task
            ? "; nothing you or the agent wrote in the task goes along"
            : ""}
          .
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
                ? "What were you doing? (optional)"
                : "What happened, and what did you expect?"
              : "What would make Taskdesk better for you?"
          }
          maxLength={5000}
          rows={5}
        />
        <div className="fields">
          <label>
            Email for a reply (optional)
            <input
              type="email"
              value={contact}
              onChange={(e) => setContact(e.target.value)}
              placeholder="name@example.com"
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
            <span>Screenshot</span>
            {shot === "taking" && <span className="hint">taking…</span>}
            {shot === null && <span className="hint">not available</span>}
            {typeof shot === "string" && shot !== "taking" && (
              <img
                src={shot}
                alt="The screenshot that goes along"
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
              <span>Versions and system</span>
            </label>
            <label className="bug-part">
              <input
                type="checkbox"
                checked={parts.errors}
                onChange={() => toggle("errors")}
              />{" "}
              <span>Errors and logs</span>
            </label>
            {open.task && (
              <label className="bug-part">
                <input
                  type="checkbox"
                  checked={parts.steps}
                  onChange={() => toggle("steps")}
                />{" "}
                <span>This task’s steps</span>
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
          {showPreview ? "Hide what is sent" : "See what is sent"}
        </button>
        {showPreview && (
          <pre className="bug-preview">{preview ?? "Building…"}</pre>
        )}
        {onGithub && (
          <p className="bug-github">
            <b>Preferred: GitHub.</b> A new task opens a public issue in{" "}
            <code>{gh?.repo ?? "taskdeskdev/taskdesk"}</code> and, when it can, a pull request with the fix; you see
            the text first{gh && !gh.login ? " and sign in to GitHub" : ""}. The screenshot only goes along privately.
          </p>
        )}
        {!sending && (
          <p className="hint">
            Sending is off on this {desktop() ? "computer" : "server"}{" "}
            (TASKDESK_REPORT_URL=off): the report is kept here.
          </p>
        )}
        {error && <Notice tone="danger" inline>{error}</Notice>}
        <div className="dialog-bar">
          <span className="composer-hint">
            <kbd>⌘</kbd>
            <kbd>↵</kbd> {onGithub ? "GitHub" : "send"}
          </span>
          <button type="button" className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className={onGithub ? "btn" : "btn primary"}
            disabled={!ready}
            onClick={() => void send()}
            data-testid="bug-send"
            title={onGithub ? "Only to the Taskdesk team, not public (⌘⇧↵)" : "Send (⌘↵)"}
          >
            {busy ? "Sending…" : onGithub ? "Send privately" : "Send"}
          </button>
          {onGithub && (
            <button
              type="button"
              className="btn primary"
              disabled={!canSend(text, open.task, open.offer, !!open.crash) || busy}
              onClick={() => void github()}
              data-testid="bug-github"
              title="An agent opens the issue and, when it can, the fix (⌘↵)"
            >
              Take it to GitHub
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
