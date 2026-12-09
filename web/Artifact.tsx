// claude.ai artifacts: a card in the chat and a preview pane next to the chat.
// The pane is an Electron <webview> with its own persistent claude.ai session. The person signs in there once,
// or copies the claude.ai sign-in of a Chrome profile into it (desktop app, through window.taskdeskApp;
// only the Mac's Chrome profiles can be read: Chrome on Windows binds its cookies to Chrome itself).
// claude.ai blocks iframes (CSP frame-ancestors), so outside the desktop app "View" opens Chrome.
import { createElement, useEffect, useRef, useState } from "react";
import type { Link } from "./api.ts";
import { I } from "./icons.tsx";
import { Select } from "./ui.tsx";
import { linkTarget } from "./mode.ts";
import { openLink, PREVIEW_OK, previewNavKey } from "./links.ts";
import { FrameHost, framePlace, frameShot, frameSrc, isFilePreview } from "./framehost.ts";
import { pickScript, type Picked } from "./picker.ts";
import { isTyping } from "./typing.ts";
import { t, useT, useTN } from "./i18n.ts";

/** A picked element for a task's reply box (Chat listens): `{ taskId, pick, file }`, `file` its screenshot or null. */
export const PICKED_EVENT = "taskdesk:picked";
/** P, ⌘K "Pick an element in the preview": the shown preview starts or stops picking. */
export const ELEMENT_PICK = "taskdesk:element-pick";
export type PickedDetail = { taskId: string; pick: Picked; file: File | null; note?: string };

export const inElectron = navigator.userAgent.includes("Electron");

type ChromeProfile = { dir: string; name: string; lastUsed: boolean };
type ChromeImport = {
  chromeProfiles: () => Promise<ChromeProfile[]>;
  useChromeSignIn: (dir: string) => Promise<{ ok: boolean; count?: number; error?: string }>;
};
// Only the desktop app on macOS has these two calls (electron/preload.cjs ONLY_ON): elsewhere the pane shows no Chrome row.
const app = (window as Window & { taskdeskApp?: Partial<ChromeImport> }).taskdeskApp;
const desktop: ChromeImport | undefined = app?.chromeProfiles && app.useChromeSignIn ? (app as ChromeImport) : undefined;

/** Copy the claude.ai sign-in of a Chrome profile into the preview session. */
function ChromeSignIn({ onDone }: { onDone: (profile: string) => void }) {
  const tr = useT();
  const [profiles, setProfiles] = useState<ChromeProfile[] | null>(null);
  const [dir, setDir] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    desktop
      ?.chromeProfiles()
      .then((list) => {
        if (!live) return;
        setProfiles(list);
        setDir(list[0]?.dir ?? "");
      })
      .catch(() => live && setProfiles([]));
    return () => {
      live = false;
    };
  }, []);

  if (!desktop) return null;
  if (!profiles) return <span className="preview-signin muted">{tr("Looking for Chrome sign-ins…")}</span>;
  if (!profiles.length) return <span className="preview-signin muted">{tr("No Chrome profile is signed in to claude.ai.")}</span>;

  const go = async () => {
    setBusy(true);
    setError("");
    const r = await desktop.useChromeSignIn(dir).catch((e: unknown) => ({ ok: false, error: String(e) }));
    setBusy(false);
    if (r.ok) onDone(profiles.find((p) => p.dir === dir)?.name ?? dir);
    else setError(r.error || tr("The sign-in could not be copied."));
  };

  return (
    <span className="preview-signin">
      <span>{tr("Use the sign-in of Chrome profile")}</span>
      <Select value={dir} onChange={setDir} disabled={busy} ariaLabel={tr("Chrome profile")} options={profiles.map((p) => ({ value: p.dir, label: p.lastUsed ? tr("{name} (last used)", { name: p.name }) : p.name }))} />
      <button type="button" className="btn sm primary" onClick={go} disabled={busy || !dir}>
        {busy ? tr("Copying…") : tr("Use Chrome sign-in")}
      </button>
      {busy && <span className="preview-hint">{tr("If macOS asks for Keychain access, click “Allow”, not “Always Allow”.")}</span>}
      {error && <span className="preview-error">{error}</span>}
    </span>
  );
}

