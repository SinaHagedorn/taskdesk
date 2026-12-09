// Settings › Passwords, the top half: Taskdesk's own vaults (server/pwstore.ts, docs/passwords.md). Each vault has a
// level (fills at once / asks you on your phone / never for agents), its items (logins, cards, notes), an import from
// any common password manager's export file, and copying a connected vault in (once or kept in sync).
// Keys on this page: N new vault, I import a file, / search the open vault, Esc closes the open item.
import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { api, type PwItem, type PwLevel, type PwPage, type PwPreview, type PwSecrets } from "./api.ts";
import { SetGroup, SetRow } from "./Settings.tsx";
import { Select, Notice } from "./ui.tsx";
import { SITE_LOGINS_EVENT } from "./Mac.tsx";
import { PW_APPS, PwAppLogo, type PwApp } from "./pwapps.tsx";
import { isTyping } from "./typing.ts";

const LEVEL: Record<PwLevel, { label: string; tip: string }> = {
  free: { label: "Fills at once", tip: "Agents use these logins without asking you. The key is on this server." },
  approval: { label: "Asks you", tip: "Every use needs your approval on your phone or computer (face or fingerprint). The server cannot open it alone." },
  never: { label: "Never for agents", tip: "Only you, in the phone app. Agents can save logins here but never use them." },
};
const RANK: Record<PwLevel, number> = { free: 0, approval: 1, never: 2 };

/** A file as base64 (for the import call). */
const base64Of = (f: File) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ""));
    r.onerror = () => reject(new Error("The file could not be read."));
    r.readAsDataURL(f);
  });

const typing = (e: KeyboardEvent) => isTyping(e);

/** ⌘K "New vault" / "Import passwords": opens Settings › Passwords and starts that action there. The page may mount
 *  only after the call, so the wish waits here until it does. */
const VAULT_ACTION = "taskdesk:vault-action";
let pendingAction: "new" | "import" | null = null;
export function vaultAction(kind: "new" | "import") {
  pendingAction = kind;
  window.dispatchEvent(new Event(VAULT_ACTION));
}

export function OwnVaults({ flash }: { flash: (text: string) => void }) {
  const [page, setPage] = useState<PwPage | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [importing, setImporting] = useState(false);
  const load = useCallback(() => void api.passwords().then(setPage).catch(() => {}), []);
  useEffect(() => {
    load();
    window.addEventListener(SITE_LOGINS_EVENT, load);
    return () => window.removeEventListener(SITE_LOGINS_EVENT, load);
  }, [load]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (typing(e) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "n" || e.key === "N") (e.preventDefault(), setCreating(true));
      else if (e.key === "i" || e.key === "I") (e.preventDefault(), setImporting(true));
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);
  useEffect(() => {
    const take = () => {
      if (pendingAction === "new") setCreating(true);
      else if (pendingAction === "import") setImporting(true);
      pendingAction = null;
    };
    take();
    window.addEventListener(VAULT_ACTION, take);
    return () => window.removeEventListener(VAULT_ACTION, take);
  }, []);

  if (!page?.available) return null;
  const vaults = page.vaults;
  return (
    <>
      <SetGroup
        title="Your vaults"
        note="Stored on this server, every password, code and card sealed to the vault's own key. The level decides who can open a vault: agents at once, only after your approval, or never."
        actions={
          <>
            <button type="button" className="btn sm" disabled={!vaults.length} onClick={() => setImporting(true)} data-tip="Import an export file of another password manager · I">
              Import <kbd>I</kbd>
            </button>
            <button type="button" className="btn sm primary" onClick={() => setCreating(true)} data-tip="A new vault · N">
              New vault <kbd>N</kbd>
            </button>
          </>
        }
      >
        {vaults.length === 0 && !creating && <SetRow label="No vault yet" sub="Make one, then import your passwords" />}
        {vaults.map((v) => (
          <div key={v.slug}>
            <SetRow
              label={v.name}
              tip={LEVEL[v.level].tip}
              sub={
                <>
                  {v.logins} logins{v.cards ? ` · ${v.cards} cards` : ""}{v.passkeys ? ` · ${v.passkeys} passkeys` : ""}
                  {v.notes ? ` · ${v.notes} notes` : ""}
                  {v.from?.sync && <span className="live-word"> · kept in sync</span>}
                </>
              }
            >
              <span className={`badge ${v.level === "free" ? "" : "outline"}`}>{LEVEL[v.level].label}</span>
              <button type="button" className="btn sm" onClick={() => setOpen(open === v.slug ? null : v.slug)} aria-expanded={open === v.slug}>
                {open === v.slug ? "Close" : "Open"}
              </button>
            </SetRow>
            {open === v.slug && <VaultView key={v.slug} vault={v} all={vaults} flash={flash} reload={load} onGone={() => setOpen(null)} phone={page.phone} />}
          </div>
        ))}
        {creating && <NewVault phone={page.phone} onDone={(slug) => (setCreating(false), slug && (load(), setOpen(slug)))} flash={flash} />}
        {importing && vaults.length > 0 && <ImportFile page={page} onClose={() => setImporting(false)} flash={flash} reload={load} />}
      </SetGroup>
      {page.connected.some((c) => c.tier === "free") && vaults.length > 0 && <CopyConnected page={page} flash={flash} reload={load} />}
    </>
  );
}

