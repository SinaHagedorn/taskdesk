// The shared React parts (docs/design-system.md). Each one only puts the shared classes (./classes.ts) and the
// accessibility bits on a native element; the look lives in web/styles.css. New UI uses these instead of writing
// `className="btn …"`, its own `role="dialog"` or its own <svg> (scripts/design-lint.mjs counts those).
import type { ButtonHTMLAttributes, HTMLAttributes, InputHTMLAttributes, ReactNode, Ref } from "react";
import { I } from "../icons.tsx";
import { useT } from "../i18n.ts";
import { badgeClass, buttonClass, cardClass, chipClass, dotClass, emptyClass, menuClass, noticeRole, progressClass, progressValue, iconButtonClass, noticeClass, type BadgeTone, type DotTone, type ProgressSize, type ProgressTone, type ButtonSize, type ButtonVariant, type IconButtonSize, type NoticeTone } from "./classes.ts";

type NativeButton = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className"> & { className?: string; ref?: Ref<HTMLButtonElement> };

/** A button. `variant`: primary (one per area), outline (row actions, the default), ghost (minor), danger,
 *  danger-solid. `kbd` shows its key inside the button; `tip` the tooltip (with the key, docs/ui.md). */
export function Button({ variant = "outline", size = "md", icon, kbd, tip, className, type = "button", children, ...rest }: NativeButton & { variant?: ButtonVariant; size?: ButtonSize; icon?: ReactNode; kbd?: string; tip?: string }) {
  return (
    <button type={type} className={buttonClass(variant, size, className)} data-tip={tip} {...rest}>
      {icon}
      {children}
      {kbd && <Kbd>{kbd}</Kbd>}
    </button>
  );
}

/** A square button with only an icon: `label` is its accessible name and, unless `tip` says otherwise, its tooltip.
 *  `glass` for controls over a photo or video (the lightbox): a light see-through face on the dark media. */
export function IconButton({ label, tip, size = "md", on, danger, glass, className, type = "button", children, ...rest }: NativeButton & { label: string; tip?: string; size?: IconButtonSize; on?: boolean; danger?: boolean; glass?: boolean }) {
  return (
    <button type={type} className={iconButtonClass(size, { on, danger, glass }, className)} aria-label={label} aria-pressed={on === undefined ? undefined : on} data-tip={tip ?? label} {...rest}>
      {children}
    </button>
  );
}

/** A state next to a name: neutral, outline, ok (green: live, connected), bad (red: failed), warn, now. */
export function Badge({ tone = "neutral", size = "md", className, children, title, tip }: { tone?: BadgeTone; size?: "sm" | "md"; className?: string; children: ReactNode; title?: string; tip?: string }) {
  return (
    <span className={badgeClass(tone, className, size)} title={title} data-tip={tip}>
      {children}
    </span>
  );
}

/** The small × that closes a panel, hides a notice or removes an item (a tab, an attachment). */
export function CloseX({ label, tip, ...rest }: Omit<NativeButton, "children"> & { label?: string; tip?: string }) {
  const tr = useT();
  return (
    <IconButton label={label ?? tr("Close")} tip={tip} size="xs" {...rest}>
      <I.close />
    </IconButton>
  );
}

/** A message about the state of things: an error, a warning, a hint. `tone`: neutral, info, warn, danger (danger is
 *  announced to screen readers at once). `inline`: only the text, for an error under a field or a line in a row.
 *  `action`: buttons on the right; `onClose` adds a × (with `closeLabel`). `as` picks the element (default div). */
export function Notice({ tone = "neutral", inline = false, action, onClose, closeLabel, as: Tag = "div", className, children }: { tone?: NoticeTone; inline?: boolean; action?: ReactNode; onClose?: () => void; closeLabel?: string; as?: "div" | "p" | "span"; className?: string; children: ReactNode }) {
  const tr = useT();
  const role = noticeRole(tone);
  if (inline) return <Tag className={noticeClass(tone, true, className)} role={role}>{children}</Tag>;
  return (
    <Tag className={noticeClass(tone, false, className)} role={role}>
      <span className="notice-body">{children}</span>
      {(action || onClose) && (
        <span className="notice-acts">
          {action}
          {onClose && (
            <CloseX label={closeLabel ?? tr("Dismiss")} onClick={onClose} />
          )}
        </span>
      )}
    </Tag>
  );
}

