// The screenshot button's result (the preview and the server browser): a small note in the pane's corner with the
// picture and what to do with it. Nothing goes to the chat by itself: "Attach to chat" puts it into the task's reply
// box (Chat listens for SHOT_EVENT), "Copy path" uploads it and copies the file's path (for the agent or a terminal),
// "Download" saves it on this device. It goes away after 10 s (not while the pointer is on it) or with ×.
import { useEffect, useRef, useState } from "react";
import { api } from "./api.ts";
import { t as tr } from "./i18n.ts";
import { I } from "./icons.tsx";
import { Button, IconButton } from "./ui.tsx";

/** A screenshot for a task's reply box: `{ taskId, file }`. */
export const SHOT_EVENT = "taskdesk:shot";
export type ShotDetail = { taskId: string; file: File };

/** A PNG file from base64 data, named for when it was taken. */
export function shotFile(base64: string, now = new Date()): File {
  const bin = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  return new File([bin], shotName(now), { type: "image/png" });
}
export function shotName(now: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `screenshot-${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}.png`;
}

export function ShotToast({ file, taskId, onClose }: { file: File; taskId?: string | null; onClose: () => void }) {
  const [src] = useState(() => URL.createObjectURL(file));
  useEffect(() => () => URL.revokeObjectURL(src), [src]);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const path = useRef<string | null>(null);
  const hover = useRef(false);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    let left = 10;
    const id = setInterval(() => {
      if (!hover.current && !busy && --left <= 0) closeRef.current();
    }, 1000);
    return () => clearInterval(id);
  }, [busy, file]);

  const attach = () => {
    if (!taskId) return;
    window.dispatchEvent(new CustomEvent<ShotDetail>(SHOT_EVENT, { detail: { taskId, file } }));
    onClose();
  };
  const copyPath = async () => {
    setBusy(true);
    setErr(null);
    try {
      path.current ??= (await api.upload(file)).path;
      await navigator.clipboard.writeText(path.current);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const download = () => {
    const a = document.createElement("a");
    a.href = src;
    a.download = file.name;
    a.click();
  };

  return (
    <div
      className="shot-toast"
      role="status"
      onPointerEnter={() => (hover.current = true)}
      onPointerLeave={() => (hover.current = false)}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <img className="shot-toast-img" src={src} alt="" />
      <div className="shot-toast-body">
        <div className="shot-toast-head">
          <I.camera />
          <span>{tr("Screenshot saved")}</span>
          <IconButton size="xs" onClick={download} label={tr("Download")} tip={tr("Download")}>
            <I.download />
          </IconButton>
          <IconButton size="xs" onClick={onClose} label={tr("Close")} tip={tr("Close")}>
            <I.close />
          </IconButton>
        </div>
        {err && <div className="shot-toast-err">{err}</div>}
        <div className="shot-toast-actions">
          {taskId && (
            <Button size="sm" variant="primary" onClick={attach}>
              {tr("Attach to chat")}
            </Button>
          )}
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void copyPath()}>
            {copied ? tr("Copied!") : tr("Copy path")}
          </Button>
        </div>
      </div>
    </div>
  );
}
