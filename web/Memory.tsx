// Settings › Memory (⇧J, ⌘K "Memory"): the person's Taskdesk memory (server/memory.ts, docs/memory.md), one store every
// model shares. The mode (Taskdesk memory, each model its own, off), the notes with search, each note inline to read,
// edit or forget (to the trash, with Undo), the trash, and the import of Claude Code's own memory. No dialogs.
import { useEffect, useMemo, useRef, useState } from "react";
import { api, type MemoryMode, type MemoryNote, type MemoryNoteMeta, type MemoryState, type MemoryType } from "./api.ts";
import { SetGroup, SetRow, SetTitle } from "./Settings.tsx";
import { isTyping } from "./typing.ts";

const MODES: [MemoryMode, string, string][] = [
  ["taskdesk", "Taskdesk memory", "One memory for every model: Claude Code, Codex, Antigravity and local models read and write the same notes, also after a switch"],
  ["native", "Each model its own", "Claude Code keeps its own memory; the other models get none from Taskdesk"],
  ["off", "Off", "No memory: agents start every session without notes"],
];
const TYPES: MemoryType[] = ["user", "feedback", "project", "reference"];
const TYPE_TIP: Record<MemoryType, string> = {
  user: "Who you are: role, preferences",
  feedback: "How agents should work, with the why",
  project: "Ongoing work, goals, decisions",
  reference: "Where something is: a URL, a dashboard, a ticket",
};
const kb = (b: number) => (b < 1024 ? `${b} B` : `${(b / 1024).toFixed(b < 10240 ? 1 : 0)} KB`);

/** The notes that match the search words (all words, in name, description or type), newest first. */
export function filterNotes(notes: MemoryNoteMeta[], q: string): MemoryNoteMeta[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const hit = (n: MemoryNoteMeta) => words.every((w) => `${n.name} ${n.description} ${n.type ?? ""}`.toLowerCase().includes(w));
  return notes.filter(hit).sort((a, b) => b.mtimeMs - a.mtimeMs);
}

