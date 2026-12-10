// A list reordered by dragging (the AI models page's provider list: the order Automatic tries the subscriptions in).
// A mouse lifts an item after a few pixels, a finger after a long press; the others slide aside and the numbers follow
// live. Or move the focused item with ⌥↑ ⌥↓ (⌥← ⌥→ too). `auto`: the order is live (Most room left), not draggable.
// Plain pointer events; prefers-reduced-motion turns the sliding off. Rules in suborder.ts (tested).
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { I } from "./icons.tsx";
import { dropIndex, moveTo } from "./suborder.ts";

type Box = { x: number; y: number; w: number; h: number };
type Drag = {
  id: string;
  from: number;
  pointer: number;
  touch: boolean;
  started: boolean;
  timer: number | null;
  sx: number;
  sy: number;
  px: number;
  py: number;
  slots: Box[];
};

const LONG_PRESS = 350;
const reduced = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const boxOf = (el: HTMLElement): Box => ({ x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight });

/** The number of a place in the list; it turns into a grip on hover or focus while the list can be dragged. */
export function RankMark({ n, auto }: { n: number; auto: boolean }) {
  return (
    <span className="drank">
      <span className="drank-num">{n}</span>
      {!auto && (
        <span className="drank-grip">
          <I.grip />
        </span>
      )}
    </span>
  );
}

