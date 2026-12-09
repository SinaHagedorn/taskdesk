// Side chats (web/sidechats.ts): the tab strip above the chat of a task that has them. The first tab is the main chat;
// a click opens a chat, + opens a new side chat (N), × archives one (E on its chat). ⇧← / ⇧→ move between the tabs.
import type { Task } from "./api.ts";
import { needsYou } from "./view.ts";
import { serverText, useT } from "./i18n.ts";

type Props = { main: Task; sides: Task[]; current: string; onOpen: (id: string) => void; onNew?: () => void; onClose: (t: Task) => void };

export function SideTabs({ main, sides, current, onOpen, onNew, onClose }: Props) {
  const tr = useT();
  const tab = (t: Task, side: boolean) => (
    <div key={t.id} role="tab" aria-selected={t.id === current} className={`side-tab${t.id === current ? " on" : ""}`}>
      <button type="button" className="side-tab-open" onClick={() => onOpen(t.id)} data-tip={`${serverText(t.title)} · ⇧← / ⇧→`}>
        {t.busy ? <span className="spin sm" aria-label={tr("working")} /> : needsYou(t) ? <i className="side-tab-dot" aria-label={tr("needs you")} /> : null}
        <span className="side-tab-title">{serverText(t.title)}</span>
      </button>
      {side && t.status !== "archived" && (
        <button type="button" className="side-tab-x" onClick={() => onClose(t)} data-tip={tr("Archive this side chat · E")} aria-label={tr("Archive {title}", { title: t.title })}>
          ×
        </button>
      )}
    </div>
  );
  return (
    <div className="side-tabs" role="tablist" aria-label={tr("Chats of this task")}>
      {tab(main, false)}
      {sides.map((s) => tab(s, true))}
      {onNew && (
        <button type="button" className="side-tab-new" onClick={onNew} data-tip={tr("New side chat · N")} aria-label={tr("New side chat")}>
          +
        </button>
      )}
    </div>
  );
}