/** A status dot: `tone` says the state (ok, wait, bad, info, warn, prio, muted, accent), `pulse` that it runs right
 *  now. With `label` screen readers read it (and `tip` shows on hover); without, it is decoration next to words. */
export function Dot({ tone = "muted", size = "md", pulse = false, label, tip, className }: { tone?: DotTone; size?: "sm" | "md"; pulse?: boolean; label?: string; tip?: string; className?: string }) {
  return <span className={dotClass(tone, size, pulse, className)} {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })} data-tip={tip} />;
}

/** A bar that fills from 0 to 100 (`value`). `label` names it for screen readers (else it is decoration next to the
 *  number it shows); `meter` for a gauge (the context window) instead of progress. `color` is a data color (a model's
 *  in Usage); `children` sit over the track (a marker). `tip` shows on hover. */
export function Progress({ value, tone = "neutral", size = "md", moving = false, label, meter = false, color, tip, className, children }: { value: number; tone?: ProgressTone; size?: ProgressSize; moving?: boolean; label?: string; meter?: boolean; color?: string; tip?: string; className?: string; children?: ReactNode }) {
  const v = progressValue(value);
  const a11y = label ? { role: meter ? "meter" : "progressbar", "aria-label": label, "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": Math.round(v) } : { "aria-hidden": true };
  return (
    <span className={progressClass(tone, size, moving, className)} data-tip={tip} {...a11y}>
      <span className="progress-fill" style={{ width: `${v}%`, ...(color ? { background: color } : {}) }} />
      {children}
    </span>
  );
}

/** What a list, panel or page says when it has nothing (or is loading). `size="sm"` for a quiet line in a sidebar or
 *  panel; `center`, `boxed` (a dashed box, a board lane); `page` fills the space and centers `icon`, `title`, the text
 *  and `actions`. */
export function Empty({ size = "md", center, boxed, page, icon, title, actions, className, children }: { size?: "sm" | "md"; center?: boolean; boxed?: boolean; page?: boolean; icon?: ReactNode; title?: ReactNode; actions?: ReactNode; className?: string; children?: ReactNode }) {
  if (!page && !icon && !title && !actions) return <div className={emptyClass(size, { center, boxed }, className)}>{children}</div>;
  return (
    <div className={emptyClass(size, { center: center ?? page, boxed, page }, className)}>
      {icon && <div className="empty-ico" aria-hidden="true">{icon}</div>}
      {title && <h2 className="empty-title">{title}</h2>}
      {children && <p className="empty-text">{children}</p>}
      {actions && <div className="empty-actions">{actions}</div>}
    </div>
  );
}

export type SegOption<T extends string> = { value: T; label: ReactNode; tip?: string; disabled?: boolean; count?: number };

/** A row of options where one is picked (a radio group), or tabs over one view (`tabs`). `label` names the group for
 *  screen readers; `count` shows a small number after an option's label. */
export function Segmented<T extends string>({ value, onChange, options, label, tabs = false, as: Tag = "div", className }: { value: T; onChange: (v: T) => void; options: SegOption<T>[]; label?: string; tabs?: boolean; as?: "div" | "span" | "nav"; className?: string }) {
  return (
    <Tag className={className ? `seg ${className}` : "seg"} role={tabs ? "tablist" : "radiogroup"} aria-label={label}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button key={o.value} type="button" role={tabs ? "tab" : "radio"} {...(tabs ? { "aria-selected": on } : { "aria-checked": on })} className={on ? "on" : undefined} disabled={o.disabled} data-tip={o.tip} onClick={() => onChange(o.value)}>
            {o.label}
            {o.count !== undefined && <span className="seg-n">{o.count}</span>}
          </button>
        );
      })}
    </Tag>
  );
}