const ARTIFACT_RE =
  /^https:\/\/(?:claude\.ai\/(?:artifact|artifacts|public\/artifacts)\/|(?:[\w-]+\.)?claude\.site\/artifacts?\/)[\w-]+/i;
const URL_RE =
  /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)|(https?:\/\/[^\s)<>"'`\]]+)/g;

export const isArtifact = (url: string) => ARTIFACT_RE.test(url);

/** A tailnet page over https: a browser can show it in an <iframe> too (claude.ai refuses frames; localhost is not
 *  this device's, and an https page cannot frame http). */
const TAILNET = /^https:\/\/[\w-]+\.[\w-]+\.ts\.net(:\d+)?(\/|$)/;
/** In an <iframe> (not the desktop app's webview): a task's files everywhere, tailnet pages in a browser. */
const inFrame = (url: string) => isFilePreview(url) || (!inElectron && TAILNET.test(url));
/** A task's files (/preview/…) show in every client, tailnet pages in a browser too; the rest only in the desktop
 *  app's webview (links.ts `PREVIEW_OK`). */
export const canPreview = (url: string) => inFrame(url) || (inElectron && PREVIEW_OK.test(url));

const shortId = (url: string) =>
  url.replace(/[?#].*$/, "").split("/").filter(Boolean).pop() ?? "";

/** Artifact links of a message: card links first, then links in its text. One entry per artifact. */
export function artifactsIn(links: Link[], ...texts: (string | undefined)[]): Link[] {
  const out = new Map<string, Link>();
  for (const l of links) if (isArtifact(l.url) && !out.has(l.url)) out.set(l.url, l);
  for (const text of texts) {
    for (const m of (text ?? "").matchAll(URL_RE)) {
      const url = (m[2] ?? m[3]).replace(/[.,;:]+$/, "");
      if (isArtifact(url) && !out.has(url))
        out.set(url, { label: m[1] ?? "", url });
    }
  }
  return [...out.values()];
}

export type Preview = Link;

/** Opens the preview pane (App listens). Outside the Mac app the artifact opens in Chrome. */
export function viewArtifact(l: Link) {
  if (!inElectron && !inFrame(l.url)) {
    openLink(l.url);
    return;
  }
  window.dispatchEvent(new CustomEvent("taskdesk:artifact", { detail: l }));
}

/** "Open in Chrome" or "Open in the server browser" (mode.ts `linkTarget`), one key each. */
const openIn = (tr: (key: string) => string) => (linkTarget() === "Chrome" ? tr("Open in Chrome") : tr("Open in the server browser"));

export function ArtifactCards({ items }: { items: Link[] }) {
  const tr = useT();
  if (!items.length) return null;
  return (
    <div className="artifacts">
      {items.map((a) => (
        <div className="artifact-card" key={a.url}>
          <span className="artifact-icon">
            <I.artifact />
          </span>
          <button
            type="button"
            className="artifact-main"
            onClick={() => viewArtifact(a)}
            title={a.url}
          >
            <span className="artifact-title">
              {a.label && a.label !== a.url ? a.label : tr("Claude artifact")}
            </span>
            {/* i18n-ignore */}
            <span className="artifact-sub">claude.ai · {shortId(a.url)}</span>
          </button>
          <button
            type="button"
            className="btn primary sm"
            onClick={() => viewArtifact(a)}
            data-tip={inElectron ? tr("Show next to the chat") : openIn(tr)}
          >
            {tr("View")}
          </button>
          <a
            className="icon-btn"
            href={a.url}
            target="_blank"
            rel="noreferrer"
            data-here=""
            data-tip={openIn(tr)}
          >
            <I.external />
          </a>
        </div>
      ))}
    </div>
  );
}

/** ⌘K "Preview: full screen" toggles the open preview through this event. */
export const PREVIEW_FULL = "taskdesk:preview-full";

type WebviewEl = HTMLElement & {
  reload: () => void;
  getURL: () => string;
  canGoBack: () => boolean;
  goBack: () => void;
  canGoForward: () => boolean;
  goForward: () => void;
  loadURL: (url: string) => Promise<void>;
  executeJavaScript: (code: string, userGesture?: boolean) => Promise<unknown>;
  capturePage: (rect?: { x: number; y: number; width: number; height: number }) => Promise<{ toDataURL: () => string; isEmpty: () => boolean }>;
  focus: () => void;
};

/** The screenshot of a picked element: what is in view of it, with a little room around, as a PNG file. */
async function shotOf(wv: WebviewEl, p: Picked, n: number): Promise<File | null> {
  const v = p.visible;
  if (!v) return null;
  try {
    // The page took its overlay away; let it paint once more before the picture.
    await wv.executeJavaScript("new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(1))))");
    const pad = 6;
    const x = Math.max(0, v.x - pad);
    const y = Math.max(0, v.y - pad);
    const rect = { x, y, width: Math.min(p.viewport.width - x, v.width + pad * 2), height: Math.min(p.viewport.height - y, v.height + pad * 2) };
    if (rect.width < 1 || rect.height < 1) return null;
    const img = await wv.capturePage(rect);
    if (img.isEmpty()) return null;
    const blob = await (await fetch(img.toDataURL())).blob();
    return new File([blob], `element-${n}.png`, { type: "image/png" });
  } catch {
    return null;
  }
}


/** `onFail`: whether the page failed to load (App forgets such a preview on close, so no chip points to a dead page). */
export function ArtifactPane({ preview, onClose, hidden, onFail, taskId }: { preview: Preview; onClose: () => void; hidden?: boolean; onFail?: (failed: boolean) => void; taskId: string }) {
  const tr = useT();
  const tn = useTN();
  const ref = useRef<WebviewEl | null>(null);
  const [title, setTitle] = useState(preview.label || t("Claude artifact"));
  const shown = canPreview(preview.url);
  // A task's files: an <iframe> that talks with the page's own script (framehost.ts), not a webview.
  const framed = inFrame(preview.url);
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const [frameUrl, setFrameUrl] = useState("");
  const [frameKey, setFrameKey] = useState(0);
  const host = useRef<FrameHost | null>(null);
  // The page has Taskdesk's script (an HTML page; not a PDF or an image): only then can it pick.
  const [talks, setTalks] = useState(false);
  const [loading, setLoading] = useState(shown);
  const [signIn, setSignIn] = useState(false);
  const [account, setAccount] = useState(false);
  const [done, setDone] = useState("");
  // Where the page is: Back, Forward and Start page (the page the agent opened) are on only when they lead somewhere.
  const [nav, setNav] = useState({ back: false, forward: false, away: false });
  // The page did not load (its server is down, a wrong port): say so instead of a blank pane.
  const [failed, setFailed] = useState("");
  // Electron throws when reload() runs before the webview emitted dom-ready. Each new webview (a new address) starts
  // not ready; a Reload before then waits (only one) and runs at dom-ready, and the Reload button is off until then.
  const [ready, setReady] = useState(false);
  const pending = useRef(false);
  const reload = () => {
    if (framed) {
      // The sandboxed page is another origin: load its address again (the iframe anew when it is the start page).
      const f = frameRef.current;
      if (f && frameUrl && frameUrl !== new URL(frameSrc(preview.url), location.href).href) f.src = frameUrl;
      else setFrameKey((k) => k + 1);
      return;
    }
    const wv = ref.current;
    if (!wv) return;
    if (!ready) {
      pending.current = true;
      return;
    }
    try {
      wv.reload();
    } catch {
      pending.current = true;
    }
  };
  useEffect(() => {
    onFail?.(!!failed);
  }, [failed, onFail]);

  // The element picker (picker.ts): P or the pointer button; a click in the page puts the element into the reply box.
  // Each run has its number: a page that navigates away mid-pick never answers, and a late answer of an old run is dropped.
  const [picking, setPicking] = useState(false);
  const run = useRef(0);
  const picked = useRef(0);
  // After each pick: the comment field right at it (like a comment on a design). ↵ adds the pick with the comment to the
  // reply box (the comment may stay empty), esc drops this pick. Picking goes on until Done, P or esc in the page.
  const [ask, setAsk] = useState<{ pick: Picked; done: (note: string | null) => void } | null>(null);
  const askRef = useRef(ask);
  askRef.current = ask;
  const askNote = (pick: Picked) => new Promise<string | null>((done) => setAsk({ pick, done: (note) => (setAsk(null), done(note)) }));
  const stopPick = () => {
    if (!run.current) return;
    run.current = 0;
    setPicking(false);
    ask?.done(null);
    if (framed) host.current?.stop();
    else void ref.current?.executeJavaScript(pickScript({ stop: true })).catch(() => {});
  };
  const startPick = async () => {
    if (framed) return startFramePick();
    const wv = ref.current;
    if (!wv || !ready || run.current) return;
    const mine = Date.now();
    run.current = mine;
    setPicking(true);
    try {
      wv.focus();
      for (;;) {
        const got = (await wv.executeJavaScript(pickScript(), true)) as Picked | null;
        if (run.current !== mine || !got) break;
        const file = await shotOf(wv, got, picked.current + 1);
        const note = await askNote(got);
        if (run.current !== mine) break;
        if (note !== null) {
          picked.current++;
          window.dispatchEvent(new CustomEvent<PickedDetail>(PICKED_EVENT, { detail: { taskId, pick: got, file, note } }));
        }
        // The keys go back to the page (↑ ↓, Enter, Esc) for the next pick.
        setTimeout(() => run.current === mine && wv.focus(), 60);
      }
    } catch {
      // The page went away (navigated, closed): nothing was picked.
    } finally {
      if (run.current === mine) {
        run.current = 0;
        setPicking(false);
      }
    }
  };
  const startFramePick = async () => {
    const h = host.current;
    const f = frameRef.current;
    if (!h || !f || !ready || !talks || run.current) return;
    const mine = Date.now();
    run.current = mine;
    setPicking(true);
    try {
      h.focus();
      for (;;) {
        const got = await h.pick();
        if (run.current !== mine || !got) break;
        // The picture first: frameShot takes it from the window, the comment field must not be in it.
        const file = await frameShot(f, got, picked.current + 1);
        const note = await askNote(got);
        if (run.current !== mine) break;
        if (note !== null) {
          picked.current++;
          window.dispatchEvent(new CustomEvent<PickedDetail>(PICKED_EVENT, { detail: { taskId, pick: got, file, note } }));
        }
        setTimeout(() => run.current === mine && h.focus(), 60);
      }
    } finally {
      if (run.current === mine) {
        run.current = 0;
        setPicking(false);
      }
    }
  };
  // The iframe's talk: its title and address; a new page ends a running pick (its answer never comes).
  useEffect(() => {
    if (!framed) return;
    const h = new FrameHost(() => frameRef.current, {
      onPage: (t, said) => {
        // The page says where it is; it could say anything (a javascript: address for Reload or Open). Only an
        // address under this preview's own token counts.
        const u = framePlace(preview.url, said);
        if (!u) return;
        setTalks(true);
        if (t) setTitle(t.slice(0, 200));
        setFrameUrl((old) => {
          if (old && old.split("#")[0] !== u.split("#")[0] && run.current) {
            run.current = 0;
            setPicking(false);
            h.stop();
          }
          return u;
        });
      },
    });
    host.current = h;
    return () => {
      h.dispose();
      host.current = null;
    };
  }, [framed, preview.url]);
  useEffect(() => {
    if (!framed) return;
    setNav({ back: false, forward: false, away: !!frameUrl && frameUrl.split("#")[0] !== new URL(frameSrc(preview.url), location.href).href.split("#")[0] });
  }, [framed, frameUrl, preview.url]);

  const pickRef = useRef({ startPick, stopPick });
  pickRef.current = { startPick, stopPick };
  const togglePick = () => (run.current ? pickRef.current.stopPick() : void pickRef.current.startPick());
  // P (App) toggles it on the shown preview; Esc in Taskdesk's own page stops it too (in the page the picker has its own).
  useEffect(() => {
    if (hidden || !shown) return;
    const onToggle = () => (run.current ? pickRef.current.stopPick() : void pickRef.current.startPick());
    window.addEventListener(ELEMENT_PICK, onToggle);
    return () => window.removeEventListener(ELEMENT_PICK, onToggle);
  }, [hidden, shown]);
  useEffect(() => {
    if (!picking) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      // In the comment field: only that pick goes; picking goes on.
      if (askRef.current) askRef.current.done(null);
      else pickRef.current.stopPick();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [picking]);
  // Hidden (another task) or another page: the pick ends.
  useEffect(() => {
    if (hidden) pickRef.current.stopPick();
  }, [hidden]);
  useEffect(() => () => pickRef.current.stopPick(), [preview.url]);

  // A new page starts with its label; the same page with a new label keeps the title its page told (a file preview).
  const lastUrl = useRef("");
  useEffect(() => {
    const same = lastUrl.current === preview.url;
    lastUrl.current = preview.url;
    if (same && framed && talks) return;
    setTitle(preview.label || "Claude artifact");
    if (!same) setLoading(canPreview(preview.url));
  }, [preview.url, preview.label]);

  useEffect(() => {
    setReady(false);
    pending.current = false;
    if (framed) {
      setFrameUrl("");
      return;
    }
    const wv = ref.current;
    if (!wv) return;
    const onReady = () => {
      setReady(true);
      if (!pending.current) return;
      pending.current = false;
      try {
        wv.reload();
      } catch {
        // detached again
      }
    };
    const onTitle = (e: Event) => {
      const t = String((e as Event & { title?: string }).title ?? "");
      const login = /anmeld|log ?in|sign ?in/i.test(t);
      setSignIn(login);
      if (t && !login && !/^claude( artifact)?$/i.test(t.trim())) setTitle(t.replace(/\s*[|–-]\s*Claude$/, ""));
    };
    const onStart = () => {
      setLoading(true);
      setFailed("");
      // A new page: a running pick is gone with the old one.
      if (run.current) {
        run.current = 0;
        setPicking(false);
      }
    };
    const sync = () => {
      try {
        const url = wv.getURL();
        setNav({ back: wv.canGoBack(), forward: wv.canGoForward(), away: !!url && url !== preview.url });
      } catch {
        // not attached yet
      }
    };
    const onStop = () => {
      setLoading(false);
      sync();
    };
    // -3 is an aborted load (a redirect or a new navigation), not a failure.
    const onFail = (e: Event) => {
      const f = e as Event & { errorCode?: number; errorDescription?: string; isMainFrame?: boolean };
      if (f.isMainFrame === false || f.errorCode === -3) return;
      setFailed(f.errorDescription || "the page did not load");
    };
    wv.addEventListener("dom-ready", onReady);
    wv.addEventListener("page-title-updated", onTitle);
    wv.addEventListener("did-start-loading", onStart);
    wv.addEventListener("did-stop-loading", onStop);
    wv.addEventListener("did-fail-load", onFail);
    wv.addEventListener("did-navigate", sync);
    wv.addEventListener("did-navigate-in-page", sync);
    return () => {
      wv.removeEventListener("dom-ready", onReady);
      wv.removeEventListener("did-navigate", sync);
      wv.removeEventListener("did-navigate-in-page", sync);
      wv.removeEventListener("page-title-updated", onTitle);
      wv.removeEventListener("did-start-loading", onStart);
      wv.removeEventListener("did-stop-loading", onStop);
      wv.removeEventListener("did-fail-load", onFail);
    };
  }, [preview.url]);

  const go = (to: "back" | "forward" | "start") => {
    if (framed) {
      if (to === "start") setFrameKey((k) => k + 1);
      return;
    }
    const wv = ref.current;
    if (!wv) return;
    try {
      if (to === "back" && wv.canGoBack()) wv.goBack();
      else if (to === "forward" && wv.canGoForward()) wv.goForward();
      else if (to === "start") void wv.loadURL(preview.url).catch(() => {});
    } catch {
      // not attached yet
    }
  };
  const goRef = useRef(go);
  goRef.current = go;
  // Full screen (the expand button, ⇧V): the pane covers the whole window; Esc or the button again ends it.
  const [full, setFull] = useState(false);
  useEffect(() => {
    if (hidden) setFull(false);
  }, [hidden, preview.url]);
  useEffect(() => {
    if (hidden) return;
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e)) return;
      if (e.key === "V" && e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        e.stopImmediatePropagation();
        setFull((f) => !f);
      } else if (e.key === "Escape" && full && !document.querySelector("dialog[open], .modal, .palette")) {
        e.preventDefault();
        e.stopImmediatePropagation();
        setFull(false);
      }
    };
    const onToggle = () => setFull((f) => !f);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener(PREVIEW_FULL, onToggle);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener(PREVIEW_FULL, onToggle);
    };
  }, [hidden, full]);
  useEffect(() => {
    if (hidden || !shown) return;
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e)) return;
      const to = previewNavKey(e);
      if (!to) return;
      e.preventDefault();
      goRef.current(to);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [hidden, shown]);

  const current = () => {
    if (framed) return frameUrl || new URL(frameSrc(preview.url), location.href).href;
    try {
      return ref.current?.getURL() || preview.url;
    } catch {
      return preview.url;
    }
  };

  return (
    <aside className={`preview${full ? " full" : ""}`} hidden={hidden}>
      <div className="preview-head">
        <span className="artifact-icon sm">
          <I.artifact />
        </span>
        <span className="preview-title" title={preview.url}>
          {title}
        </span>
        {loading && <span className="spin sm" />}
        <button type="button" className="icon-btn" disabled={!nav.back} onClick={() => go("back")} data-tip={tr("Back · ⌘[ or ⌘←")} aria-label={tr("Back")}>
          <I.back />
        </button>
        <button type="button" className="icon-btn" disabled={!nav.forward} onClick={() => go("forward")} data-tip={tr("Forward · ⌘] or ⌘→")} aria-label={tr("Forward")}>
          <I.forward />
        </button>
        <button
          type="button"
          className="icon-btn"
          disabled={!nav.away}
          onClick={() => go("start")}
          data-tip={tr("Back to the page the agent opened · ⌘↑")}
          aria-label={tr("Back to the page the agent opened")}
        >
          <I.home />
        </button>
        {desktop && !framed && (
          <button
            type="button"
            className={`icon-btn${account ? " on" : ""}`}
            onClick={() => setAccount((a) => !a)}
            data-tip={tr("Change claude.ai account")}
            aria-label={tr("Change claude.ai account")}
          >
            <I.user />
          </button>
        )}
        {shown && (
          <button
            type="button"
            className={`icon-btn${picking ? " on" : ""}`}
            disabled={!ready || (framed && !talks)}
            onClick={togglePick}
            data-tip={picking ? tr("Stop picking · esc") : tr("Pick an element for your reply · P")}
            aria-label={picking ? tr("Stop picking") : tr("Pick an element for your reply")}
            aria-pressed={picking}
          >
            <I.pick />
          </button>
        )}
        <button type="button" className="icon-btn" disabled={!ready} onClick={() => reload()} data-tip={tr("Reload")} aria-label={tr("Reload")}>
          <I.reload />
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={() => window.open(current(), "_blank")}
          data-tip={tr("Open in Chrome")}
          aria-label={tr("Open in Chrome")}
        >
          <I.external />
        </button>
        <button
          type="button"
          className={`icon-btn${full ? " on" : ""}`}
          onClick={() => setFull((f) => !f)}
          data-tip={full ? tr("Back next to the chat · ⇧V or Esc") : tr("Full screen · ⇧V")}
          aria-label={full ? tr("Exit full screen") : tr("Full screen")}
          aria-pressed={full}
        >
          {full ? <I.shrink /> : <I.expand />}
        </button>
        <button type="button" className="icon-btn" onClick={onClose} data-tip={tr("Close preview · V")} aria-label={tr("Close preview")}>
          <I.close />
        </button>
      </div>
      {picking && (
        <div className="preview-note pick-note">
          <span>
            {tn("{click}, then say what to change. {up} {down}: parent, child · {esc}: stop", {
              click: <b>{tr("Click an element or drag over an area")}</b>,
              up: <kbd>↑</kbd>,
              down: <kbd>↓</kbd>,
              esc: <kbd>esc</kbd>,
            })}
          </span>
          <button type="button" className="btn sm" onClick={stopPick}>
            {tr("Done")}
          </button>
        </div>
      )}
      {(signIn || account) && (
        <div className="preview-note">
          {signIn && !desktop && tr("Sign in to claude.ai once here. Taskdesk keeps this sign-in for all artifacts.")}
          {signIn && desktop && `${tr("This artifact needs a claude.ai sign-in.")} `}
          {account && !signIn && `${tr("Show the artifact with another claude.ai account.")} `}
          <ChromeSignIn
            onDone={(name) => {
              setDone(name);
              setAccount(false);
              setSignIn(false);
              reload();
            }}
          />
          {signIn && desktop && <span className="muted"> {tr("Or sign in on the page below.")}</span>}
        </div>
      )}
      {done && !signIn && !account && (
        <div className="preview-note ok" onAnimationEnd={() => setDone("")}>
          {tr("Signed in with Chrome profile “{name}”.", { name: done })}
        </div>
      )}
      {shown && failed && (
        <div className="preview-note">
          {/^https?:\/\/(localhost|127\.0\.0\.1)/.test(preview.url)
            ? `${tr("This page on your computer does not answer ({error}). Is its server still running?", { error: failed })} `
            : `${tr("This page did not load ({error}).", { error: failed })} `}
          <button type="button" className="btn sm" onClick={() => reload()}>
            {tr("Reload")}
          </button>
        </div>
      )}
      {!shown && (
        <div className="preview-note">
          {tr("This page can't be shown here.")}{" "}
          <button type="button" className="btn sm primary" onClick={() => window.open(preview.url, "_blank")}>
            {tr("Open in Chrome")}
          </button>
        </div>
      )}
      {shown && framed && (
        <iframe
          ref={frameRef}
          key={`${preview.url}#${frameKey}`}
          src={frameSrc(preview.url)}
          className="preview-view preview-frame"
          title={title}
          allow="clipboard-write; fullscreen"
          onLoad={() => {
            // A page with the script says so right after this (its own load); anything else stays without picking.
            setTalks(false);
            setLoading(false);
            setReady(true);
            setFailed("");
          }}
        />
      )}
      {ask && <PickComment pick={ask.pick} view={(framed ? frameRef.current : ref.current) as HTMLElement | null} onDone={ask.done} />}
      {shown && !framed && createElement("webview", {
        ref,
        key: preview.url,
        src: preview.url,
        partition: "persist:claude",
        allowpopups: "true",
        className: "preview-view",
      })}
    </aside>
  );
}

