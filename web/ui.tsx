// Shared UI parts in the app's shadcn-style look (docs/ui.md). Plain React and CSS, no component library.
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { I } from "./icons.tsx";
import { useT } from "./i18n.ts";
import { edgeHi, enabledOf, listId, optionId, stepHi, typeHi } from "./ui/select.ts";

// The shared parts: one import for every page (docs/design-system.md).
export { Button, IconButton, CloseX, Badge, Card, Dot, Chip, Menu, MenuSep, Empty, Progress, Segmented, type SegOption, Notice, Kbd, Switch, Icon, Spinner, type IconName } from "./ui/parts.tsx";
export { Surface as Dialog, CloseButton } from "./surface.tsx";
export type { ButtonVariant, ButtonSize, BadgeTone, DotTone, ProgressTone, NoticeTone, IconButtonSize } from "./ui/classes.ts";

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
 *  Keys: Enter, Space or ↓ open it; ↑ ↓ move, Home and End jump to the first and last option, Enter picks, Esc closes;
 *  typing a letter jumps to the next match. Focus stays on the button, so it names the highlighted option for a
 *  screen reader (role combobox with aria-activedescendant, which a plain button may not carry). The rules for the
 *  highlight are in ui/select.ts. `withIcon` shows the picked option's icon on the closed button too. */
export function Select({ value, options, onChange, ariaLabel, className = "", disabled, placeholder, tip, invalid, withIcon }: { value: string; options: SelectOption[]; onChange: (v: string) => void; ariaLabel: string; className?: string; disabled?: boolean; placeholder?: string; tip?: string; invalid?: boolean; withIcon?: boolean }) {
  const tr = useT();
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const box = useRef<HTMLSpanElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const uid = useId();
  const cur = options.find((o) => o.value === value);
  const signs = options.some((o) => o.icon);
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
    setHi(at >= 0 ? at : (enabledOf(options)[0] ?? 0));
    setOpen(true);
  };
  const pick = (i: number) => {
    const o = options[i];
    if (!o || o.disabled) return;
    setOpen(false);
    if (o.value !== value) onChange(o.value);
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
    else if (e.key === "ArrowDown") { e.preventDefault(); setHi(stepHi(options, hi, 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setHi(stepHi(options, hi, -1)); }
    else if (e.key === "Home") { e.preventDefault(); setHi(edgeHi(options, hi, "first")); }
    else if (e.key === "End") { e.preventDefault(); setHi(edgeHi(options, hi, "last")); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(hi); }
    else if (e.key === "Tab") setOpen(false);
    else if (e.key.length === 1) setHi(typeHi(options, hi, e.key));
  };
  return (
    <span ref={box} className={`select ${open ? "open" : ""} ${className}`}>
      <button type="button" role="combobox" className="select-btn" aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? listId(uid) : undefined} aria-activedescendant={open && options[hi] ? optionId(uid, hi) : undefined} aria-labelledby={`${uid}n ${uid}v`} aria-invalid={invalid || undefined} disabled={disabled} data-tip={open ? undefined : tip} onClick={() => (open ? setOpen(false) : show())} onKeyDown={onKey}>
        {/* The name is "<label> <value>", so the visible value is part of it (WCAG 2.5.3, label in name). */}
        <span id={`${uid}n`} hidden>
          {ariaLabel}
        </span>
        {withIcon && cur?.icon && <span className="select-ico" aria-hidden="true">{cur.icon}</span>}
        <span id={`${uid}v`} className={`select-val ${cur ? "" : "ph"}`}>{cur ? (cur.short ?? cur.label) : (placeholder ?? tr("Choose…"))}</span>
        <I.chevronDown />
      </button>
      {open && (
        <ul ref={list} id={listId(uid)} className="select-list" role="listbox" aria-label={ariaLabel}>
          {options.map((o, i) => (
            <li key={o.value} id={optionId(uid, i)} role="option" aria-selected={o.value === value} aria-disabled={o.disabled || undefined} className={`${i === hi ? "hi" : ""} ${o.disabled ? "off" : ""}`} onMouseEnter={() => !o.disabled && setHi(i)} onMouseDown={(e) => { e.preventDefault(); pick(i); }}>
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
