// To-dos beside a task (web/side.ts): the whole To-dos page right of the chat, with a head to open the page on its
// own or hide it (⇧J), and a divider to drag.
import { useRef, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { I } from "./icons.tsx";
import { clampShare } from "./side.ts";
import { useT } from "./i18n.ts";

export function SidePane({
  count,
  onPage,
  onClose,
  onShare,
  children,
}: {
  /** The open to-dos, once loaded. */
  count: number | null;
  onPage: () => void;
  onClose: () => void;
  /** The side's new share of the room right of the sidebar, while the divider is dragged. */
  onShare: (share: number) => void;
  children: ReactNode;
}) {
  const tr = useT();
  const ref = useRef<HTMLElement>(null);
  const drag = (e: ReactPointerEvent) => {
    const pane = ref.current;
    const main = pane?.parentElement?.querySelector<HTMLElement>(":scope > main");
    if (!pane || !main) return;
    e.preventDefault();
    const left = main.getBoundingClientRect().left;
    const right = pane.getBoundingClientRect().right;
    document.body.classList.add("dock-dragging");
    const move = (ev: PointerEvent) => onShare(clampShare((right - ev.clientX) / (right - left)));
    const up = () => {
      document.body.classList.remove("dock-dragging");
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  return (
    <aside ref={ref} className="side-split" aria-label={tr("To-dos beside the task")}>
      <div className="dock-resize" onPointerDown={drag} onDoubleClick={() => onShare(0.5)} data-tip={tr("Drag to make it wider or narrower · double-click: half and half")} />
      <div className="sl-head">
        <span className="sl-title">To-dos</span>
        {count !== null && <span className="sl-n">{count}</span>}
        <span className="sp" />
        <button type="button" className="icon-btn" onClick={onPage} aria-label={tr("Open the whole page")} data-tip={tr("Open the whole page · G T")}>
          <I.expand />
        </button>
        <button type="button" className="icon-btn" onClick={onClose} aria-label={tr("Hide")} data-tip={tr("Hide · ⇧J")}>
          <I.close />
        </button>
      </div>
      <div className="side-split-body">{children}</div>
    </aside>
  );
}
