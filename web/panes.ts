// Column widths of the app (sidebar, details panel, the pane right of the chat), set by dragging the dividers
// (Dividers.tsx). Pure rules, tested in panes.test.ts. Each width is a CSS variable on the root element, kept per
// device in local storage; no value means the layout's own default (styles.css).

export type PaneId = "side" | "panel" | "pane";

export const PANES: Record<PaneId, { cssVar: string; key: string; min: number; max: number; edge: "right" | "left"; label: string }> = {
  // The task list: its right edge.
  side: { cssVar: "--side-w", key: "paneW:side", min: 200, max: 520, edge: "right", label: "Sidebar width" }, // i18n-ignore: translated where shown
  // The details panel: its left edge.
  panel: { cssVar: "--panel-w", key: "paneW:panel", min: 220, max: 560, edge: "left", label: "Details panel width" }, // i18n-ignore: translated where shown
  // Preview, side pane or docked browser: its left edge.
  pane: { cssVar: "--pane-w", key: "paneW:pane", min: 320, max: 4000, edge: "left", label: "Preview width" }, // i18n-ignore: translated where shown
};

/** The chat never gets narrower than this by a drag. */
export const CHAT_MIN = 360;
/** One arrow key press; with Shift ten times as much. */
export const KEY_STEP = 16;

/** The width a drag gives: `start` width, pointer moved from `x0` to `x`, the chat as wide as `chat` at the start. */
export function dragWidth(id: PaneId, start: number, x0: number, x: number, chat: number): number {
  const p = PANES[id];
  const delta = p.edge === "right" ? x - x0 : x0 - x;
  return clampWidth(id, start + delta, start + Math.max(0, chat - CHAT_MIN));
}

/** Within the pane's own limits, and no wider than `room` (what the chat can give up), but never below the minimum. */
export function clampWidth(id: PaneId, w: number, room = Infinity): number {
  const p = PANES[id];
  return Math.round(Math.max(p.min, Math.min(p.max, room, w)));
}

/** Arrow keys on a focused divider: the arrow points where the divider moves. */
export function keyWidth(id: PaneId, start: number, key: string, shift: boolean, chat: number): number | null {
  const step = (shift ? 10 : 1) * KEY_STEP;
  if (key === "Home") return PANES[id].min;
  if (key !== "ArrowLeft" && key !== "ArrowRight") return null;
  const dir = key === "ArrowRight" ? 1 : -1;
  return dragWidth(id, start, 0, dir * step, chat);
}

/** A kept width, or null (none, or not a sane number). */
export function readWidth(id: PaneId, raw: string | null): number | null {
  const n = Number(raw);
  if (!raw || !Number.isFinite(n) || n <= 0) return null;
  return clampWidth(id, n);
}

/** The old docked-browser width (Browser.tsx before the shared dividers) is the pane's width now. Remove after 2027-06-30. */
export const OLD_DOCK_KEY = "browserDockW";
