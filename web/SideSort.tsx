// The sidebar's filter (three lines, next to Needs you / Working / Archive): whose tasks it lists (multiplayer) and how
// it sorts them: one list (default), by group (Personal and the companies) or by the person's own folders, which they
// add and remove right in the menu. A task goes into a folder with a right click on its row (FolderPick) or by dragging
// it onto a folder's heading. Rules in web/sidesort.ts.
import { useEffect, useRef, useState } from 'react';
import type { Sidebar } from './api.ts';
import { I } from './icons.tsx';
import { useT } from './i18n.ts';
import { NO_FOLDER, addFolder, removeFolder } from './sidesort.ts';

type Who = 'mine' | 'all';

/** Closes a menu on a click outside it or Escape. */
function useClose(open: boolean, ref: React.RefObject<HTMLElement | null>, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && close();
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && (e.stopImmediatePropagation(), close());
    document.addEventListener('mousedown', off);
    window.addEventListener('keydown', esc, true);
    return () => (document.removeEventListener('mousedown', off), window.removeEventListener('keydown', esc, true));
  }, [open, ref, close]);
}

/** `groups`: how many groups the person has; Groups is offered only with two or more. */
export function SideSort({ sidebar, onChange, who, onWho, showWho, groups }: { sidebar: Sidebar; onChange: (s: Sidebar) => void; who: Who; onWho: (w: Who) => void; showWho: boolean; groups: number }) {
  const tr = useT();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  useClose(open, ref, () => setOpen(false));
  const sort = sidebar.sort === 'groups' && groups < 2 ? 'list' : sidebar.sort;
  const active = sort !== 'list' || who === 'all';
  const sorts: { id: Sidebar['sort']; label: string; tip: string }[] = [
    { id: 'list', label: tr('One list'), tip: tr('All tasks in one list') },
    ...(groups >= 2 ? [{ id: 'groups' as const, label: tr('Groups'), tip: tr('Personal and your companies, as on the To-dos page') }] : []),
    { id: 'folders', label: tr('Custom folders'), tip: tr('Your own folders; right-click a task or drag it onto a folder') },
  ];
  const add = () => {
    const next = addFolder(sidebar, name);
    if (next !== sidebar) onChange({ ...next, sort: 'folders' });
    setName('');
  };
  return (
    <div className="side-sort" ref={ref}>
      <button type="button" className={`side-sort-btn ${active ? 'on' : ''}`} aria-label={tr("Sort and filter tasks")} aria-haspopup="menu" aria-expanded={open} data-tip={tr("Sort and filter tasks")} onClick={() => setOpen((o) => !o)}>
        <I.filter />
      </button>
      {open && (
        <div className="side-sort-menu" role="menu">
          {showWho && (
            <>
              <div className="side-sort-label">{tr("Show")}</div>
              {(['mine', 'all'] as const).map((w) => (
                <button type="button" key={w} role="menuitemradio" aria-checked={who === w} className={who === w ? 'on' : ''} onClick={() => onWho(w)}>
                  {w === 'all' ? <I.people /> : <I.user />}
                  <span>{w === 'all' ? tr('Everyone') : tr('Only mine')}</span>
                  {who === w && <span className="side-sort-check"><I.check /></span>}
                </button>
              ))}
              <div className="side-sort-sep" />
            </>
          )}
          <div className="side-sort-label">{tr("Sort into")}</div>
          {sorts.map((s) => (
            <button type="button" key={s.id} role="menuitemradio" aria-checked={sort === s.id} className={sort === s.id ? 'on' : ''} data-tip={s.tip} onClick={() => onChange({ ...sidebar, sort: s.id })}>
              {s.id === 'folders' ? <I.folder /> : s.id === 'groups' ? <I.people /> : <I.filter />}
              <span>{s.label}</span>
              {sort === s.id && <span className="side-sort-check"><I.check /></span>}
            </button>
          ))}
          {sidebar.sort === 'folders' && (
            <div className="side-sort-folders">
              {sidebar.folders.map((f) => (
                <div className="side-sort-folder" key={f}>
                  <span>{f}</span>
                  <button type="button" className="icon-btn sm" aria-label={tr("Remove folder {name}", { name: f })} data-tip={tr("Remove the folder (its tasks stay)")} onClick={() => onChange(removeFolder(sidebar, f))}>
                    <I.close />
                  </button>
                </div>
              ))}
              <input
                className="side-sort-input"
                value={name}
                placeholder={tr("New folder… ↵")}
                maxLength={40}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') (e.preventDefault(), add());
                }}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** A right click on a sidebar row while the list shows folders: which folder the task goes into. */
export function FolderPick({ at, sidebar, taskId, onMove, onClose }: { at: { x: number; y: number }; sidebar: Sidebar; taskId: string; onMove: (folder: string | null) => void; onClose: () => void }) {
  const tr = useT();
  const ref = useRef<HTMLDivElement>(null);
  useClose(true, ref, onClose);
  const cur = sidebar.taskFolders[taskId] ?? null;
  return (
    <div className="side-sort-menu fixed" role="menu" ref={ref} style={{ left: at.x, top: at.y }}>
      <div className="side-sort-label">{tr("Move to folder")}</div>
      {[...sidebar.folders, null].map((f) => (
        <button type="button" key={f ?? ''} role="menuitemradio" aria-checked={cur === f} className={cur === f ? 'on' : ''} onClick={() => (onMove(f), onClose())}>
          <I.folder />
          <span>{f ?? tr(NO_FOLDER)}</span>
          {cur === f && <span className="side-sort-check"><I.check /></span>}
        </button>
      ))}
    </div>
  );
}