/** A round toggle or small action in a row of choices (filters, groups, owners). `on` marks it picked and sets
 *  aria-pressed (leave it out for a plain action); `tab` makes it a tab (aria-selected) in a tablist, `radio` one
 *  choice of a radiogroup (aria-checked); `square` for an
 *  icon alone (give it an aria-label). */
export function Chip({ on, tab = false, radio = false, size = "md", square = false, className, type = "button", children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { on?: boolean; tab?: boolean; radio?: boolean; size?: "sm" | "md"; square?: boolean }) {
  const state = tab ? { role: "tab", "aria-selected": !!on } : radio ? { role: "radio", "aria-checked": !!on } : on === undefined ? {} : { "aria-pressed": on };
  return (
    <button type={type} className={chipClass(!!on, size, square, className)} {...state} {...rest}>
      {children}
    </button>
  );
}

/** A card: a surface for a block of content, or with `onClick` a choice (it is then a <button>, `interactive`).
 *  `selected` marks the picked card of a set (give the set role radiogroup and the cards role radio when it is one). */
export function Card({ size = "md", selected = false, as, className, children, onClick, type = "button", ref, ...rest }: Omit<ButtonHTMLAttributes<HTMLElement>, "type"> & { size?: "sm" | "md"; selected?: boolean; as?: "div" | "section" | "article"; type?: "button" | "submit"; ref?: Ref<HTMLButtonElement> }) {
  if (onClick && !as)
    return (
      <button type={type} className={cardClass(size, { interactive: true, selected }, className)} onClick={onClick} ref={ref} {...rest}>
        {children}
      </button>
    );
  const Tag = as ?? "div";
  return (
    <Tag className={cardClass(size, { interactive: !!onClick, selected }, className)} onClick={onClick} ref={ref as Ref<never>} {...rest}>
      {children}
    </Tag>
  );
}

/** A small popover menu: its children are plain <button>s (a `danger` class for a destructive one, a <kbd> for its
 *  key, an icon first), <MenuSep /> between groups. Placement (fixed at the pointer, a flyout) stays with the caller's
 *  class or style; `up` opens it above its button. */
export function Menu({ up = false, as: Tag = "div", className, label, ref, children, ...rest }: HTMLAttributes<HTMLElement> & { up?: boolean; as?: "div" | "span"; label?: string; ref?: Ref<HTMLDivElement> }) {
  return (
    <Tag className={menuClass(up, className)} role="menu" aria-label={label} ref={ref as Ref<never>} {...rest}>
      {children}
    </Tag>
  );
}

/** A thin line between groups of a <Menu>. */
export function MenuSep() {
  return <span className="menu-sep" role="separator" />;
}

/** A key as it shows in buttons, tooltips and the ? help. */
export function Kbd({ children }: { children: ReactNode }) {
  return <kbd>{children}</kbd>;
}

/** An on/off switch (`input.switch`): the primary color when on. Put it inside a <label> with its text. */
export function Switch({ className, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "className"> & { className?: string }) {
  return <input type="checkbox" role="switch" className={["switch", className].filter(Boolean).join(" ")} {...rest} />;
}

export type IconName = keyof typeof I;

/** An icon from web/icons.tsx by name. With `label` it is announced (role img), else hidden from screen readers. */
export function Icon({ name, label }: { name: IconName; label?: string }) {
  const Glyph = I[name] as () => ReactNode;
  return label ? (
    <span role="img" aria-label={label} className="icon">
      <Glyph />
    </span>
  ) : (
    <span aria-hidden="true" className="icon">
      <Glyph />
    </span>
  );
}

/** The loading mark (`.spin`). */
export function Spinner({ size = "md", label = "Loading" }: { size?: "sm" | "md"; label?: string }) {
  return <span className={size === "sm" ? "spin sm" : "spin"} role="status" aria-label={label} />;
}
