// An inline widget in the chat (the agent's `widget` tool), shown like a Conductor artifact: one card with its title,
// Download and Full screen in its head, the agent's HTML in a sandboxed frame below (widget.ts). A whole page shows at
// the chat's width in a fixed shape (16:9 unless the page or the tool says otherwise); a fragment grows to its height.
// Full screen has Comment (C): click an element, write a note, and "Add to reply" puts all notes into the reply box.
// A button in the HTML that calls taskdesk.prompt() puts its text into the reply box too. Never sent by itself.
import { useEffect, useMemo, useRef, useState } from "react";
import { I } from "./icons.tsx";
import { commentsText, embedAspect, fileName, readWidgetMsg, widgetDoc, type Picked, type WidgetComment, type WidgetTheme } from "./widget.ts";
import { isTyping } from "./typing.ts";

function theme(): WidgetTheme {
  const cs = getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string) => cs.getPropertyValue(name).trim() || fallback;
  return {
    ink: v("--ink", "#1c1917"),
    muted: v("--ink-muted", "#5c554f"),
    line: v("--line", "#e7e4de"),
    surface: v("--surface", "#fff"),
    soft: v("--sidebar", "#f4f3ef"),
    accent: v("--info", "#4a5f7a"),
    add: v("--add", "#15803d"),
    del: v("--del", "#b42318"),
    font: getComputedStyle(document.body).fontFamily || "system-ui, sans-serif",
    dark: matchMedia("(prefers-color-scheme: dark)").matches,
  };
}

function draft(taskId: string, text: string) {
  // Into the reply box (in front of what is typed), never sent by itself.
  window.dispatchEvent(new CustomEvent("taskdesk:draft", { detail: { taskId, text } }));
}

type FrameProps = { html: string; id: string; taskId: string; fill?: boolean; picking?: boolean; onPick?: (p: Picked, frame: DOMRect) => void; frameRef?: React.RefObject<HTMLIFrameElement | null> };

function Frame({ html, id, taskId, fill, picking, onPick, frameRef }: FrameProps) {
  const own = useRef<HTMLIFrameElement>(null);
  const ref = frameRef ?? own;
  const [height, setHeight] = useState(120);
  const doc = useMemo(() => widgetDoc(html, id, theme()), [html, id]);
  const pickRef = useRef(onPick);
  pickRef.current = onPick;
  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (e.source !== ref.current?.contentWindow) return;
      const m = readWidgetMsg(e.data, id);
      if (!m) return;
      if ("height" in m) setHeight(m.height);
      else if ("picked" in m) pickRef.current?.(m.picked, ref.current!.getBoundingClientRect());
      else draft(taskId, m.prompt);
    };
    window.addEventListener("message", on);
    return () => window.removeEventListener("message", on);
  }, [id, taskId, ref]);
  useEffect(() => {
    ref.current?.contentWindow?.postMessage({ taskdeskWidget: id, pick: !!picking }, "*");
  }, [picking, id, ref]);
  return (
    <iframe
      ref={ref}
      className="wdg-frame"
      title="Widget"
      sandbox="allow-scripts"
      srcDoc={doc}
      style={fill ? undefined : { height }}
      referrerPolicy="no-referrer"
    />
  );
}