export function MemoryPage({ flash }: { flash: (text: string) => void }) {
  const [state, setState] = useState<MemoryState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  // The note just forgotten: a row with Undo above the list (the trash below keeps it too).
  const [gone, setGone] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const load = () =>
    api
      .memory()
      .then((s) => {
        setState(s);
        setError(null);
      })
      .catch((e) => setError((e as Error).message));
  useEffect(() => {
    void load();
  }, []);
  // "/" searches the notes while this page is open (the app's own "/" is the task search).
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key !== "/" || isTyping(e)) return;
      e.preventDefault();
      e.stopPropagation();
      searchRef.current?.focus();
    };
    window.addEventListener("keydown", on, true);
    return () => window.removeEventListener("keydown", on, true);
  }, []);
  const shown = useMemo(() => (state ? filterNotes(state.notes, q) : []), [state, q]);

  const setMode = (m: MemoryMode) =>
    void api
      .saveSettings({ memory: m })
      .then(() => load())
      .then(() => flash(m === "taskdesk" ? "Every model now shares one memory, from its next turn." : m === "native" ? "Each model keeps its own memory from its next turn." : "Memory is off from the next turn."))
      .catch((e) => flash((e as Error).message));
  const importNow = () => {
    setBusy(true);
    api
      .importMemory()
      .then((r) => {
        const n = r.imported.length + r.updated.length;
        flash(n ? `${n} note${n === 1 ? "" : "s"} from Claude Code imported.` : "Nothing new in Claude Code's memory.");
        return load();
      })
      .catch((e) => flash((e as Error).message))
      .finally(() => setBusy(false));
  };
  const forget = (name: string) =>
    void api
      .forgetMemoryNote(name)
      .then(() => {
        setOpen(null);
        setGone(name);
        void load();
      })
      .catch((e) => flash((e as Error).message));
  const restore = (name: string) =>
    void api
      .restoreMemoryNote(name)
      .then(() => load())
      .then(() => flash(`"${name}" is back.`))
      .catch((e) => flash((e as Error).message));

  if (error) return <SetTitle title="Memory"><span className="badge bad">{error}</span></SetTitle>;
  if (!state) return <SetTitle title="Memory" />;
  const l = state.lint;
  const issues = [
    l.duplicates.length && `${l.duplicates.length} pair${l.duplicates.length === 1 ? "" : "s"} that look like duplicates`,
    l.tooLong.length && `${l.tooLong.length} too long`,
    l.gonePaths.length && `${l.gonePaths.length} with a path that is gone`,
    l.secrets?.length && `${l.secrets.length} with a secret`,
    l.indexOver && "the index is over 4 KB",
  ].filter(Boolean) as string[];
  return (
    <>
      <SetTitle title="Memory">
        <button type="button" className="btn sm ghost" onClick={importNow} disabled={busy} data-tip="Bring in what Claude Code saved in its own memory folders (also runs every 6 hours)">
          {busy ? "Importing…" : "Import from Claude Code"}
        </button>
        <button type="button" className="btn sm primary" onClick={() => setAdding(true)} data-tip="Write a note yourself">
          Add note
        </button>
      </SetTitle>
      <SetGroup title="How agents remember" tip="Taskdesk memory: one store in your home folder (~/.taskdesk/memory) that every model uses. Claude Code reads it as its own memory; the other models through Taskdesk's memory tools.">
        <div className="seg mem-mode" role="radiogroup" aria-label="Memory">
          {MODES.map(([m, label, tip]) => (
            <button key={m} type="button" role="radio" aria-checked={state.setting === m} className={state.setting === m ? "on" : ""} onClick={() => setMode(m)} data-tip={tip}>
              {label}
            </button>
          ))}
        </div>
        {state.mode !== state.setting && (
          <SetRow label="This server">
            <span className="muted">An admin set it to “{MODES.find(([m]) => m === state.mode)?.[1]}” for everyone</span>
          </SetRow>
        )}
        <SetRow label="Notes" tip={state.dir}>
          <span className="muted">
            {l.notes} · {kb(l.bytes)} · index {kb(l.indexBytes)}
          </span>
        </SetRow>
        {issues.length > 0 && (
          <SetRow label="To tidy" tip="The nightly run merges duplicates, removes what is stale and keeps the index small">
            <span className="muted">{issues.join(" · ")}</span>
          </SetRow>
        )}
      </SetGroup>
      {adding && (
        <SetGroup title="New note">
          <NoteEditor
            onCancel={() => setAdding(false)}
            onSaved={(name) => {
              setAdding(false);
              void load();
              setOpen(name);
              flash(`Saved "${name}".`);
            }}
          />
        </SetGroup>
      )}
      <SetGroup title={`Notes${q ? ` · ${shown.length} of ${state.notes.length}` : ""}`}>
        <div className="mrow mem-search">
          <input ref={searchRef} className="set-input" placeholder="Search notes  /" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Escape" && (setQ(""), e.currentTarget.blur())} aria-label="Search notes" spellCheck={false} />
        </div>
        {gone && (
          <div className="mrow mem-gone">
            <span>
              Forgot “{gone}”.
            </span>
            <span className="mrow-fill" />
            <button type="button" className="btn sm ghost" onClick={() => (restore(gone), setGone(null))}>
              Undo
            </button>
          </div>
        )}
        {shown.length === 0 && <div className="mrow muted mem-empty">{state.notes.length ? "No note matches." : "No notes yet. Agents save what you tell them to remember, and the nightly run adds what the day taught."}</div>}
        {shown.map((n) => (
          <NoteRow key={n.name} note={n} open={open === n.name} onToggle={() => setOpen(open === n.name ? null : n.name)} onForget={() => forget(n.name)} onSaved={() => void load()} flash={flash} />
        ))}
      </SetGroup>
      {state.trash.length > 0 && (
        <SetGroup title="Trash" tip="Forgotten notes: bring one back with Restore. The trash keeps the last 200 for 180 days.">
          {state.trash.slice(0, 8).map((t) => (
            <SetRow key={`${t.name}-${t.at}`} label={<span className="mem-trash-name">{t.name}</span>}>
              <span className="muted">{new Date(t.at).toLocaleDateString()}</span>
              {!state.notes.some((n) => n.name === t.name) && (
                <button type="button" className="btn sm ghost" onClick={() => restore(t.name)}>
                  Restore
                </button>
              )}
            </SetRow>
          ))}
        </SetGroup>
      )}
    </>
  );
}

