// Settings › Devices › Taskdesk network (server/mesh.ts, docs/mesh.md): the server's own network, no Tailscale account.
// My devices on it, and a one-time code to add one: the phone apps (iPhone and Android) scan it as a QR code, the
// desktop app gets it as text to paste on its start page (no QR: it is on a computer, not a camera). The phone apps
// have the same page (Settings › Places: ios DevicesView.swift, android DevicesScreen.kt).
// C adds a computer, P a phone; the code is valid for 30 minutes and is never shown again.
import { keyAway } from "./surface.tsx";
import { useCallback, useEffect, useState } from "react";
import QRCode from "qrcode";
import { api, type MeshDevice } from "./api.ts";
import { SetGroup, SetRow, SetTitle } from "./Settings.tsx";
import { isTyping } from "./typing.ts";
import { Notice } from "./ui.tsx";
import { uiLocale, useT } from "./i18n.ts";

type Join = { kind: "desktop" | "phone"; code: string; expires: string; qr?: string };

export function NetworkPage({ flash }: { flash: (text: string) => void }) {
  const tr = useT();
  const [devices, setDevices] = useState<MeshDevice[] | null>(null);
  const [join, setJoin] = useState<Join | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    api
      .mesh()
      .then((r) => setDevices(r.devices))
      .catch((e) => setError((e as Error).message));
  }, []);
  useEffect(load, [load]);

  const add = useCallback(async (kind: Join["kind"]) => {
    setError("");
    try {
      const r = await api.meshJoin(kind);
      const qr = kind === "phone" ? await QRCode.toDataURL(r.code, { errorCorrectionLevel: "M", margin: 2, width: 240 }) : undefined;
      setJoin({ kind, code: r.code, expires: r.expires, qr });
      // A computer's code goes to the clipboard at once (the browser may refuse without a fresh click: then Copy).
      if (kind === "desktop") navigator.clipboard.writeText(r.code).then(() => flash(tr("Code copied")), () => {});
    } catch (e) {
      setError((e as Error).message);
    }
  }, [flash, tr]);

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (keyAway()) return;
      if (e.metaKey || e.ctrlKey || e.altKey || isTyping(e)) return;
      if (e.key === "c") (e.preventDefault(), void add("desktop"));
      if (e.key === "p") (e.preventDefault(), void add("phone"));
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [add]);

  // A new device shows up here once it joined.
  useEffect(() => {
    if (!join) return;
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [join, load]);

  const remove = async (d: MeshDevice) => {
    if (!confirm(tr("Remove {name} from the Taskdesk network? It can no longer reach this server until you add it again.", { name: d.name }))) return;
    try {
      await api.meshRemove(d.id);
      flash(tr("{name} removed", { name: d.name }));
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const copy = async () => {
    if (!join) return;
    await navigator.clipboard.writeText(join.code);
    flash(tr("Code copied"));
  };

  return (
    <>
      <SetTitle title={tr("Taskdesk network")}>
        <button type="button" className="btn sm" onClick={() => void add("phone")} data-tip={tr("A QR code for the phone app on another phone · P")}>
          {tr("Add a phone")}
        </button>
        <button type="button" className="btn sm primary" onClick={() => void add("desktop")} data-tip={tr("A code for the desktop app on another computer · C")}>
          {tr("Add a computer")}
        </button>
      </SetTitle>
      {error && <Notice tone="danger" inline className="mrow">{error}</Notice>}
      {join && (
        <SetGroup
          title={join.kind === "phone" ? tr("Scan it with the phone app") : tr("Paste it into the desktop app on the other computer")}
          tip={tr("The device joins this server's own network with it; no Tailscale or other account")}
          note={tr("Valid once, until {time}. Keep it private: whoever uses it acts as you.", { time: new Date(join.expires).toLocaleTimeString(uiLocale(), { hour: "2-digit", minute: "2-digit" }) })}
        >
          {join.qr ? (
            <div className="mrow pair-qr">
              <img src={join.qr} width={220} height={220} alt={tr("Join code for the Taskdesk network")} />
            </div>
          ) : (
            <div className="mrow join-code">
              <code className="mono">{join.code}</code>
              <button type="button" className="btn sm" onClick={() => void copy()} data-tip={tr("Paste it on the desktop app's start page, or in its menu: File › Change Server…")}>
                {tr("Copy")}
              </button>
            </div>
          )}
        </SetGroup>
      )}
      <SetGroup title={tr("My devices")} tip={tr("Your devices on this server's network. Each one reaches only this server, never another person's devices")}>
        {devices === null && <span className="skel-line w40" />}
        {devices?.length === 0 && <div className="mrow set-row muted">{tr("No device yet. Add your computer or your phone.")}</div>}
        {devices?.map((d) => (
          <SetRow key={d.id} label={<>{d.name}</>} tip={d.ip ?? undefined}>
            <span className={d.online ? "ok" : "muted"}>{d.online ? tr("Online") : d.lastSeen ? tr("Seen {date}", { date: new Date(d.lastSeen).toLocaleDateString(uiLocale()) }) : tr("Offline")}</span>
            <button type="button" className="btn sm ghost" onClick={() => void remove(d)} data-tip={tr("It can no longer reach this server")}>
              {tr("Remove")}
            </button>
          </SetRow>
        ))}
      </SetGroup>
    </>
  );
}