function download(title: string, html: string) {
  const url = URL.createObjectURL(new Blob([html], { type: "text/html" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName(title);
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function FullView({ id, taskId, title, html, onClose }: { id: string; taskId: string; title: string; html: string; onClose: () => void }) {
  const [picking, setPicking] = useState(false);
  const [comments, setComments] = useState<WidgetComment[]>([]);
  const [open, setOpen] = useState<{ n: number; label: string; x: number; y: number } | null>(null);
  const [text, setText] = useState("");
  const frame = useRef<HTMLIFrameElement>(null);
  const tell = (m: Record<string, unknown>) => frame.current?.contentWindow?.postMessage({ taskdeskWidget: id, ...m }, "*");
  const save = () => {
    if (!open) return;
    if (text.trim()) setComments((cs) => [...cs.filter((c) => c.n !== open.n), { n: open.n, label: open.label, text: text.trim() }]);
    else tell({ unpin: open.n });
    setOpen(null);
    setText("");
  };
  const drop = (n: number) => {
    tell({ unpin: n });
    setComments((cs) => cs.filter((c) => c.n !== n));
    if (open?.n === n) setOpen(null);
  };
  const toReply = () => {
    const t = commentsText(title, comments);
    if (t) draft(taskId, t);
    tell({ unpinAll: true });
    setComments([]);
    onClose();
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const typing = isTyping(e);
      if (e.key === "Escape") {
        e.stopPropagation();
        if (open) { tell({ unpin: open.n }); setOpen(null); setText(""); }
        else if (picking) setPicking(false);
        else onClose();
      } else if (!typing && (e.key === "c" || e.key === "C") && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        e.stopPropagation();
        setPicking((p) => !p);
      }
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  });
  return (
    <div className="wdg-full" role="dialog" aria-label={title}>
      <div className="wdg-full-head">
        <I.artifact />
        <span className="wdg-title">{title}</span>
        <button type="button" className={`btn sm${picking ? " on" : ""}`} onClick={() => setPicking((p) => !p)} aria-pressed={picking} data-tip="Click an element to comment on it · C">
          <I.message /> {picking ? "Commenting" : "Comment"}
        </button>
        <button type="button" className="icon-btn" onClick={() => download(title, html)} data-tip="Download" aria-label="Download">
          <I.download />
        </button>
        <button type="button" className="icon-btn" onClick={onClose} data-tip="Close · Esc" aria-label="Close">
          <I.close />
        </button>
      </div>
      <div className="wdg-full-body">
        <Frame
          html={html}
          id={id}
          taskId={taskId}
          fill
          picking={picking}
          frameRef={frame}
          onPick={(p, r) => {
            if (open) save();
            setText("");
            setOpen({ n: p.n, label: p.label, x: Math.min(r.left + p.x + 14, window.innerWidth - 340), y: Math.min(r.top + p.y + 14, window.innerHeight - 140) });
          }}
        />
        {open && (
          <div className="wdg-note" style={{ left: open.x, top: open.y }}>
            <div className="wdg-note-label">{open.n} · {open.label}</div>
            <textarea
              autoFocus
              rows={2}
              value={text}
              placeholder="What should change here?"
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); save(); }
              }}
            />
            <div className="wdg-note-row">
              <button type="button" className="icon-btn sm" onClick={() => drop(open.n)} data-tip="Delete" aria-label="Delete"><I.trash /></button>
              <button type="button" className="btn sm primary" onClick={save}>Save ↵</button>
            </div>
          </div>
        )}
        {comments.length > 0 && (
          <div className="wdg-comments">
            <ol>
              {comments.map((c) => (
                <li key={c.n}>
                  <span className="wdg-pin">{c.n}</span>
                  <span className="wdg-c-text"><b>{c.label}</b> {c.text}</span>
                  <button type="button" className="icon-btn sm" onClick={() => drop(c.n)} aria-label="Delete"><I.close /></button>
                </li>
              ))}
            </ol>
            <button type="button" className="btn primary" onClick={toReply}>Add {comments.length === 1 ? "comment" : `${comments.length} comments`} to reply</button>
          </div>
        )}
      </div>
    </div>
  );
}

export function WidgetCard({ id, taskId, title, html, folded, aspect }: { id: string; taskId: string; title: string; html: string; folded?: boolean; aspect?: string }) {
  const [open, setOpen] = useState(!folded);
  const [full, setFull] = useState(false);
  const shape = embedAspect(html, aspect);
  return (
    <div className={`wdg${shape ? " wdg-page" : ""}`}>
      <div className="wdg-card">
        <div className="wdg-head">
          <I.artifact />
          <span className="wdg-title">{title}</span>
          <button type="button" className="icon-btn sm" onClick={() => download(title, html)} data-tip="Download" aria-label="Download">
            <I.download />
          </button>
          <button type="button" className="icon-btn sm" onClick={() => setFull(true)} data-tip="Full screen, comment on it" aria-label="Full screen">
            <I.expand />
          </button>
          <button type="button" className={`icon-btn sm wdg-fold${open ? " open" : ""}`} onClick={() => setOpen((o) => !o)} aria-expanded={open} data-tip={open ? "Fold" : "Show"} aria-label={open ? "Fold" : "Show"}>
            <I.chevron />
          </button>
        </div>
        {open && !full && (
          <div className="wdg-body" style={shape ? { aspectRatio: shape.replace(":", " / ") } : undefined}>
            <Frame html={html} id={id} taskId={taskId} fill={!!shape} />
          </div>
        )}
      </div>
      {full && <FullView id={id} taskId={taskId} title={title} html={html} onClose={() => setFull(false)} />}
    </div>
  );
}