export function DragList({ ids, auto, onOrder, label, className = "", render }: { ids: string[]; auto: boolean; onOrder: (ids: string[]) => void; label: string; className?: string; render: (id: string, place: number) => ReactNode }) {
  const list = useRef<HTMLOListElement>(null);
  const drag = useRef<Drag | null>(null);
  const [preview, setPreview] = useState<{ id: string; order: string[] } | null>(null);
  const before = useRef(new Map<string, { x: number; y: number }>());
  const refocus = useRef<string | null>(null);
  const shown = preview?.order ?? ids;
  // The latest order while dragging, for the window's listeners (a render's closure would be stale).
  const previewRef = useRef(preview);
  previewRef.current = preview;
  // The window's listeners of the drag in progress. Not pointer capture: React moves the chip in the DOM as the order
  // changes, and the browser drops the capture of a moved element, which ended the drag in the middle of it.
  const unlisten = useRef<(() => void) | null>(null);
  useEffect(() => () => unlisten.current?.(), []);

  const chips = () => Array.from(list.current?.children ?? []) as HTMLElement[];
  /** FLIP, first step: where every chip is before the order changes. */
  const remember = () => chips().forEach((li) => before.current.set(li.dataset.id!, { x: li.offsetLeft, y: li.offsetTop }));
  /** The dragged chip follows the pointer from wherever its slot is now. */
  const follow = () => {
    const d = drag.current;
    const li = d && chips().find((x) => x.dataset.id === d.id);
    if (!d?.started || !li) return;
    const home = d.slots[d.from];
    li.style.transform = `translate(${home.x + d.px - d.sx - li.offsetLeft}px, ${home.y + d.py - d.sy - li.offsetTop}px) scale(1.04)`;
  };

  // FLIP, last step: each chip that moved starts where it was and slides to its new place.
  useLayoutEffect(() => {
    const slide = !reduced();
    for (const li of chips()) {
      const id = li.dataset.id!;
      const was = before.current.get(id);
      if (!was || (drag.current?.started && drag.current.id === id)) continue;
      const dx = was.x - li.offsetLeft;
      const dy = was.y - li.offsetTop;
      if (!slide || (!dx && !dy)) continue;
      li.style.transition = "none";
      li.style.transform = `translate(${dx}px, ${dy}px)`;
      requestAnimationFrame(() => ((li.style.transition = ""), (li.style.transform = "")));
    }
    before.current.clear();
    follow();
    if (refocus.current) {
      chips().find((x) => x.dataset.id === refocus.current)?.querySelector<HTMLElement>("button, [tabindex]")?.focus();
      refocus.current = null;
    }
  }, [shown.join()]); // eslint-disable-line react-hooks/exhaustive-deps

  // A finger that dragged must not scroll the page: touchmove is cancelled while a chip is lifted.
  useEffect(() => {
    const el = list.current;
    if (!el) return;
    const stop = (e: TouchEvent) => drag.current?.started && e.preventDefault();
    el.addEventListener("touchmove", stop, { passive: false });
    return () => el.removeEventListener("touchmove", stop);
  }, []);

  const lift = () => {
    const d = drag.current;
    if (!d) return;
    d.started = true;
    d.slots = chips().map(boxOf);
    if (d.touch) navigator.vibrate?.(8);
    previewRef.current = { id: d.id, order: ids };
    setPreview(previewRef.current);
    follow();
  };
  const end = (commit: boolean) => {
    const d = drag.current;
    if (!d) return;
    if (d.timer) clearTimeout(d.timer);
    drag.current = null;
    unlisten.current?.();
    unlisten.current = null;
    const li = chips().find((x) => x.dataset.id === d.id);
    if (!d.started) return;
    // The click that ends a drag is not a click on the item (it would select it).
    const swallow = (ev: MouseEvent) => (ev.stopPropagation(), ev.preventDefault());
    window.addEventListener("click", swallow, true);
    setTimeout(() => window.removeEventListener("click", swallow, true), 0);
    if (li) {
      // Settle into its slot: from where the pointer left it to its place.
      li.style.transition = reduced() ? "none" : "";
      li.style.transform = "";
    }
    const order = previewRef.current?.order ?? ids;
    if (!commit && order.join() !== ids.join()) remember();
    setPreview(null);
    if (commit && order.join() !== ids.join()) onOrder(order);
  };

  const down = (e: PointerEvent<HTMLLIElement>, id: string, i: number) => {
    if (auto || e.button !== 0 || drag.current) return;
    const touch = e.pointerType !== "mouse";
    const box = list.current!.getBoundingClientRect();
    drag.current = { id, from: i, pointer: e.pointerId, touch, started: false, timer: null, sx: e.clientX - box.left, sy: e.clientY - box.top, px: e.clientX - box.left, py: e.clientY - box.top, slots: [] };
    const pointer = e.pointerId;
    const onMove = (ev: globalThis.PointerEvent) => handlers.current.move(ev);
    const onUp = (ev: globalThis.PointerEvent) => ev.pointerId === pointer && handlers.current.end(true);
    const onCancel = (ev: globalThis.PointerEvent) => ev.pointerId === pointer && handlers.current.end(false);
    const onKey = (ev: globalThis.KeyboardEvent) => ev.key === "Escape" && (ev.preventDefault(), ev.stopPropagation(), handlers.current.end(false));
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("keydown", onKey, true);
    unlisten.current = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("keydown", onKey, true);
    };
    if (touch) drag.current.timer = window.setTimeout(lift, LONG_PRESS);
  };
  const move = (e: globalThis.PointerEvent) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointer) return;
    const box = list.current!.getBoundingClientRect();
    d.px = e.clientX - box.left;
    d.py = e.clientY - box.top;
    const far = Math.hypot(d.px - d.sx, d.py - d.sy);
    if (!d.started) {
      // A finger that moves before the long press scrolls instead; a mouse lifts the chip after a few pixels.
      if (d.touch) return far > 8 && end(false);
      if (far < 4) return;
      lift();
    }
    e.preventDefault();
    const order = moveTo(ids, d.from, dropIndex(d.slots, d.px, d.py));
    if (order.join() !== (previewRef.current?.order ?? ids).join()) {
      remember();
      previewRef.current = { id: d.id, order };
      setPreview(previewRef.current);
    } else follow();
  };
  const handlers = useRef({ move, end });
  handlers.current = { move, end };
  const key = (e: KeyboardEvent<HTMLLIElement>, i: number, id: string) => {
    const back = e.key === "ArrowLeft" || e.key === "ArrowUp";
    if (auto || !e.altKey || (!back && e.key !== "ArrowRight" && e.key !== "ArrowDown")) return;
    e.preventDefault();
    e.stopPropagation();
    const order = moveTo(ids, i, i + (back ? -1 : 1));
    if (order === ids) return;
    remember();
    refocus.current = id;
    onOrder(order);
  };

  return (
    <ol ref={list} role="none" className={`dlist ${className} ${auto ? "auto" : ""} ${preview ? "dragging" : ""}`} aria-label={label}>
      {shown.map((id, i) => (
        <li
          key={id}
          role="none"
          data-id={id}
          className={`dlist-item ${preview?.id === id ? "lifted" : ""}`}
          onPointerDown={(e) => down(e, id, ids.indexOf(id))}
          onContextMenu={(e) => drag.current?.touch && e.preventDefault()}
          onKeyDown={(e) => key(e, ids.indexOf(id), id)}
        >
          {render(id, i + 1)}
        </li>
      ))}
    </ol>
  );
}
