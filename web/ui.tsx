// Shared UI parts in the app's shadcn-style look (docs/ui.md). Plain React and CSS, no component library.
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { I } from "./icons.tsx";
import { useT } from "./i18n.ts";

// The shared parts: one import for every page (docs/design-system.md).
export { Button, IconButton, Badge, Kbd, Switch, Icon, Spinner, type IconName } from "./ui/parts.tsx";
export { Surface as Dialog, CloseButton } from "./surface.tsx";
export type { ButtonVariant, ButtonSize, BadgeTone } from "./ui/classes.ts";

/** An ⓘ next to a title: its help text shows in a small card on hover or keyboard focus, so the page keeps one short
 *  line. The card stays open while the pointer moves into it (links inside it can be clicked). */
export function InfoTip({ children, label, side = "start" }: { children: ReactNode; label?: string; side?: "start" | "end" }) {
  const tr = useT();
  return (
    <span className={`infotip ${side}`}>
      <button type="button" className="infotip-btn" aria-label={label ?? tr("More info")}>
        <I.info />
      </button>
      <span className="infotip-card" role="tooltip">
        {children}
      </span>
    </span>
  );
}

/** A note is short when it fits one line next to the title; longer ones go behind an ⓘ. */
export const shortNote = (note: ReactNode) => typeof note === "string" && note.length <= 90;

export type SelectOption = { value: string; label: ReactNode; /** shorter text for the closed button */ short?: string; disabled?: boolean; /** its sign in the list (a status icon, an avatar, a group's colour): every row of a list with signs keeps the same room for it */ icon?: ReactNode };

/** Our dropdown (docs/ui.md rule 2): a button with the current choice and a chevron, a list in a small card below.
 *  Keys: Enter, Space or ↓ open it; ↑ ↓ move, Enter picks, Esc closes; typing a letter jumps to the next match. */
export function Select({ value, options, onChange, ariaLabel, className = "", disabled, placeholder, tip, invalid }: { value: string; options: SelectOption[]; onChange: (v: string) => void; ariaLabel: string; className?: string; disabled?: boolean; placeholder?: string; tip?: string; invalid?: boolean }) {
  const tr = useT();
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const box = useRef<HTMLSpanElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const uid = useId();
  const cur = options.find((o) => o.value === value);
  const signs = options.some((o) => o.icon);
  const enabled = options.map((o, i) => (o.disabled ? -1 : i)).filter((i) => i >= 0);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]);
  useEffect(() => {
    if (open) (list.current?.children[hi] as HTMLElement | undefined)?.scrollIntoView({ block: "nearest" });
  }, [open, hi]);
  const show = () => {
    if (disabled) return;
    const at = options.findIndex((o) => o.value === value);
    setHi(at >= 0 ? at : (enabled[0] ?? 0));
    setOpen(true);
  };
  const pick = (i: number) => {
    const o = options[i];
    if (!o || o.disabled) return;
    setOpen(false);
    if (o.value !== value) onChange(o.value);
  };
  const step = (d: 1 | -1) => {
    const k = enabled.indexOf(hi);
    setHi(enabled[Math.min(enabled.length - 1, Math.max(0, (k < 0 ? -1 : k) + d))] ?? hi);
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (!open) {
      if (["Enter", " ", "ArrowDown", "ArrowUp"].includes(e.key)) {
        e.preventDefault();
        e.stopPropagation();
        show();
      }
      return;
    }
    e.stopPropagation();
    if (e.key === "Escape") { e.preventDefault(); setOpen(false); }
    else if (e.key === "ArrowDown") { e.preventDefault(); step(1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); step(-1); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(hi); }
    else if (e.key === "Tab") setOpen(false);
    else if (e.key.length === 1) {
      const n = options.length;
      for (let j = 1; j <= n; j++) {
        const i = (hi + j) % n;
        const t = options[i].short ?? (typeof options[i].label === "string" ? (options[i].label as string) : "");
        if (!options[i].disabled && t.toLowerCase().startsWith(e.key.toLowerCase())) { setHi(i); break; }
      }
    }
  };
  return (
    <span ref={box} className={`select ${open ? "open" : ""} ${className}`}>
      <button type="button" className="select-btn" aria-haspopup="listbox" aria-expanded={open} aria-labelledby={`${uid}n ${uid}v`} aria-invalid={invalid || undefined} disabled={disabled} data-tip={open ? undefined : tip} onClick={() => (open ? setOpen(false) : show())} onKeyDown={onKey}>
        {/* The name is "<label> <value>", so the visible value is part of it (WCAG 2.5.3, label in name). */}
        <span id={`${uid}n`} hidden>
          {ariaLabel}
        </span>
        <span id={`${uid}v`} className={`select-val ${cur ? "" : "ph"}`}>{cur ? (cur.short ?? cur.label) : (placeholder ?? tr("Choose…"))}</span>
        <I.chevronDown />
      </button>
      {open && (
        <ul ref={list} className="select-list" role="listbox" aria-label={ariaLabel}>
          {options.map((o, i) => (
            <li key={o.value} role="option" aria-selected={o.value === value} aria-disabled={o.disabled || undefined} className={`${i === hi ? "hi" : ""} ${o.disabled ? "off" : ""}`} onMouseEnter={() => !o.disabled && setHi(i)} onMouseDown={(e) => { e.preventDefault(); pick(i); }}>
              <span className="select-check">{o.value === value && <I.check />}</span>
              {signs && <span className="select-ico">{o.icon}</span>}
              {o.label}
            </li>
          ))}
        </ul>
      )}
    </span>
  );
}
