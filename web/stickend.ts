// Keeping the chat at its end while the person has not scrolled up (Chat.tsx). Each new event, streamed delta or image
// asked for it right after React wrote the page: reading scrollHeight then forced a layout at once, several times a
// frame while an agent wrote. Now every ask of a frame becomes one step in the next animation frame, which reads the
// size first and only then sets the scroll position (one layout, no read after a write). Tested in stickend.test.ts.

type Box = { scrollTop: number; scrollHeight: number };

const asked = new WeakMap<object, () => boolean>();

/** Scroll `el` to its end in the next frame, if `stuck()` still says so then. Several asks in one frame run once. */
export function stickToEnd(el: Box | null | undefined, stuck: () => boolean, frame: (cb: () => void) => unknown = requestAnimationFrame): void {
  if (!el) return;
  const waiting = asked.has(el);
  asked.set(el, stuck);
  if (waiting) return;
  frame(() => {
    const ok = asked.get(el);
    asked.delete(el);
    if (!ok?.()) return;
    const end = el.scrollHeight;
    if (el.scrollTop !== end) el.scrollTop = end;
  });
}