function NewVault({ phone, onDone, flash }: { phone: boolean; onDone: (slug?: string) => void; flash: (t: string) => void }) {
  const [name, setName] = useState("");
  const [level, setLevel] = useState<PwLevel>(phone ? "approval" : "free");
  const [error, setError] = useState("");
  const make = () =>
    api
      .passwordVault(name.trim(), level)
      .then((r) => (flash(`${r.vault.name} made.`), onDone(r.vault.slug)))
      .catch((e) => setError((e as Error).message));
  return (
    <div className="pw-form">
      <input autoFocus className="plain" placeholder="Vault name, e.g. Work" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => (e.key === "Enter" ? make() : e.key === "Escape" ? onDone() : undefined)} aria-label="Vault name" />
      <LevelPick value={level} onChange={setLevel} phone={phone} />
      {!phone && <div className="muted small">“Asks you” and “Never for agents” need the phone app (Settings › Protected), which holds their key.</div>}
      <div className="pw-actions">
        <button type="button" className="btn sm ghost" onClick={() => onDone()}>
          Cancel <kbd>Esc</kbd>
        </button>
        <button type="button" className="btn sm primary" disabled={!name.trim()} onClick={make}>
          Make vault <kbd>↵</kbd>
        </button>
      </div>
      {error && <Notice tone="danger" inline>{error}</Notice>}
    </div>
  );
}

/** A new name for a vault. Its slug stays (server/pwstore.ts renameVault), so nothing else changes. */
function RenameVault({ vault, onDone }: { vault: { slug: string; name: string }; onDone: (flash?: string) => void }) {
  const [name, setName] = useState(vault.name);
  const [error, setError] = useState("");
  const save = () => {
    const n = name.trim();
    if (!n || n === vault.name) return onDone();
    api
      .passwordRename(vault.slug, n)
      .then((r) => onDone(`${vault.name} is now ${r.vault.name}.`))
      .catch((e) => setError((e as Error).message));
  };
  return (
    <div className="pw-form">
      <input autoFocus className="plain" value={name} onChange={(e) => setName(e.target.value)} onFocus={(e) => e.currentTarget.select()} onKeyDown={(e) => (e.key === "Enter" ? save() : e.key === "Escape" ? (e.stopPropagation(), onDone()) : undefined)} aria-label="New vault name" />
      <div className="pw-actions">
        <span className="muted small">Agents and your phone keep using it under its id {vault.slug}.</span>
        <span className="mrow-fill" />
        <button type="button" className="btn sm ghost" onClick={() => onDone()}>
          Cancel <kbd>Esc</kbd>
        </button>
        <button type="button" className="btn sm primary" disabled={!name.trim() || name.trim() === vault.name} onClick={save}>
          Rename <kbd>↵</kbd>
        </button>
      </div>
      {error && <Notice tone="danger" inline>{error}</Notice>}
    </div>
  );
}

