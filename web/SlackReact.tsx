// Reacting to a Slack message from the Inbox, like Slack's own hover bar (docs/inbox.md, "Reading Slack"): the smiley
// opens a picker with Slack's quick reactions and a search over every emoji (standard and the workspace's own);
// ↑↓←→ move, ↵ picks, Esc closes. The reaction goes to Slack in code, the person's own click only.
import { useEffect, useMemo, useRef, useState } from "react";
import { I } from "./icons.tsx";
import { useT } from "./i18n.ts";
import { emojiChar, searchEmoji } from "./slackview.ts";
import { IconButton, Menu } from "./ui.tsx";

export function EmojiFace({ name, map, custom }: { name: string; map: Record<string, string> | null; custom: Record<string, string> }) {
  const base = name.split("::")[0];
  const skin = Number(/::skin-tone-([2-6])/.exec(name)?.[1]) || undefined;
  const ch = emojiChar(map, base, skin);
  if (ch) return <span className="sl-emoji">{ch}</span>;
  if (custom[base]) return <img className="sl-emoji-img" src={custom[base]} alt={`:${base}:`} />;
  return <span className="sl-small">{`:${base}:`}</span>;
}

const COLS = 8;

export function SlackReactPicker({ onPick, map, custom, small }: { onPick: (name: string) => void; map: Record<string, string> | null; custom: Record<string, string>; small?: boolean }) {
  const tr = useT();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const ref = useRef<HTMLSpanElement>(null);
  const list = useMemo(() => searchEmoji(map, custom, q, 48), [map, custom, q]);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", off);
    return () => document.removeEventListener("mousedown", off);
  }, [open]);
  useEffect(() => setAt(0), [q]);
  const pick = (n: string) => {
    setOpen(false);
    setQ("");
    onPick(n);
  };
  const key = (e: React.KeyboardEvent) => {
    const move: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: COLS, ArrowUp: -COLS };
    if (e.key === "Escape") return e.stopPropagation(), e.preventDefault(), setOpen(false);
    if (e.key === "Enter" && list[at]) return e.preventDefault(), e.stopPropagation(), pick(list[at]);
    if (move[e.key] !== undefined) {
      e.preventDefault();
      e.stopPropagation();
      setAt((a) => Math.min(list.length - 1, Math.max(0, a + move[e.key])));
    }
  };
  return (
    <span className="sl-react-wrap" ref={ref}>
      <IconButton size="sm" label={tr("Add a reaction")} tip={tr("Add a reaction")} on={open} className={small ? "sl-react-add" : undefined} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <I.react />
      </IconButton>
      {open && (
        <Menu className="sl-react-pick" label={tr("Add a reaction")} onKeyDown={key}>
          <input
            className="sl-react-q"
            autoFocus
            value={q}
            placeholder={tr("Search emoji")}
            aria-label={tr("Search emoji")}
            onChange={(e) => setQ(e.target.value)}
          />
          <span className="sl-react-grid">
            {list.map((n, i) => (
              <button /* design-lint: allow one emoji of the picker's grid, like Slack's */ key={n} type="button" role="menuitem" className={i === at ? "on" : ""} title={`:${n}:`} aria-label={tr("React with {emoji}", { emoji: `:${n}:` })} onMouseEnter={() => setAt(i)} onClick={() => pick(n)}>
                <EmojiFace name={n} map={map} custom={custom} />
              </button>
            ))}
            {!list.length && <span className="muted sl-small">{tr("No emoji found")}</span>}
          </span>
        </Menu>
      )}
    </span>
  );
}
