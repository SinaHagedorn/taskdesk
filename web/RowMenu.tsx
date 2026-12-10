// A row's actions for the quiet lists of Settings (Models, Places, Connectors, Your Mac).
// A wide row shows them as direct buttons; only a narrow row folds them into a ⋯ menu.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { I } from './icons.tsx';
import { useT } from './i18n.ts';
import { Menu } from './ui.tsx';

/** `keys`: the item's key, shown at its right (keyboard first). `icon`: a short sign for the direct button
 * (↑ ↓), the label then goes into its tooltip. `disabled`: shown greyed as a direct button (keeps the
 * columns of a list in line), left out of the menu. */
export type Item = { label: string; danger?: boolean; confirm?: string; keys?: string; icon?: string; disabled?: boolean; run: () => void };

/** Room the row's own content needs besides the buttons (name, badges, usage). */
const ROW_CONTENT = 720;
const buttonWidth = (it: Item) => (it.icon ? 28 : it.label.length * 6.6 + 22) + 4;

/** A row's actions: direct buttons when the row has room, else a ⋯ menu. A dangerous item asks once
 * more in place ("Remove" → "Click again to remove"). */
/** `menu`: always the ⋯ menu, also on a wide row (a card's corner). */
export function RowMenu({ items, label, menu = false }: { items: Item[]; label: string; menu?: boolean }) {
  const tr = useT();
  const [open, setOpen] = useState(false);
  const [armed, setArmed] = useState<string | null>(null);
  const [wide, setWide] = useState(true);
  const ref = useRef<HTMLSpanElement>(null);
  const need = ROW_CONTENT + items.reduce((n, it) => n + buttonWidth(it), 0);
  useLayoutEffect(() => {
    const row = ref.current?.closest('.mrow-main, .mrow') as HTMLElement | null;
    if (!row) return;
    const check = () => setWide(row.clientWidth >= need);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(row);
    return () => ro.disconnect();
  }, [need]);
  useEffect(() => {
    if (!armed || open) return;
    const t = setTimeout(() => setArmed(null), 4000);
    return () => clearTimeout(t);
  }, [armed, open]);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && (setOpen(false), setArmed(null));
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && (e.stopImmediatePropagation(), setOpen(false), setArmed(null));
    document.addEventListener('mousedown', off);
    window.addEventListener('keydown', esc, true);
    return () => (document.removeEventListener('mousedown', off), window.removeEventListener('keydown', esc, true));
  }, [open]);
  if (!items.length) return null;
  if (wide && !menu)
    return (
      <span className="rowacts" ref={ref} onMouseLeave={() => setArmed(null)}>
        {items.map((it) => (
          <button
            key={it.label}
            type="button"
            className={`rowact ${it.icon ? 'icon' : ''} ${it.danger ? 'danger' : ''} ${armed === it.label ? 'armed' : ''}`}
            disabled={it.disabled}
            aria-label={`${it.label}: ${label}`}
            data-tip={it.icon || it.keys ? `${it.label}${it.keys ? ` · ${it.keys}` : ''}` : undefined}
            onClick={(e) => {
              e.stopPropagation();
              if (it.confirm && armed !== it.label) return setArmed(it.label);
              setArmed(null);
              it.run();
            }}
          >
            {armed === it.label ? it.confirm : it.icon ?? it.label}
          </button>
        ))}
      </span>
    );
  const shown = items.filter((it) => !it.disabled);
  if (!shown.length) return null;
  return (
    <span className="rowmenu" ref={ref}>
      <button type="button" className="icon-btn sm" aria-label={tr('More for {label}', { label })} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <I.more />
      </button>
      {open && (
        <Menu as="span" className="rowmenu-list">
          {shown.map((it) => (
            <button
              key={it.label}
              type="button"
              role="menuitem"
              className={it.danger ? 'danger' : ''}
              onClick={() => {
                if (it.confirm && armed !== it.label) return setArmed(it.label);
                setOpen(false);
                setArmed(null);
                it.run();
              }}
            >
              {armed === it.label ? it.confirm : it.label}
              {it.keys && armed !== it.label && <kbd>{it.keys}</kbd>}
            </button>
          ))}
        </Menu>
      )}
    </span>
  );
}


/** True while a ⋯ menu is open: a page's own Esc handler leaves that Esc to the menu. */
export const rowMenuOpen = () => typeof document !== 'undefined' && !!document.querySelector('.rowmenu-list');