/** The comment field at a pick in the preview: a dashed frame on what was picked and a field below it (above when
 *  there is no room). ↵ adds the pick with the comment (empty is fine), esc or a click outside drops it. */
function PickComment({ pick, view, onDone }: { pick: Picked; view: HTMLElement | null; onDone: (note: string | null) => void }) {
  const tr = useT();
  const [text, setText] = useState("");
  const input = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => {
    input.current?.focus();
  }, []);
  if (!view) return null;
  const v = view.getBoundingClientRect();
  const b = pick.area ?? pick.visible ?? pick.rect;
  const x = v.left + Math.max(0, b.x);
  const y = v.top + Math.max(0, b.y);
  const w = Math.min(b.width, v.width - Math.max(0, b.x));
  const h = Math.min(b.height, v.height - Math.max(0, b.y));
  const W = Math.min(320, v.width - 16);
  const left = Math.max(v.left + 8, Math.min(x, v.right - W - 8));
  const below = y + h + 8 + 56 < v.bottom;
  const top = below ? y + h + 8 : Math.max(v.top + 8, y - 8 - 56);
  const what = pick.area ? tr("this area") : `<${pick.tag}>`;
  const send = () => onDone(text.trim());
  return (
    <div className="pick-comment-layer" onMouseDown={(e) => e.target === e.currentTarget && onDone(null)}>
      <div className="pick-comment-frame" style={{ left: x, top: y, width: w, height: h }} />
      <div className="pick-comment" style={{ left, top, width: W }}>
        <span className="pick-comment-icon" aria-hidden="true">
          <I.pick />
        </span>
        <textarea
          ref={input}
          rows={1}
          value={text}
          placeholder={tr("Comment on {what} (optional)", { what })}
          aria-label={tr("Comment for the agent")}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            } else if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              onDone(null);
            }
          }}
        />
        <button type="button" className="pick-comment-send" onClick={send} data-tip={tr("Add to your reply · ↵")} aria-label={tr("Add to your reply")}>
          <I.arrowUp />
        </button>
      </div>
    </div>
  );
}