function LevelPick({ value, onChange, phone, min }: { value: PwLevel; onChange: (l: PwLevel) => void; phone: boolean; min?: PwLevel }) {
  return (
    <div className="seg" role="radiogroup" aria-label="Level">
      {(Object.keys(LEVEL) as PwLevel[]).map((l) => (
        <button
          type="button"
          key={l}
          role="radio"
          aria-checked={value === l}
          className={value === l ? "on" : ""}
          disabled={(l !== "free" && !phone) || (min !== undefined && RANK[l] < RANK[min])}
          data-tip={min !== undefined && RANK[l] < RANK[min] ? "Less protection: only in the phone app, which holds the key" : LEVEL[l].tip}
          onClick={() => onChange(l)}
        >
          {LEVEL[l].label}
        </button>
      ))}
    </div>
  );
}

type Vault = Extract<PwPage, { available: true }>["vaults"][number];

function VaultView({ vault, all, flash, reload, onGone, phone }: { vault: Vault; all: Vault[]; flash: (t: string) => void; reload: () => void; onGone: () => void; phone: boolean }) {
  const [items, setItems] = useState<PwItem[] | null>(null);
  const [q, setQ] = useState("");
  const [edit, setEdit] = useState<PwItem | "new" | null>(null);
  const [archive, setArchive] = useState(false);
  const [drop, setDrop] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const search = useRef<HTMLInputElement | null>(null);
  const load = useCallback(() => void api.passwordItems(vault.slug).then((r) => setItems(r.items)).catch((e) => flash((e as Error).message)), [vault.slug, flash]);
  useEffect(load, [load]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "/" && !typing(e)) (e.preventDefault(), search.current?.focus());
      else if ((e.key === "r" || e.key === "R") && !typing(e) && !e.metaKey && !e.ctrlKey && !e.altKey) (e.preventDefault(), setRenaming(true));
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);
  const after = () => (load(), reload());
  const level = (l: PwLevel) =>
    api
      .passwordLevel(vault.slug, l)
      .then(() => (flash(`${vault.name}: ${LEVEL[l].label}.`), reload()))
      .catch((e) => flash((e as Error).message));
  const del = () => {
    if (!drop) return setDrop(true);
    api
      .passwordDeleteVault(vault.slug)
      .then(() => (flash(`${vault.name} deleted.`), onGone(), reload()))
      .catch((e) => flash((e as Error).message));
  };
  const needle = q.trim().toLowerCase();
  const shown = (items ?? []).filter((i) => i.archived === archive && (!needle || `${i.title} ${i.hosts.join(" ")} ${i.user ?? ""} ${i.folder ?? ""}`.toLowerCase().includes(needle)));
  const archived = (items ?? []).filter((i) => i.archived).length;
  return (
    <div className="pw-vault">
      <div className="pw-actions">
        <LevelPick value={vault.level} onChange={level} phone={phone} min={vault.level} />
        <span className="mrow-fill" />
        <button type="button" className="btn sm ghost" onClick={() => setRenaming(true)} data-tip="A new name; agents, login_fill and your phone keep using the vault · R">
          Rename <kbd>R</kbd>
        </button>
        <button type="button" className={`btn sm ${drop ? "danger" : "ghost"}`} onClick={del} onBlur={() => setDrop(false)}>
          {drop ? "Click again: delete the vault and every item" : "Delete vault"}
        </button>
      </div>
      {renaming && <RenameVault vault={vault} onDone={(done) => (setRenaming(false), done && (flash(done), reload()))} />}
      <div className="pw-actions">
        <input ref={search} className="plain" placeholder="Search title, site, username · /" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" />
        <button type="button" className="btn sm" onClick={() => setEdit("new")} data-tip="Add a login, card or note">
          Add item
        </button>
        {archived > 0 && (
          <button type="button" className="btn sm ghost" onClick={() => setArchive(!archive)}>
            {archive ? "Back to the items" : `Archive (${archived})`}
          </button>
        )}
      </div>
      {edit && <ItemEditor vault={vault} item={edit === "new" ? null : edit} all={all} onClose={(changed) => (setEdit(null), changed && after())} flash={flash} />}
      {items === null ? (
        <div className="muted small">Loading…</div>
      ) : shown.length === 0 ? (
        <div className="muted small">{needle ? "Nothing matches." : archive ? "The archive is empty." : "No items yet. Add one, or import an export file (I)."}</div>
      ) : (
        <table className="pw-items">
          <tbody>
            {shown.slice(0, 500).map((i) => (
              <tr key={i.id} onClick={() => setEdit(i)} tabIndex={0} onKeyDown={(e) => e.key === "Enter" && setEdit(i)}>
                <td>{i.title}</td>
                <td className="muted">{i.kind === "card" ? `•••• ${i.last4 ?? ""}${i.exp ? ` · ${i.exp}` : ""}` : i.kind === "note" ? "Note" : i.kind === "passkey" ? `Passkey · ${i.hosts[0] ?? ""}` : (i.hosts[0] ?? "")}</td>
                <td className="muted">{i.user ?? (i.has.includes("username") ? "••••" : "")}</td>
                <td className="muted">{i.folder ?? ""}</td>
                <td className="pw-code-cell">{i.has.includes("otp") && <RowCode vault={vault} item={i} flash={flash} />}</td>
                {archive && (
                  <td>
                    <button
                      type="button"
                      className="btn sm ghost"
                      onClick={(e) => (e.stopPropagation(), void api.passwordRestoreItem(vault.slug, i.id).then(after))}
                    >
                      Restore
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {shown.length > 500 && <div className="muted small">Showing 500 of {shown.length}: search to find the rest.</div>}
    </div>
  );
}

/** The current one-time code of a login (free vaults: the server computes it, the secret never comes here). It asks
 *  again when the code runs out; a click copies it. `big` in the editor, the small chip in the list. */
function OtpCode({ vault, item, big, flash }: { vault: Vault; item: PwItem; big?: boolean; flash: (t: string) => void }) {
  const [c, setC] = useState<{ code: string; until: number; period: number } | null>(null);
  const [err, setErr] = useState("");
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    let stop = false;
    let timer = 0;
    const get = () =>
      api
        .passwordCode(vault.slug, item.id)
        .then((r) => {
          if (stop) return;
          setC({ code: r.code, until: Date.now() + r.left * 1000, period: r.period });
          timer = window.setTimeout(get, r.left * 1000 + 150);
        })
        .catch((e) => !stop && setErr((e as Error).message));
    get();
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    return () => ((stop = true), clearTimeout(timer), clearInterval(tick));
  }, [vault.slug, item.id]);
  if (err) return <span className="muted small">{err}</span>;
  const left = c ? Math.max(0, Math.ceil((c.until - now) / 1000)) : 0;
  const shown = c ? `${c.code.slice(0, Math.ceil(c.code.length / 2))} ${c.code.slice(Math.ceil(c.code.length / 2))}` : "••• •••";
  return (
    <button
      type="button"
      className={`pw-code${big ? " big" : ""}${c && left <= 5 ? " ending" : ""}`}
      onClick={(e) => (e.stopPropagation(), c && void navigator.clipboard.writeText(c.code).then(() => flash("Code copied.")))}
      data-tip="The current one-time code · click to copy"
      aria-label={c ? `One-time code ${c.code}, ${left} seconds left` : "Loading the one-time code"}
    >
      <span className="pw-code-digits">{shown}</span>
      {c && <span className="pw-code-left">{left}s</span>}
    </button>
  );
}

/** A secret a vault keeps that is not shown right now (a click on Show, or the phone app, opens it). */
const SAVED = "••••••••••";

/** The list's code column: dots until clicked (no request per row), then the live code. Vaults that ask show the
 *  dots only: their codes open in the phone app. */
function RowCode({ vault, item, flash }: { vault: Vault; item: PwItem; flash: (t: string) => void }) {
  const [on, setOn] = useState(false);
  if (on) return <OtpCode vault={vault} item={item} flash={flash} />;
  const free = vault.level === "free";
  return (
    <button
      type="button"
      className="pw-code"
      onClick={(e) => (e.stopPropagation(), free && setOn(true))}
      data-tip={free ? "Show the current one-time code" : "This login has a one-time code: shown in the phone app"}
      aria-label="Show the one-time code"
    >
      <span className="pw-code-digits">••• •••</span>
    </button>
  );
}

function ItemEditor({ vault, item, all, onClose, flash }: { vault: Vault; item: PwItem | null; all: Vault[]; onClose: (changed: boolean) => void; flash: (t: string) => void }) {
  const [kind, setKind] = useState<PwItem["kind"]>(item?.kind ?? "login");
  const [v, setV] = useState<Record<string, string>>({ title: item?.title ?? "", url: item?.urls.join(" ") ?? "", folder: item?.folder ?? "", username: item?.user ?? "" });
  const [secrets, setSecrets] = useState<PwSecrets | null>(null);
  const [error, setError] = useState("");
  const [drop, setDrop] = useState(false);
  const free = vault.level === "free";
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose(false);
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  const set = (k: string, x: string) => setV({ ...v, [k]: x });
  const reveal = () =>
    item &&
    api
      .passwordReveal(vault.slug, item.id)
      .then((r) => {
        setSecrets(r.secrets);
        const c = r.secrets.card;
        setV({ ...v, username: r.secrets.username ?? "", password: r.secrets.password ?? "", otp: r.secrets.otp ?? "", notes: r.secrets.notes ?? "", ...(c ? { number: c.number, name: c.name ?? "", exp: c.expMonth && c.expYear ? `${c.expMonth}/${c.expYear}` : "", cvc: c.cvc ?? "", zip: c.zip ?? "" } : {}) });
      })
      .catch((e) => setError((e as Error).message));
  const save = () => {
    // Only what was typed (or shown and kept): an empty secret field of a protected vault stays as it is.
    const body: Record<string, unknown> = { ...(item ? { id: item.id } : {}), kind, title: v.title, urls: v.url, folder: v.folder };
    // A passkey keeps its site (the relying party) and its key; only the title, the notes and the folder change here.
    if (kind === "passkey") {
      delete body.urls;
      if (v.notes !== undefined) body.notes = v.notes;
      api.passwordItem(vault.slug, body).then(() => onClose(true)).catch((e) => setError((e as Error).message));
      return;
    }
    for (const f of ["username", "password", "otp", "notes"]) if (v[f] !== undefined && (v[f] !== "" || secrets || !item)) body[f] = v[f];
    if (!item && kind === "login" && v.username === "") delete body.username;
    if (kind === "card" && v.number) {
      const [m, y] = (v.exp ?? "").split("/");
      body.card = { number: v.number, name: v.name, expMonth: m, expYear: y, cvc: v.cvc, zip: v.zip };
    }
    api
      .passwordItem(vault.slug, body)
      .then(() => onClose(true))
      .catch((e) => setError((e as Error).message));
  };
  const remove = () => {
    if (!item) return;
    if (!drop) return setDrop(true);
    api.passwordDeleteItem(vault.slug, item.id, !item.archived).then(() => (flash(item.archived ? `${item.title} deleted.` : `${item.title} is in the archive.`), onClose(true)));
  };
  const move = (to: string) =>
    item &&
    api
      .passwordMove(vault.slug, item.id, to)
      .then(() => (flash(`${item.title} moved.`), onClose(true)))
      .catch((e) => setError((e as Error).message));
  const gen = () => api.passwordGenerate().then((r) => set("password", r.password));
  // A field the item has (item.has) but that is not shown: dots, so it never looks empty.
  const HAS: Record<string, string> = { username: "username", password: "password", otp: "otp", notes: "notes", number: "card", cvc: "card" };
  const saved = (k: string) => !!item && !secrets && !v[k] && !!HAS[k] && item.has.includes(HAS[k]) && (k !== "username" || !item.user);
  const field = (k: string, label: string, secret = false) => (
    <input
      type={secret && !secrets && !v[`show_${k}`] ? "password" : "text"}
      placeholder={saved(k) ? SAVED : label}
      className={`plain${saved(k) ? " pw-saved" : ""}`}
      data-tip={saved(k) ? `${label}: saved, hidden. ${free ? "Show opens it; typing" : "Typing"} replaces it.` : undefined}
      value={v[k] ?? ""}
      onChange={(e) => set(k, e.target.value)}
      onKeyDown={(e) => e.key === "Enter" && (e.metaKey || e.ctrlKey) && save()}
      autoComplete="off"
      spellCheck={false}
      aria-label={label}
    />
  );
  return (
    <div className="pw-form">
      {!item && (
        <div className="seg" role="radiogroup" aria-label="Kind">
          {(["login", "card", "note"] as const).map((k) => (
            <button type="button" key={k} role="radio" aria-checked={kind === k} className={kind === k ? "on" : ""} onClick={() => setKind(k)}>
              {k === "login" ? "Login" : k === "card" ? "Card" : "Note"}
            </button>
          ))}
        </div>
      )}
      {field("title", "Title")}
      {kind === "login" && (
        <>
          {field("url", "Website, e.g. https://github.com/login")}
          {field("username", "Username or email", !free)}
          <div className="pw-actions">
            {field("password", "Password", true)}
            <button type="button" className="btn sm ghost" onClick={gen} data-tip="A strong new password">
              Generate
            </button>
          </div>
          {item && free && item.has.includes("otp") && (
            <div className="pw-actions pw-code-row">
              <span className="muted small">One-time code</span>
              <OtpCode vault={vault} item={item} big flash={flash} />
            </div>
          )}
          {field("otp", "One-time code secret (otpauth://… or base32)", true)}
        </>
      )}
      {kind === "passkey" && (
        <div className="muted small">
          A passkey for {item?.hosts[0] ?? "a site"}{item?.user ? ` (${item.user})` : ""}. It was made on your phone and signs in there: the phone app is your phone's passkey provider. Agents never use it.
        </div>
      )}
      {kind === "card" && (
        <>
          {field("number", item ? "Card number (unchanged unless you type it)" : "Card number", true)}
          {field("name", "Name on card")}
          {field("exp", "Expiry MM/YY")}
          {field("cvc", "Security code", true)}
          {field("zip", "Billing ZIP")}
        </>
      )}
      <textarea className={`plain${saved("notes") ? " pw-saved" : ""}`} rows={2} placeholder={saved("notes") ? SAVED : "Notes"} value={v.notes ?? ""} onChange={(e) => set("notes", e.target.value)} aria-label="Notes" />
      {field("folder", "Folder (optional)")}
      <div className="pw-actions">
        {item && free && !secrets && kind !== "passkey" && (
          <button type="button" className="btn sm ghost" onClick={reveal} data-tip="Show the password and the other secrets">
            Show
          </button>
        )}
        {item && !free && !secrets && <span className="muted small">Shown only in the phone app ({LEVEL[vault.level].label.toLowerCase()})</span>}
        {item && free && all.length > 1 && (
          <Select value="" placeholder="Move to…" onChange={(v) => v && move(v)} ariaLabel="Move to" options={all.filter((x) => x.slug !== vault.slug).map((x) => ({ value: x.slug, label: x.name }))} />
        )}
        {item && (
          <button type="button" className={`btn sm ${drop ? "danger" : "ghost"}`} onClick={remove} onBlur={() => setDrop(false)}>
            {drop ? (item.archived ? "Click again: delete for good" : "Click again") : item.archived ? "Delete for good" : "Delete"}
          </button>
        )}
        {item && item.versions > 0 && <span className="muted small">{item.versions} older versions kept</span>}
        <span className="mrow-fill" />
        <button type="button" className="btn sm ghost" onClick={() => onClose(false)}>
          Cancel <kbd>Esc</kbd>
        </button>
        <button type="button" className="btn sm primary" onClick={save}>
          Save <kbd>⌘↵</kbd>
        </button>
      </div>
      {error && <Notice tone="danger" inline>{error}</Notice>}
    </div>
  );
}

const LAST_APP = "taskdesk:pw-import-app";

/** Import, two steps: pick the password manager (logo grid, type to filter, Enter picks the first), then its export
 *  steps and the file (drop or choose). The server detects the format itself; when the file is another app's export,
 *  the preview says so and imports it as what it is. */
function ImportFile({ page, onClose, flash, reload }: { page: Extract<PwPage, { available: true }>; onClose: () => void; flash: (t: string) => void; reload: () => void }) {
  const [app, setApp] = useState<PwApp | null>(null);
  const [q, setQ] = useState("");
  const [file, setFile] = useState<{ name: string; data: string } | null>(null);
  const [preview, setPreview] = useState<PwPreview | null>(null);
  const [target, setTarget] = useState(page.vaults[0]?.slug ?? "");
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [drag, setDrag] = useState(false);
  const [error, setError] = useState("");
  const last = (() => {
    try {
      return localStorage.getItem(LAST_APP);
    } catch {
      return null;
    }
  })();
  // The app used last time comes first.
  const apps = [...PW_APPS].sort((a, b) => Number(b.id === last) - Number(a.id === last));
  const needle = q.trim().toLowerCase();
  const shown = needle ? apps.filter((a) => a.name.toLowerCase().includes(needle) || a.id.includes(needle)) : apps;
  const choose = (a: PwApp) => {
    setApp(a);
    setQ("");
    setFile(null);
    setPreview(null);
    setError("");
    try {
      localStorage.setItem(LAST_APP, a.id);
    } catch {
      /* private window */
    }
  };
  const back = () => (setApp(null), setFile(null), setPreview(null), setError(""));
  const pick = async (f: File | undefined) => {
    if (!f) return;
    setError("");
    setPreview(null);
    setReading(true);
    try {
      const data = await base64Of(f);
      setFile({ name: f.name, data });
      setPreview(await api.passwordPreview(f.name, data));
    } catch (e) {
      setFile(null);
      setError((e as Error).message);
    } finally {
      setReading(false);
    }
  };
  const run = () => {
    if (!file || !preview) return;
    setBusy(true);
    api
      .passwordImport(target, file.name, file.data)
      .then((r) => {
        flash(`Imported: ${r.added} new, ${r.updated} updated${r.skipped ? `, ${r.skipped} skipped (nothing to keep)` : ""}. Delete the export file now: it holds every password in the clear.`);
        setFile(null);
        reload();
        onClose();
      })
      .catch((e) => setError((e as Error).message))
      .finally(() => setBusy(false));
  };
  // Esc: back to the apps, then closes. Enter in step 2 imports once the file is read.
  const onKey = (e: ReactKeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      if (app) back();
      else onClose();
    } else if (e.key === "Enter" && !app && shown[0] && (e.target as HTMLElement).tagName === "INPUT") {
      e.preventDefault();
      choose(shown[0]);
    } else if (e.key === "Enter" && app && preview && !busy && (e.target as HTMLElement).tagName !== "BUTTON" && (e.target as HTMLElement).tagName !== "SELECT") {
      e.preventDefault();
      run();
    }
  };
  const other = app && preview && !app.formats.includes(preview.format) && app.id !== "other";

  if (!app)
    return (
      <div className="pw-form pw-import" onKeyDown={onKey}>
        <div className="pw-import-head">
          <span className="set-label">Which password manager do you use?</span>
          <span className="mrow-fill" />
          <input autoFocus className="plain pw-import-filter" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search password managers" spellCheck={false} />
        </div>
        <div className="pw-app-grid" role="list">
          {shown.map((a, i) => (
            <button type="button" role="listitem" key={a.id} className={`pw-app${needle && i === 0 ? " first" : ""}`} onClick={() => choose(a)} data-tip={needle && i === 0 ? "Enter" : undefined}>
              <PwAppLogo app={a} />
              <span className="pw-app-name">{a.name}</span>
              {a.id === last && !needle && <span className="pw-app-last muted">last time</span>}
            </button>
          ))}
          {shown.length === 0 && <div className="muted small">No match. Pick Other (CSV) when your app exports a CSV file.</div>}
        </div>
        <div className="pw-actions">
          <span className="small muted">Type to search, Enter picks the first.</span>
          <span className="mrow-fill" />
          <button type="button" className="btn sm ghost" onClick={onClose} data-tip="Esc">
            Cancel
          </button>
        </div>
      </div>
    );

  return (
    <div className="pw-form pw-import" onKeyDown={onKey}>
      <div className="pw-import-head">
        <PwAppLogo app={app} size={32} />
        <span className="set-label">Import from {app.name}</span>
        <span className="mrow-fill" />
        <button type="button" className="btn sm ghost" onClick={back} data-tip="Pick another app · Esc">
          Change
        </button>
      </div>
      <ol className="pw-steps">
        {app.steps.map((t) => (
          <li key={t}>{t}</li>
        ))}
        <li>Drop the file below.</li>
      </ol>
      <label
        className={`pw-drop${drag ? " over" : ""}${file ? " has" : ""}`}
        onDragOver={(e) => (e.preventDefault(), setDrag(true))}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          void pick(e.dataTransfer.files?.[0]);
        }}
      >
        <input autoFocus type="file" accept={app.accept} onChange={(e) => void pick(e.target.files?.[0])} aria-label="Export file" />
        {reading ? (
          <span>Reading…</span>
        ) : file ? (
          <span>
            <b>{file.name}</b> <span className="muted">· click to pick another</span>
          </span>
        ) : (
          <span>
            Drop the export file here or <u>choose it</u> <span className="muted">({app.accept.split(",").join(" ")})</span>
          </span>
        )}
      </label>
      {preview && (
        <div className="small pw-preview">
          {other && <div className="pw-note">This file is a {preview.label.replace(/ \(.*\)$/, "")} export, not {app.name}. Taskdesk reads it as what it is.</div>}
          Found {preview.logins} logins, {preview.cards} cards, {preview.notes} notes{preview.skipped ? `, ${preview.skipped} skipped` : ""}.
          {preview.warnings.map((w) => (
            <div key={w} className="muted">
              {w}
            </div>
          ))}
        </div>
      )}
      {error && <Notice tone="danger" inline>{error}</Notice>}
      <div className="pw-actions">
        <span className="small">Into</span>
        <Select value={target} onChange={setTarget} ariaLabel="Into vault" options={page.vaults.map((v) => ({ value: v.slug, label: `${v.name} (${LEVEL[v.level].label})` }))} />
        <span className="mrow-fill" />
        <button type="button" className="btn sm ghost" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="btn sm primary" disabled={!preview || busy} onClick={run} data-tip="Enter">
          {busy ? "Importing…" : preview ? `Import ${preview.logins + preview.cards + preview.notes}` : "Import"}
        </button>
      </div>
    </div>
  );
}

function CopyConnected({ page, flash, reload }: { page: Extract<PwPage, { available: true }>; flash: (t: string) => void; reload: () => void }) {
  const free = page.connected.filter((c) => c.tier === "free");
  const [from, setFrom] = useState(free[0]?.slug ?? "");
  const [to, setTo] = useState(page.vaults[0]?.slug ?? "");
  const [sync, setSync] = useState(true);
  const [busy, setBusy] = useState(false);
  const syncing = page.vaults.filter((v) => v.from?.sync);
  const run = () => {
    setBusy(true);
    api
      .passwordCopy(from, to, sync)
      .then((r) => (flash(`Copied: ${r.added} new, ${r.updated} updated${r.failed ? `, ${r.failed} could not be read` : ""}.`), reload()))
      .catch((e) => flash((e as Error).message))
      .finally(() => setBusy(false));
  };
  return (
    <SetGroup title="Copy a connected vault in" note="Reads every login of a connected vault that fills at once and stores it in one of your vaults. Kept in sync: copied again every 6 hours. Vaults that ask you each time cannot be read by the server: export them from the app and import the file.">
      <div className="pw-actions">
        <Select value={from} onChange={setFrom} ariaLabel="From" options={free.map((c) => ({ value: c.slug, label: `${c.name} (${c.manager})` }))} />
        <span className="small">into</span>
        <Select value={to} onChange={setTo} ariaLabel="Into" options={page.vaults.map((v) => ({ value: v.slug, label: v.name }))} />
        <label className="small">
          <input type="checkbox" checked={sync} onChange={(e) => setSync(e.target.checked)} /> Keep in sync
        </label>
        <button type="button" className="btn sm primary" disabled={busy || !from || !to} onClick={run}>
          {busy ? "Copying…" : "Copy"}
        </button>
      </div>
      {syncing.map((v) => (
        <SetRow key={v.slug} label={`${v.name} ← ${page.connected.find((c) => c.slug === v.from!.vault)?.name ?? v.from!.vault}`}>
          <span className="muted small">{v.from!.error ? v.from!.error : v.from!.at ? `last copied ${new Date(v.from!.at).toLocaleString()}` : ""}</span>
          <button type="button" className="btn sm ghost" onClick={() => void api.passwordStopSync(v.slug).then(reload)}>
            Stop syncing
          </button>
        </SetRow>
      ))}
    </SetGroup>
  );
}
