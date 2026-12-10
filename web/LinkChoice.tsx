// Server mode: where a link opens (the server browser or the browser on this device) and how long to remember it.
// Used by the link chips on cards (Chat.tsx) and the link picker (L).
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Link } from "./api.ts";
import { I } from "./icons.tsx";
import { useT } from "./i18n.ts";
import { openLinkAs, rememberLinkChoice, type LinkHow, type LinkRemember } from "./links.ts";

const hostOf = (u: string) => {
  try {
    return new URL(u).host;
  } catch {
    return u;
  }
};

/** Where to open a link: two choices (1 / 2) and how long to remember it. */
/** onClose: the popup goes away (Esc, a click outside); onDone: also after the link opened (the link picker closes too). */
export function LinkChoicePopup({ link, rect, onClose, onDone }: { link: Link; rect: DOMRect; onClose: () => void; onDone?: () => void }) {
  const tr = useT();
  const [remember, setRemember] = useState<LinkRemember>("once");
  const ref = useRef<HTMLDivElement>(null);
  const go = (how: LinkHow) => {
    rememberLinkChoice(how, remember);
    openLinkAs(link.url, how);
    onClose();
    onDone?.();
  };
  const goRef = useRef(go);
  goRef.current = go;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "Escape") onClose();
      else if (e.key === "1" || e.key === "b") goRef.current("server");
      else if (e.key === "2" || e.key === "c") goRef.current("here");
      else if (e.key === "r") setRemember((r) => (r === "once" ? "session" : r === "session" ? "forever" : "once"));
      else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("mousedown", onDown, true);
    window.addEventListener("resize", onClose);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("mousedown", onDown, true);
      window.removeEventListener("resize", onClose);
    };
  }, [onClose]);
  const width = 340;
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
  const below = rect.bottom + 6 + 230 < window.innerHeight;
  const style = below ? { left, top: rect.bottom + 6, width } : { left, bottom: window.innerHeight - rect.top + 6, width };
  return createPortal(
    <div ref={ref} className="link-choice" style={style} role="dialog" aria-label={tr("Open link")}>
      <div className="lch-head">
        <span className="lch-title">{link.label}</span>
        <span className="lch-host">{hostOf(link.url)}</span>
      </div>
      <button type="button" className="lch-opt" onClick={() => go("server")} autoFocus>
        <I.server />
        <span className="lch-text">
          <b>{tr("Server browser")}</b>
          <small>{tr("The server’s sign-ins, what the agent sees")}</small>
        </span>
        <kbd>1</kbd>
      </button>
      <button type="button" className="lch-opt" onClick={() => go("here")}>
        <I.laptop />
        <span className="lch-text">
          <b>{tr("Your browser on this device")}</b>
          <small>{tr("A new tab with your own sign-ins")}</small>
        </span>
        <kbd>2</kbd>
      </button>
      <div className="lch-remember" role="radiogroup" aria-label={tr("Remember")} data-tip={tr("R switches")}>
        <span>{tr("Remember")}</span>
        {(["once", "session", "forever"] as const).map((r) => (
          <button key={r} type="button" role="radio" aria-checked={remember === r} className={remember === r ? "on" : ""} onClick={() => setRemember(r)}>
            {r === "once" ? tr("Only now") : r === "session" ? tr("This session") : tr("Always")}
          </button>
        ))}
      </div>
    </div>,
    document.body,
  );
}
