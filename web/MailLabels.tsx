// Gmail labels of one mail thread, like Superhuman's L: a small menu with a search field; each pick adds or removes the
// label in Gmail at once (routes/inbox.ts POST …/gmail { op: "labels" }). ↑ ↓ move, ↵ toggles, Esc closes.
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "./api.ts";
import { useT } from "./i18n.ts";
import { Menu } from "./ui/parts.tsx";
import { I } from "./icons.tsx";

import { matchLabels, type MailLabel } from "./mailview.ts";
export type { MailLabel };

/** `at`: the button's box; the menu opens under it, fixed (the thread's header clips what overflows it). */
export function LabelPicker({ threadId, on, at: box0, onChange, onClose }: { threadId: string; on: Set<string>; at: DOMRect | null; onChange: (id: string, add: boolean) => void; onClose: () => void }) {
  const tr = useT();
  const [all, setAll] = useState<MailLabel[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const box = useRef<HTMLInputElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let live = true;
    api.inboxLabels(threadId).then(
      (r) => live && (r.ok ? setAll(r.labels ?? []) : setError(r.error ?? tr("Could not read the labels"))),
      (e: Error) => live && setError(e.message),
    );
    box.current?.focus();
    return () => {
      live = false;
    };
  }, [threadId, tr]);
  // A click outside closes it.
  useEffect(() => {
    // (Its own button toggles it itself.)
    const away = (e: MouseEvent) => !(e.target as Element | null)?.closest?.(".ib-labels-anchor") && onClose();
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [onClose]);
  const shown = useMemo(() => matchLabels(all ?? [], q), [all, q]);
  const pick = (l: MailLabel | undefined) => l && onChange(l.id, !on.has(l.id));
  return (
    <div ref={wrap} className="ib-labels-wrap">
      <Menu className="ib-labels" label={tr("Labels")} style={box0 ? { position: "fixed", top: box0.bottom + 4, right: Math.max(8, window.innerWidth - box0.right) } : undefined}>
        <input
          ref={box}
          className="ib-labels-q"
          value={q}
          placeholder={tr("Find a label…")}
          onChange={(e) => (setQ(e.target.value), setAt(0))}
          onKeyDown={(e) => {
            if (e.key === "Escape") return e.preventDefault(), e.stopPropagation(), onClose();
            if (e.key === "ArrowDown") return e.preventDefault(), setAt((i) => Math.min(shown.length - 1, i + 1));
            if (e.key === "ArrowUp") return e.preventDefault(), setAt((i) => Math.max(0, i - 1));
            if (e.key === "Enter") return e.preventDefault(), pick(shown[at]);
          }}
          spellCheck={false}
        />
        {error ? (
          <div className="ib-labels-note muted">{error}</div>
        ) : !all ? (
          <div className="ib-labels-note muted">{tr("Loading…")}</div>
        ) : !shown.length ? (
          <div className="ib-labels-note muted">{all.length ? tr("No label matches") : tr("This mailbox has no labels of its own yet. Make them in Gmail.")}</div>
        ) : (
          <div className="ib-labels-list">
            {shown.map((l, i) => (
              <button /* design-lint: allow menu rows are plain buttons (menu.css) */ key={l.id} type="button" role="menuitemcheckbox" aria-checked={on.has(l.id)} className={i === at ? "at" : ""} onMouseEnter={() => setAt(i)} onClick={() => pick(l)}>
                <span className="ib-label-dot" style={l.color ? { background: l.color } : undefined} />
                <span className="ib-label-name">{l.name}</span>
                {on.has(l.id) && <I.check />}
              </button>
            ))}
          </div>
        )}
      </Menu>
    </div>
  );
}
