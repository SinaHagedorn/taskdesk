// A dialog's frame: a modal over the app (scrim), or, inside Settings (⌘,), the right pane of that screen.
// The dialogs keep all their own state and calls; Settings only renders them inside <Embedded value>.
// This is the one dialog frame of the app (exported as `Dialog` from web/ui.tsx): a modal gets role="dialog" and
// aria-modal; give it an `aria-label` (or `aria-labelledby`) that names it.
import { createContext, useContext, useId, useLayoutEffect, useRef, type HTMLAttributes, type ReactNode, type Ref } from "react";
import { Button } from "./ui/parts.tsx";
import { useT } from "./i18n.ts";

export const Embedded = createContext(false);
export const useEmbedded = () => useContext(Embedded);

export function Surface({ className = "", onClose, children, ref, ...rest }: { className?: string; onClose: () => void; children: ReactNode; ref?: Ref<HTMLDivElement> } & Omit<HTMLAttributes<HTMLDivElement>, "className" | "children">) {
  const embedded = useEmbedded();
  const box = useRef<HTMLDivElement | null>(null);
  const titleId = useId();
  // Without a label of its own the dialog is named by its first heading.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || embedded || el.getAttribute("aria-label") || el.getAttribute("aria-labelledby")) return;
    const h = el.querySelector("h1, h2, h3");
    if (!h) return;
    if (!h.id) h.id = titleId;
    el.setAttribute("aria-labelledby", h.id);
  });
  const setRef = (el: HTMLDivElement | null) => {
    box.current = el;
    if (typeof ref === "function") ref(el);
    else if (ref) (ref as { current: HTMLDivElement | null }).current = el;
  };
  if (embedded)
    return (
      <div ref={setRef} className={`dialog embedded ${className}`} {...rest}>
        {children}
      </div>
    );
  return (
    <div className="scrim" onMouseDown={onClose}>
      <div className={`dialog ${className}`} ref={setRef} role="dialog" aria-modal="true" onMouseDown={(e) => e.stopPropagation()} {...rest}>
        {children}
      </div>
    </div>
  );
}

/** "Close esc" at the end of a dialog's bar; Settings has its own close. */
export function CloseButton({ onClose }: { onClose: () => void }) {
  const tr = useT();
  if (useEmbedded()) return null;
  return (
    <Button variant="ghost" kbd="esc" onClick={onClose}>
      {tr("Close")}
    </Button>
  );
}
