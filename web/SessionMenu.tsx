// Right-click menu of a session row: mark read or unread, pin, rename, archive, delete (and Move to folder with custom
// folders). Rename and Delete ask inside the menu, so no dialog opens. Styled like the folder menu (SideSort).
import { useEffect, useRef, useState } from 'react';
import { I } from './icons.tsx';
import { useT } from './i18n.ts';

export type SessionMenuProps = {
  at: { x: number; y: number };
  unread: boolean;
  pinned: boolean;
  archived: boolean;
  title: string;
  /** false: the task's person may not do it (shown greyed out). */
  can: { rename: boolean; archive: boolean; delete: boolean };
  onUnread: () => void;
  onPin: (() => void) | null;
  onRename: (title: string) => void;
  onArchive: () => void;
  onDelete: () => void;
  onFolder: (() => void) | null;
  onClose: () => void;
};

export function SessionMenu(p: SessionMenuProps) {
  const tr = useT();
  const ref = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState<'menu' | 'rename' | 'delete'>('menu');
  const [name, setName] = useState(p.title);
  const { onClose } = p;
  useEffect(() => {
    const off = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && onClose();
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && (e.stopImmediatePropagation(), onClose());
    document.addEventListener('mousedown', off);
    window.addEventListener('keydown', esc, true);
    return () => (document.removeEventListener('mousedown', off), window.removeEventListener('keydown', esc, true));
  }, [onClose]);
  // Keep the menu on screen.
  const [pos, setPos] = useState(p.at);
  useEffect(() => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    setPos({ x: Math.max(4, Math.min(p.at.x, window.innerWidth - r.width - 4)), y: Math.max(4, Math.min(p.at.y, window.innerHeight - r.height - 4)) });
  }, [p.at.x, p.at.y, step]);
  const run = (f: () => void) => () => (f(), onClose());
  const item = (label: string, icon: React.ReactNode, onClick: () => void, opts: { off?: boolean; danger?: boolean } = {}) => (
    <button type="button" role="menuitem" disabled={opts.off} className={opts.danger ? 'danger' : ''} onClick={onClick}>
      {icon}
      <span>{label}</span>
    </button>
  );
  return (
    <div className="side-sort-menu fixed row-menu" role="menu" ref={ref} style={{ left: pos.x, top: pos.y }} onContextMenu={(e) => e.preventDefault()}>
      {step === 'menu' && (
        <>
          {item(p.unread ? tr('Mark as read') : tr('Mark as unread'), p.unread ? <I.check /> : <I.message />, run(p.onUnread))}
          {p.onPin && item(p.pinned ? tr('Unpin') : tr('Pin'), <I.pin />, run(p.onPin))}
          {item(tr('Rename'), <I.pencil />, () => setStep('rename'), { off: !p.can.rename })}
          {p.onFolder && item(tr('Move to folder…'), <I.folder />, () => (p.onFolder?.(), onClose()))}
          <div className="side-sort-sep" />
          {item(p.archived ? tr('Unarchive') : tr('Archive##verb'), p.archived ? <I.unarchive /> : <I.archive />, run(p.onArchive), { off: !p.can.archive })}
          {item(tr('Delete…'), <I.trash />, () => setStep('delete'), { off: !p.can.delete, danger: true })}
        </>
      )}
      {step === 'rename' && (
        <form
          className="row-menu-form"
          onSubmit={(e) => {
            e.preventDefault();
            const t = name.trim();
            if (t && t !== p.title) p.onRename(t);
            onClose();
          }}
        >
          <div className="side-sort-label">{tr("Rename")}</div>
          <input className="side-sort-input" autoFocus value={name} onChange={(e) => setName(e.target.value)} onFocus={(e) => e.currentTarget.select()} aria-label={tr("Task name")} />
        </form>
      )}
      {step === 'delete' && (
        <div className="row-menu-form">
          <div className="side-sort-label">{tr("Delete this task for good?")}</div>
          <button type="button" role="menuitem" className="danger" onClick={run(p.onDelete)} autoFocus>
            <I.trash />
            <span>{tr("Delete")}</span>
          </button>
          <button type="button" role="menuitem" onClick={() => setStep('menu')}>
            <I.back />
            <span>{tr("Cancel")}</span>
          </button>
        </div>
      )}
    </div>
  );
}
