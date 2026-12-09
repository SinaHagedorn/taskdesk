// The update panel top right: Update Now's steps from the click until the new version runs (web/updateprogress.ts).
// Its steps, a progress bar (the download's real bytes or percent where known, else a moving bar for the step), what
// happens right now and how long it has been running. It stays until the update ends; a failure stays until closed.
import { useEffect, useState } from "react";
import { updateView, type UpdateFeed } from "./updateprogress.ts";
import { useT } from "./i18n.ts";

function clock(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function UpdatePanel({ feed, startedAt, onClose, onRetry }: { feed: UpdateFeed; startedAt: number; onClose: () => void; onRetry?: () => void }) {
  const tr = useT();
  const v = updateView(feed);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (v.tone !== "busy") return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [v.tone]);
  return (
    <div className={`update-panel ${v.tone}`} role="status" aria-live="polite">
      <div className="up-head">
        <span className="update-dot" />
        <strong>{v.title}</strong>
        {v.tone === "busy" && <span className="up-clock">{clock(now - startedAt)}</span>}
        <button type="button" className="up-close" onClick={onClose} data-tip={v.tone === "busy" ? tr("Hide · it goes on, ⇧U shows it again") : tr("Close")} aria-label={tr("Close")}>
          ×
        </button>
      </div>
      <ol className="up-steps">
        {v.steps.map((s) => (
          <li key={s.label} className={`up-${s.state}`}>
            {s.label}
          </li>
        ))}
      </ol>
      <div className="up-bar" role="progressbar" aria-label={tr("Update progress")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v.percent)}>
        <div className={`up-fill${v.moving ? " moving" : ""}`} style={{ width: `${v.percent}%` }} />
      </div>
      <div className="up-line">
        <span>{v.line}</span>
        {v.detail && <span className="up-detail">{v.detail}</span>}
      </div>
      {v.tone === "failed" && onRetry && (
        <button type="button" className="btn sm" onClick={onRetry} data-tip={tr("Try again · ⇧U")}>
          {tr("Try again")} <kbd>⇧U</kbd>
        </button>
      )}
    </div>
  );
}