function NoteRow({ note, open, onToggle, onForget, onSaved, flash }: { note: MemoryNoteMeta; open: boolean; onToggle: () => void; onForget: () => void; onSaved: () => void; flash: (t: string) => void }) {
  const [full, setFull] = useState<MemoryNote | null>(null);
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (!open) {
      setEditing(false);
      return;
    }
    api
      .memoryNote(note.name)
      .then(setFull)
      .catch((e) => flash((e as Error).message));
  }, [open, note.name, note.mtimeMs]);
  return (
    <div className={`mem-note ${open ? "open" : ""}`}>
      <button type="button" className="mrow mem-head" onClick={onToggle} aria-expanded={open}>
        <span className={`badge mem-type t-${note.type ?? "none"}`} data-tip={TYPE_TIP[(note.type ?? "") as MemoryType] ?? "No type"}>
          {note.type ?? "note"}
        </span>
        <span className="mem-text">
          <span className="mem-name">{note.name}</span>
          <span className="mem-desc">{note.description}</span>
        </span>
        <span className="muted mem-date">{note.updated ?? new Date(note.mtimeMs).toISOString().slice(0, 10)}</span>
      </button>
      {open && full && !editing && (
        <div className="mem-body">
          <pre>{full.body}</pre>
          <div className="mem-meta muted">
            {full.source && <span>from {full.source}</span>}
            {full.project && <span>only in {full.project}</span>}
          </div>
          <div className="mem-actions">
            <button type="button" className="btn sm ghost" onClick={() => setEditing(true)}>
              Edit
            </button>
            <button type="button" className="btn sm ghost danger" onClick={onForget} data-tip="To the trash: Undo, or Restore below">
              Forget
            </button>
          </div>
        </div>
      )}
      {open && full && editing && (
        <div className="mem-body">
          <NoteEditor
            note={full}
            onCancel={() => setEditing(false)}
            onSaved={() => {
              setEditing(false);
              onSaved();
              flash(`Saved "${note.name}".`);
            }}
          />
        </div>
      )}
    </div>
  );
}

/** Inline editor of one note (new or existing): type, one-line description, the text. ⌘↵ saves, esc cancels. */
function NoteEditor({ note, onCancel, onSaved }: { note?: MemoryNote; onCancel: () => void; onSaved: (name: string) => void }) {
  const [type, setType] = useState<MemoryType>(((note?.type as MemoryType) ?? "user") as MemoryType);
  const [description, setDescription] = useState(note?.description ?? "");
  const [body, setBody] = useState(note?.body ?? "");
  const [err, setErr] = useState<string | null>(null);
  const [similar, setSimilar] = useState(false);
  const save = () => {
    setErr(null);
    api
      .saveMemoryNote({ name: note?.name, type, description, body, ...(similar ? { new: true } : {}) })
      .then((r) => onSaved(r.name))
      .catch((e) => {
        const m = (e as Error).message;
        setErr(m);
        if (/nearly the same/.test(m)) setSimilar(true);
      });
  };
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      save();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onCancel();
    }
  };
  return (
    <div className="mem-edit" onKeyDown={keys}>
      <div className="seg mem-types" role="radiogroup" aria-label="Type">
        {TYPES.map((t) => (
          <button key={t} type="button" role="radio" aria-checked={type === t} className={type === t ? "on" : ""} onClick={() => setType(t)} data-tip={TYPE_TIP[t]}>
            {t}
          </button>
        ))}
      </div>
      <input className="set-input" placeholder="One line: what it is and when it matters" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={200} autoFocus={!note} aria-label="Description" />
      <textarea className="set-input mem-area" placeholder={type === "feedback" || type === "project" ? "The fact. Then a line **Why:** with the reason." : "The fact, in plain words."} value={body} onChange={(e) => setBody(e.target.value)} rows={Math.min(14, Math.max(4, body.split("\n").length + 1))} aria-label="Text" />
      {err && <div className="mem-err">{err}</div>}
      <div className="mem-actions">
        <button type="button" className="btn sm ghost" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="btn sm primary" onClick={save} disabled={!description.trim() || !body.trim()} data-tip="⌘↵">
          {similar ? "Save anyway" : "Save"}
        </button>
      </div>
    </div>
  );
}
