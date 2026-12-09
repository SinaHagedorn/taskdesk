// To-dos (docs/todos.md): the one list of things to do, an issue tracker like Linear shared with the team. One page
// (#/todos, G T, the sidebar's To-dos row) with a filter, Mine (the default: what I do myself, my done cards' to-dos
// included) · All · Agents (F), and two views: Board (the default) with up to four lanes, Todo · I do it · Agent does it
// · Done, and List, by status or by who. A card dropped on Agents starts an agent's task on it; the Agents lane
// shows each task live (working with its Now line, needs you). The quick add on top takes one line; a small model then
// names, files and labels it in the background (server/issuetidy.ts). A click opens the details pane on the right:
// everything edits in place, no dialogs. Keys on this page: C new issue, J/K move, ↵ open, S status, P priority,
// A start with an agent, M give it to me, F Mine/All/Agents, X done, ⌫ delete (Z undo), V board/list, / search, Esc close.
// The open to-dos of done cards are issues assigned to me (server/issues.ts `syncCardTodos`): ticking one ticks its card.
import { DatePick, TimePick } from "./DatePick.tsx";
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from "react";
import { api, type Issue, type IssueFields, type IssueGroup, type IssueList, type IssueStatus, type Task } from "./api.ts";
import { I } from "./icons.tsx";
import { Select } from "./ui.tsx";
import { needsYou } from "./view.ts";
import { LANES, LIST_ORDER, PRIORITY_NAMES, STATUS_NAMES, WHO, addFieldsFor, byDone, byPriority, cleanWho, dropInto, issueBack, issueChangeText, laneOf, lanesFor, matches, nextWho, quickAddHow, shownFor, type AddTarget, type LaneId, type Who } from "./issues.ts";
import { GROUP_COLORS, REMIND_STEPS, dueLabel, hasTime, remindLabel } from "./todos.ts";
import { NEW_TODO, TODOS_EVENT } from "./Todos.tsx";
import { record, undoable } from "./undo.ts";
import { getLang, langLocale, serverText, t, useT } from "./i18n.ts";
import { isTyping } from "./typing.ts";

/** After an undo: every list of to-dos loads again (this page, the sidebar). */
const reloadTodos = () => void window.dispatchEvent(new Event(TODOS_EVENT));

const store = {
  get: (k: string) => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k: string, v: string) => {
    try {
      localStorage.setItem(k, v);
    } catch {
      // private mode
    }
  },
};

/** The page's filter (Mine · All · Agents) from App.tsx: ⌘K "To-dos: …" sends it with the filter as `detail`. */
export const TODOS_WHO = "taskdesk:todos-who";

const STATUS_ORDER: IssueStatus[] = ["backlog", "todo", "progress", "review", "done", "canceled"];
const DAY = 86_400_000;

export function StatusIcon({ s, size = 14 }: { s: IssueStatus; size?: number }) {
  const tr = useT();
  const c = { backlog: "var(--ink-disabled)", todo: "var(--ink-muted)", progress: "#d97706", review: "#16a34a", done: "var(--info)", canceled: "var(--ink-disabled)" }[s];
  return (
    <svg className="is-st" width={size} height={size} viewBox="0 0 14 14" aria-label={tr(STATUS_NAMES[s])} role="img">
      {s === "backlog" && <circle cx="7" cy="7" r="5.5" fill="none" stroke={c} strokeWidth="1.5" strokeDasharray="2.2 2" />}
      {s === "todo" && <circle cx="7" cy="7" r="5.5" fill="none" stroke={c} strokeWidth="1.5" />}
      {s === "progress" && (
        <>
          <circle cx="7" cy="7" r="5.5" fill="none" stroke={c} strokeWidth="1.5" />
          <path d="M7 3.5A3.5 3.5 0 0 1 7 10.5Z" fill={c} />
        </>
      )}
      {s === "review" && (
        <>
          <circle cx="7" cy="7" r="5.5" fill="none" stroke={c} strokeWidth="1.5" />
          <path d="M7 3.5A3.5 3.5 0 1 1 3.5 7H7Z" fill={c} />
        </>
      )}
      {s === "done" && (
        <>
          <circle cx="7" cy="7" r="6.25" fill={c} />
          <path d="M4.5 7.2l1.8 1.8 3.3-3.6" fill="none" stroke="var(--surface)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
      {s === "canceled" && (
        <>
          <circle cx="7" cy="7" r="6.25" fill={c} />
          <path d="M5 5l4 4M9 5l-4 4" stroke="var(--surface)" strokeWidth="1.5" strokeLinecap="round" />
        </>
      )}
    </svg>
  );
}

/** "+ tag" in a to-do's details: type to filter the tags, ↑ ↓ and Enter or a click pick one; a new name makes the tag.
 *  Our own list (no browser datalist), each tag with its colour. */
function TagPick({ value, onChange, tags, onPick }: { value: string; onChange: (v: string) => void; tags: { name: string; color: string }[]; onPick: (t: string) => void }) {
  const tr = useT();
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const q = value.trim().toLowerCase();
  const shown = tags.filter((t) => t.name.toLowerCase().includes(q)).slice(0, 12);
  const fresh = q && !tags.some((t) => t.name.toLowerCase() === q) ? value.trim() : null;
  const rows: { name: string; color?: string; fresh?: boolean }[] = [...shown, ...(fresh ? [{ name: fresh, fresh: true }] : [])];
  const pick = (n: string) => {
    onPick(n);
    setHi(0);
  };
  return (
    <span className={`select tag-pick ${open && rows.length ? "open" : ""}`}>
      <input
        className="is-inline-input small"
        value={value}
        placeholder={tr("+ tag")}
        role="combobox"
        aria-expanded={open && rows.length > 0}
        aria-label={tr("Add a tag")}
        onFocus={() => setOpen(true)}
        onBlur={() => (setOpen(false), value.trim() && pick(value.trim()))}
        onChange={(e) => (onChange(e.target.value), setHi(0), setOpen(true))}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") (e.preventDefault(), setHi((h) => Math.min(rows.length - 1, h + 1)));
          else if (e.key === "ArrowUp") (e.preventDefault(), setHi((h) => Math.max(0, h - 1)));
          else if (e.key === "Enter") (e.preventDefault(), rows[hi] ? pick(rows[hi].name) : value.trim() && pick(value.trim()));
          else if (e.key === "Escape") (e.stopPropagation(), onChange(""), (e.target as HTMLInputElement).blur());
        }}
      />
      {open && rows.length > 0 && (
        <ul className="select-list" role="listbox" aria-label={tr("Tags")}>
          {rows.map((r, k) => (
            <li key={r.name + (r.fresh ? "+" : "")} role="option" aria-selected={k === hi} className={k === hi ? "hi" : ""} onMouseEnter={() => setHi(k)} onMouseDown={(e) => (e.preventDefault(), pick(r.name))}>
              <span className="select-ico">{r.fresh ? <I.plus /> : <i className="tag-dot" style={{ background: r.color }} />}</span>
              {r.fresh ? tr("Make the tag “{name}”", { name: r.name }) : r.name}
            </li>
          ))}
        </ul>
      )}
    </span>
  );
}

export function PriorityIcon({ p }: { p: number }) {
  const tr = useT();
  if (p === 1)
    return (
      <svg className="is-prio urgent" width="14" height="14" viewBox="0 0 14 14" role="img" aria-label={tr("Urgent")}>
        <rect x="1" y="1" width="12" height="12" rx="3" fill="var(--danger)" />
        <path d="M7 3.8v4M7 10v.2" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  if (!p)
    return (
      <svg className="is-prio" width="14" height="14" viewBox="0 0 14 14" role="img" aria-label={tr("No priority")}>
        <path d="M3 7h1.5M6.25 7h1.5M9.5 7H11" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  return (
    <svg className="is-prio" width="14" height="14" viewBox="0 0 14 14" role="img" aria-label={tr(PRIORITY_NAMES[p])}>
      {[0, 1, 2].map((i) => (
        <rect key={i} x={2 + i * 3.7} y={9 - i * 3} width="2.6" height={3 + i * 3} rx=".8" fill="currentColor" opacity={i < 5 - p ? 1 : 0.25} />
      ))}
    </svg>
  );
}

function Avatar({ who, people, task }: { who: string | null; people: IssueList["people"]; task?: Task }) {
  const tr = useT();
  if (who === "agent") {
    const state = task ? (task.status === "archived" ? "" : task.busy || task.status === "working" ? "working" : needsYou(task) ? "needs" : "") : "";
    return (
      <span className={`is-av agent ${state}`} data-tip={tr("An agent does it")}>
        <I.orchestrator />
      </span>
    );
  }
  if (!who) return <span className="is-av none" data-tip={tr("Nobody yet")} />;
  const name = people.find((p) => p.id === who)?.name ?? who;
  return (
    <span className="is-av person" data-tip={name === "You" ? tr("I do it") : name}>
      {(name === "You" ? tr("Y") : name[0] ?? "?").toUpperCase()}
    </span>
  );
}

/** The live state of an agent's task: working (with its Now line), needs you, or done. */
export function AgentState({ task }: { task?: Task }) {
  const tr = useT();
  if (!task) return null;
  if (task.status === "archived") return <span className="is-pill done">{tr("Archived")}</span>;
  if (needsYou(task)) return <span className="is-pill needs"><i />{task.pending === "done" ? tr("Done · check it") : tr("Needs you")}</span>;
  if (task.busy || task.status === "working") return <span className="is-pill working"><i />{tr("Working")}</span>;
  return <span className="is-pill idle">{tr("Idle")}</span>;
}

const pad = (n: number) => String(n).padStart(2, "0");
const dayOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function Due({ due, done }: { due?: string; done?: boolean }) {
  const tr = useT();
  if (!due) return null;
  const l = dueLabel(due, Date.now(), tr);
  return <span className={`is-due ${done ? "" : l.tone}`}>{l.text}</span>;
}

type Props = {
  tasks: Task[];
  multi: boolean;
  onOpenTask: (t: Task) => void;
  flash: (m: string, o?: { undo?: boolean }) => void;
  onBack: () => void;
  /** Beside a task (web/side.ts, the split version): always the list, the page keys only after a click into it. */
  side?: boolean;
  /** The full page: its button to show the to-dos beside the task instead (⇧J). */
  onBeside?: () => void;
};

export function IssuesPage({ tasks, multi, onOpenTask, flash, onBack, side = false, onBeside }: Props) {
  const tr = useT();
  const [data, setData] = useState<IssueList | null>(null);
  const [savedView, setView] = useState<"board" | "list">(() => (store.get("issues:view") === "list" ? "list" : "board"));
  const view = side ? "list" : savedView;
  // Beside a task the page's keys work only while the person works in it (the last click was inside).
  const rootRef = useRef<HTMLElement>(null);
  const active = useRef(!side);
  useEffect(() => {
    if (!side) return;
    const on = (e: PointerEvent) => {
      active.current = !!rootRef.current?.contains(e.target as Node);
    };
    window.addEventListener("pointerdown", on, true);
    return () => window.removeEventListener("pointerdown", on, true);
  }, [side]);
  const [group, setGroup] = useState<string>(() => store.get("issues:group") ?? "all");
  const [who, setWho] = useState<Who>(() => cleanWho(store.get("issues:who"), store.get("issues:mine")));
  const [listBy, setListBy] = useState<"status" | "who">(() => (store.get("issues:listBy") === "who" ? "who" : "status"));
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [showOldDone, setShowOldDone] = useState(false);
  /** Board columns folded to a thin strip (this device), e.g. Done. */
  const [shutLanes, setShutLanes] = useState<LaneId[]>(() => (store.get("issues:folded") ?? "").split(",").filter((x): x is LaneId => LANES.some((l) => l.id === x)));
  useEffect(() => store.set("issues:folded", shutLanes.join(",")), [shutLanes]);
  const toggleFold = (id: LaneId) => setShutLanes((f) => (f.includes(id) ? f.filter((x) => x !== id) : [...f, id]));
  const [menu, setMenu] = useState(false);
  const [groupsOpen, setGroupsOpen] = useState(false);
  const [addingAt, setAddingAt] = useState<string | null>(null);
  // Undo (Z): every change here goes on the app's one history (undo.ts); App.tsx's Z takes them back, newest first.
  const [importing, setImporting] = useState(false);
  const addRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const load = useCallback(() => {
    api
      .issues()
      .then(setData)
      .catch((e: Error) => flash(e.message));
  }, [flash]);
  useEffect(() => {
    load();
    const on = () => load();
    window.addEventListener(TODOS_EVENT, on);
    return () => window.removeEventListener(TODOS_EVENT, on);
  }, [load]);
  useEffect(() => {
    const on = () => setTimeout(() => addRef.current?.focus(), 0);
    // ⇧T (App.tsx) while this page shows: the quick add, not the sidebar's editor (YourTodos does not listen then).
    window.addEventListener(NEW_TODO, on);
    return () => window.removeEventListener(NEW_TODO, on);
  }, []);
  useEffect(() => store.set("issues:view", savedView), [savedView]);
  useEffect(() => store.set("issues:group", group), [group]);
  useEffect(() => store.set("issues:who", who), [who]);
  useEffect(() => {
    const on = (e: Event) => setWho(cleanWho((e as CustomEvent<string>).detail));
    window.addEventListener(TODOS_WHO, on);
    return () => window.removeEventListener(TODOS_WHO, on);
  }, []);
  useEffect(() => store.set("issues:listBy", listBy), [listBy]);

  const me = data?.me ?? "me";
  const people = data?.people ?? [];
  const groups = data?.groups ?? [];
  const taskOf = useCallback((id?: string) => (id ? tasks.find((t) => t.id === id) : undefined), [tasks]);
  // A group that is gone (removed, or made private by someone else): back to all.
  useEffect(() => {
    if (data && group !== "all" && group !== "none" && !groups.some((g) => g.id === group)) setGroup("all");
  }, [data, group, groups]);

  /** Change an issue at once on screen, then on the server; on an error load the truth again. */
  const edit = useCallback(
    (i: Issue, fields: IssueFields) => {
      const back = issueBack(i, fields);
      record(issueChangeText(i, fields, tr), () => api.editIssue(i.id, back).then(reloadTodos));
      setData((d) => (d ? { ...d, issues: d.issues.map((x) => (x.id === i.id ? optimistic(x, fields) : x)) } : d));
      return api.editIssue(i.id, fields).then(
        (n) => setData((d) => (d ? { ...d, issues: d.issues.map((x) => (x.id === n.id ? n : x)) } : d)),
        (e: Error) => {
          flash(e.message);
          load();
        },
      );
    },
    [flash, load, tr],
  );

  const startAgent = useCallback(
    (i: Issue, note?: string) => {
      if (i.agentTask && taskOf(i.agentTask) && taskOf(i.agentTask)!.status !== "archived") {
        onOpenTask(taskOf(i.agentTask)!);
        return;
      }
      setData((d) => (d ? { ...d, issues: d.issues.map((x) => (x.id === i.id ? { ...x, assignee: "agent", status: "progress" } : x)) } : d));
      undoable(
        tr("Started an agent on “{text}”", { text: i.text.slice(0, 40) }),
        () => api.todoTask({ id: i.id }, note),
        async (t) => {
          // The agent stops, its task goes, and the to-do is back where it was.
          await api.action(t.id, "stop").catch(() => {});
          await api.action(t.id, "delete");
          await api.editIssue(i.id, { assignee: i.assignee, status: i.status, taskId: i.taskId ?? null });
          reloadTodos();
        },
      ).then(
        () => {
          flash(tr("An agent started on \"{text}\"", { text: i.text.slice(0, 40) }), { undo: true });
          load();
        },
        (e: Error) => {
          flash(e.message);
          load();
        },
      );
    },
    [flash, load, onOpenTask, taskOf, tr],
  );

  const remove = useCallback(
    (i: Issue) => {
      setData((d) => (d ? { ...d, issues: d.issues.filter((x) => x.id !== i.id) } : d));
      if (open === i.id) setOpen(null);
      undoable(tr("Deleted “{text}”", { text: i.text.slice(0, 40) }), () => api.deleteIssue(i.id), () => api.restoreIssue(i).then(reloadTodos)).then(
        () => flash(tr("Deleted “{text}”", { text: i.text.slice(0, 40) }), { undo: true }),
        (e: Error) => {
          flash(e.message);
          load();
        },
      );
    },
    [flash, load, open, tr],
  );

  // What shows: the group filter, Mine · All · Agents, the search.
  const shown = useMemo(() => {
    const all = data?.issues ?? [];
    return all.filter((i) => {
      if (group === "none" ? !!i.group : group !== "all" && i.group !== group) return false;
      if (!shownFor(i, who, me)) return false;
      return matches(i, q);
    });
  }, [data, group, who, me, q]);
  const shownLanes = useMemo(() => LANES.filter((l) => lanesFor(who).includes(l.id)), [who]);
  // The board's lanes, in order.
  const lanes = useMemo(() => {
    const by: Record<LaneId, Issue[]> = { backlog: [], people: [], agents: [], done: [] };
    for (const i of shown) by[laneOf(i)].push(i);
    const manual = (a: Issue, b: Issue) => (a.order ?? 0) - (b.order ?? 0) || b.at - a.at;
    by.backlog.sort(manual);
    by.people.sort((a, b) => (a.due && b.due ? a.due.localeCompare(b.due) : a.due ? -1 : b.due ? 1 : manual(a, b)));
    by.agents.sort(manual);
    by.done.sort(byDone);
    return by;
  }, [shown]);
  const recentDone = (i: Issue) => Date.now() - (i.doneAt ?? i.updatedAt) < 14 * DAY;
  const doneShown = showOldDone ? lanes.done : lanes.done.filter(recentDone);

  // The list's sections.
  const sections = useMemo(() => {
    if (listBy === "status")
      return LIST_ORDER.map((s) => ({ id: s, title: tr(STATUS_NAMES[s]), icon: <StatusIcon s={s} />, items: shown.filter((i) => i.status === s).sort(s === "done" || s === "canceled" ? byDone : byPriority) }));
    const who = [{ id: "agent", name: tr("An agent") }, ...people.map((p) => ({ id: p.id, name: p.id === me ? tr("You") : p.name })), { id: "", name: tr("Nobody yet") }];
    return who.map((w) => ({ id: w.id || "none", title: w.name, icon: <Avatar who={w.id || null} people={people} />, items: shown.filter((i) => (i.assignee ?? "") === w.id && i.status !== "done" && i.status !== "canceled").sort(byPriority) }));
  }, [listBy, shown, people, me, tr]);
  const [folded, setFolded] = useState<Record<string, boolean>>({ done: true, canceled: true });

  // The order J/K walks: what is on screen, top to bottom, lane by lane.
  const order = useMemo(() => {
    if (view === "board") return shownLanes.flatMap((l) => (l.id === "done" ? doneShown : lanes[l.id])).map((i) => i.id);
    return sections.flatMap((s) => (folded[s.id] ? [] : s.items)).map((i) => i.id);
  }, [view, lanes, doneShown, sections, folded, shownLanes]);
  const byId = useCallback((id: string | null) => (id ? data?.issues.find((x) => x.id === id) : undefined), [data]);
  const current = byId(open);

  const add = (raw: string, asked: "backlog" | "me" | "agent") => {
    const how = quickAddHow(who, asked);
    const title = raw.trim();
    if (!title) return;
    const g = group !== "all" && group !== "none" ? group : undefined;
    const fields: IssueFields & { title: string } = { title, tidy: true, ...(g ? { group: g } : {}), assignee: how === "me" ? me : null, status: how === "me" ? "todo" : "backlog" };
    undoable(tr("Added “{text}”", { text: title.slice(0, 40) }), () => api.addIssue(fields), (i) => api.deleteIssue(i.id).then(reloadTodos)).then(
      (i) => {
        setData((d) => (d ? { ...d, issues: [...d.issues.filter((x) => x.id !== i.id), i] } : d));
        setSel(i.id);
        if (how === "agent") startAgent(i);
        else flash(how === "me" ? tr("Added to your to-dos. We sort and tag it for you.") : tr("Added to the inbox. We sort and tag it for you."), { undo: true });
      },
      (e: Error) => flash(e.message),
    );
  };

  /** Add directly into a specific board column or list section (from its top-right + button). */
  const addAt = (raw: string, target: AddTarget, label: string) => {
    const title = raw.trim();
    if (!title) return;
    const g = group !== "all" && group !== "none" ? group : undefined;
    const init = addFieldsFor(target, me);
    const fields: IssueFields & { title: string } = { title, tidy: true, ...(g ? { group: g } : {}), status: init.status, assignee: init.assignee };
    undoable(tr("Added “{text}”", { text: title.slice(0, 40) }), () => api.addIssue(fields), (i) => api.deleteIssue(i.id).then(reloadTodos)).then(
      (i) => {
        setData((d) => (d ? { ...d, issues: [...d.issues.filter((x) => x.id !== i.id), i] } : d));
        setSel(i.id);
        if (init.startAgent) startAgent(i);
        else flash(tr("Added to {list}. We sort and tag it for you.", { list: label }), { undo: true });
      },
      (e: Error) => flash(e.message),
    );
  };

  const openInlineAdd = (key: string, unfoldSec?: string) => {
    if (unfoldSec) setFolded((f) => (f[unfoldSec] ? { ...f, [unfoldSec]: false } : f));
    setAddingAt((cur) => (cur === key ? null : key));
  };

  // Page keys: before the app's own (capture), only when not typing and no dialog is open.
  const keyState = useRef({ order, sel, open, view, data });
  keyState.current = { order, sel, open, view, data };
  useEffect(() => {
    const typing = () => isTyping();
    const on = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || document.querySelector(".scrim")) return;
      if (e.target instanceof Element && e.target.closest(".select.open")) return; // an open dropdown or calendar has its own keys
      if (!active.current && !rootRef.current?.contains(document.activeElement)) return;
      const s = keyState.current;
      const take = () => {
        e.preventDefault();
        e.stopImmediatePropagation();
      };
      if (e.key === "Escape") {
        if (typing()) {
          if (document.activeElement?.closest(".is-inline-add")) {
            take();
            setAddingAt(null);
            return;
          }
          if (document.activeElement?.closest(".issues-pg")) {
            take();
            (document.activeElement as HTMLElement).blur();
          }
          return;
        }
        if (menu || groupsOpen || addingAt) return take(), setMenu(false), setGroupsOpen(false), setAddingAt(null);
        if (s.open) return take(), setOpen(null);
        return;
      }
      if (typing()) return;
      const i = s.data?.issues.find((x) => x.id === s.sel);
      const k = e.key;
      const move = (d: number) => {
        take();
        const idx = s.sel ? s.order.indexOf(s.sel) : -1;
        const next = s.order[Math.max(0, Math.min(s.order.length - 1, idx + d))];
        if (next) {
          setSel(next);
          if (s.open) setOpen(next);
          document.querySelector(`[data-issue="${next}"]`)?.scrollIntoView({ block: "nearest" });
        }
      };
      if (k === "j" || k === "ArrowDown") return move(1);
      if (k === "k" || k === "ArrowUp") return move(-1);
      if (k === "c") return take(), addRef.current?.focus();
      if (k === "/") return take(), searchRef.current?.focus();
      if (k === "v") return take(), setView((v) => (v === "board" ? "list" : "board"));
      if (k === "f") return take(), setWho(nextWho);
      if (!i) return;
      if (k === "Enter") return take(), setOpen(i.id);
      if (k === "s") return take(), void edit(i, { status: STATUS_ORDER[(STATUS_ORDER.indexOf(i.status) + 1) % 5] });
      if (k === "p") return take(), void edit(i, { priority: (i.priority + 1) % 5 });
      if (k === "x") return take(), void edit(i, { status: i.status === "done" ? "todo" : "done" });
      if (k === "m") return take(), void edit(i, { assignee: me, ...(i.status === "backlog" ? { status: "todo" as const } : {}) });
      if (k === "a") return take(), startAgent(i);
      if (k === "Backspace" || k === "Delete") return take(), remove(i);
    };
    window.addEventListener("keydown", on, true);
    return () => window.removeEventListener("keydown", on, true);
  }, [edit, startAgent, remove, me, menu, groupsOpen, addingAt]);

  // Drag and drop on the board.
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<{ lane: LaneId; before: string | null } | null>(null);
  const drop = (lane: LaneId, before: string | null) => {
    const i = byId(drag);
    setDrag(null);
    setOver(null);
    if (!i) return;
    const list = (lane === "done" ? doneShown : lanes[lane]).filter((x) => x.id !== i.id);
    const at = before ? list.findIndex((x) => x.id === before) : list.length;
    const prev = list[at - 1]?.order;
    const next = list[at]?.order;
    const ord = prev === undefined && next === undefined ? i.order : prev === undefined ? next! - 1 : next === undefined ? prev + 1 : (prev + next) / 2;
    if (lane === laneOf(i)) {
      if (lane !== "done" && lane !== "people") void edit(i, { order: ord });
      return;
    }
    if (lane === "agents") {
      void edit(i, { order: ord }).then(() => startAgent(i));
      return;
    }
    void edit(i, { ...dropInto(lane, i, me), order: ord });
  };

  const groupOf = (id?: string) => (id ? groups.find((g) => g.id === id) : undefined);
  const counts = useMemo(() => ({ open: shown.filter((i) => i.status !== "done" && i.status !== "canceled").length }), [shown]);

  const card = (i: Issue) => {
    const g = groupOf(i.group);
    const t = taskOf(i.agentTask);
    return (
      <div
        key={i.id}
        data-issue={i.id}
        className={`is-card ${sel === i.id ? "sel" : ""} ${open === i.id ? "open" : ""} ${drag === i.id ? "dragging" : ""} ${over?.before === i.id ? "drop-before" : ""}`}
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData("text/plain", i.key);
          e.dataTransfer.effectAllowed = "move";
          setDrag(i.id);
        }}
        onDragEnd={() => {
          setDrag(null);
          setOver(null);
        }}
        onDragOver={(e) => {
          if (!drag) return;
          e.preventDefault();
          e.stopPropagation();
          const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
          const lane = laneOfEl(e.currentTarget as HTMLElement);
          if (lane) setOver({ lane, before: e.clientY < r.top + r.height / 2 ? i.id : nextIdIn(lane, i.id) });
        }}
        onClick={() => {
          setSel(i.id);
          setOpen(i.id);
        }}
      >
        <div className="is-card-top">
          {g && (
            <span className="is-card-group">
              <span className="is-gdot" style={{ background: g.color }} />
              {g.name}
            </span>
          )}
          <span className="sp" />
          {i.priority > 0 && <PriorityIcon p={i.priority} />}
          <Avatar who={i.assignee} people={people} task={t} />
        </div>
        <div className="is-card-title">{i.text}</div>
        {i.assignee === "agent" && t && i.status !== "done" && (
          <div className="is-card-now">
            <AgentState task={t} />
            {t.now?.text && (t.busy || t.status === "working") && <span className="is-now">{serverText(t.now.text)}</span>}
          </div>
        )}
        {(i.labels.length > 0 || i.due || (i.card && taskOf(i.taskId)) || (i.status !== "backlog" && i.status !== "todo" && i.status !== "done" && i.assignee !== "agent")) && (
          <div className="is-card-meta">
            {i.status === "review" || (i.status === "progress" && i.assignee !== "agent") ? (
              <span className="is-stchip">
                <StatusIcon s={i.status} size={12} />
                {tr(STATUS_NAMES[i.status])}
              </span>
            ) : null}
            {i.labels.map((l) => (
              <Lbl key={l} name={l} labels={data?.labels} />
            ))}
            <Due due={i.due} done={i.status === "done"} />
            {i.card && taskOf(i.taskId) && (
              <span className="is-from" title={tr("From this task's done card")}>
                {taskOf(i.taskId)!.title}
              </span>
            )}
          </div>
        )}
      </div>
    );
  };
  const laneOfEl = (el: HTMLElement) => (el.closest("[data-lane]") as HTMLElement | null)?.dataset.lane as LaneId | undefined;
  const nextIdIn = (lane: LaneId, id: string) => {
    const l = lane === "done" ? doneShown : lanes[lane];
    const k = l.findIndex((x) => x.id === id);
    return l[k + 1]?.id ?? null;
  };
  // Under Mine the people's lane is only mine: "I do it"; with several people and All or Agents, "We do it".
  const we = multi && who !== "mine";
  const laneTitle: Record<LaneId, ReactNode> = {
    backlog: (
      <>
        <StatusIcon s="backlog" /> {tr("Todo")}
      </>
    ),
    people: (
      <>
        <I.user /> {we ? tr("We do it") : tr("I do it")}
      </>
    ),
    agents: (
      <>
        <I.orchestrator /> {tr("Agent does it")}
      </>
    ),
    done: (
      <>
        <StatusIcon s="done" /> {tr("Done")}
      </>
    ),
  };
  const laneHint: Record<LaneId, string> = { backlog: tr("not started"), people: tr("by due date"), agents: tr("working on it"), done: showOldDone ? tr("all") : tr("last 14 days") };

  const board = (
    <div className="is-board" style={{ gridTemplateColumns: shownLanes.map((l) => (shutLanes.includes(l.id) ? "44px" : "var(--lane-w)")).join(" ") }}>
      {shownLanes.map((l) => {
        const items = l.id === "done" ? doneShown : lanes[l.id];
        const n = items.length;
        const shut = shutLanes.includes(l.id);
        const name = tr(LANES.find((x) => x.id === l.id)?.name ?? l.id);
        const addName = l.id === "people" && we ? tr("We do it") : name;
        return (
          <section
            key={l.id}
            className={`is-lane ${l.id} ${shut ? "folded" : ""} ${over?.lane === l.id ? "over" : ""}`}
            data-lane={l.id}
            onDragOver={(e) => {
              if (!drag) return;
              e.preventDefault();
              if (over?.lane !== l.id || over.before !== null) {
                const target = e.target as HTMLElement;
                if (!target.closest(".is-card")) setOver({ lane: l.id, before: null });
              }
            }}
            onDragLeave={(e) => {
              if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) setOver((o) => (o?.lane === l.id ? null : o));
            }}
            onDrop={(e: DragEvent) => {
              e.preventDefault();
              drop(l.id, over?.lane === l.id ? over.before : null);
            }}
          >
            {shut ? (
              <button type="button" className="is-lane-strip" onClick={() => toggleFold(l.id)} aria-label={tr("Show the column {name}", { name })} data-tip={tr("Show {name}", { name })}>
                <I.chevron />
                <span className="n">{n}</span>
                <span className="is-lane-vname">{laneTitle[l.id]}</span>
              </button>
            ) : (
            <header className="is-lane-head">
              <span className="is-lane-title">{laneTitle[l.id]}</span>
              <span className="n">{n}</span>
              <span className="sp" />
              <span className="hint">{laneHint[l.id]}</span>
              <span className="is-lane-acts">
                <button
                  type="button"
                  className={`is-lane-add ${addingAt === `lane:${l.id}` ? "on" : ""}`}
                  onClick={() => openInlineAdd(`lane:${l.id}`)}
                  aria-label={tr("Add to {name}", { name: addName })}
                  data-tip={tr("Add to {name}", { name: addName })}
                >
                  <I.plus />
                </button>
                <button type="button" className="is-lane-fold" onClick={() => toggleFold(l.id)} aria-label={tr("Fold the column {name}", { name })} data-tip={tr("Fold this column")}>
                  <I.chevron />
                </button>
              </span>
            </header>
            )}
            {!shut && <div className="is-lane-body">
              {addingAt === `lane:${l.id}` && (
                <InlineAdd
                  variant="card"
                  placeholder={l.id === "agents" ? tr("Start an agent on…") : tr("Add to {name}…", { name: addName })}
                  submitLabel={l.id === "agents" ? tr("Start##verb") : tr("Add")}
                  agent={l.id === "agents"}
                  group={groupOf(group)}
                  onAdd={(t) => addAt(t, { kind: "lane", lane: l.id }, addName)}
                  onClose={() => setAddingAt(null)}
                />
              )}
              {items.map(card)}
              {l.id === "agents" && <div className={`is-drophint ${drag && byId(drag) && laneOf(byId(drag)!) !== "agents" ? "on" : ""}`}>{tr("Drop here: an agent starts on it")}</div>}
              {l.id === "done" && lanes.done.length > doneShown.length && (
                <button type="button" className="is-more" onClick={() => setShowOldDone(true)}>
                  {tr("Show {n} older", { n: lanes.done.length - doneShown.length })}
                </button>
              )}
              {l.id === "done" && showOldDone && lanes.done.some((i) => !recentDone(i)) && (
                <button type="button" className="is-more" onClick={() => setShowOldDone(false)}>
                  {tr("Only the last 14 days")}
                </button>
              )}
              {!n && l.id !== "agents" && !(l.id === "done" && lanes.done.length) && <div className="is-empty">{l.id === "backlog" ? tr("Nothing waiting. Add one above.") : l.id === "people" ? tr("Nothing for you to do.") : tr("Nothing done lately.")}</div>}
            </div>}
          </section>
        );
      })}
    </div>
  );

  const row = (i: Issue) => {
    const g = groupOf(i.group);
    const t = taskOf(i.agentTask);
    return (
      <div
        key={i.id}
        data-issue={i.id}
        className={`is-row ${sel === i.id ? "sel" : ""} ${open === i.id ? "open" : ""}`}
        onClick={() => {
          setSel(i.id);
          setOpen(i.id);
        }}
      >
        <PriorityIcon p={i.priority} />
        <button
          type="button"
          className="is-st-btn"
          data-tip={tr("Next status · S")}
          onClick={(e) => {
            e.stopPropagation();
            void edit(i, { status: STATUS_ORDER[(STATUS_ORDER.indexOf(i.status) + 1) % 5] });
          }}
        >
          <StatusIcon s={i.status} />
        </button>
        <span className="is-row-title">{i.text}</span>
        {i.assignee === "agent" && t && i.status !== "done" && <AgentState task={t} />}
        <span className="is-row-meta">
          {i.labels.map((l) => (
            <Lbl key={l} name={l} labels={data?.labels} />
          ))}
          {g && (
            <span className="is-gchip">
              <span className="is-gdot" style={{ background: g.color }} />
              {g.name}
            </span>
          )}
          <Due due={i.due} done={i.status === "done"} />
          {i.card && taskOf(i.taskId) && (
            <span className="is-from" title={tr("From this task's done card")}>
              {taskOf(i.taskId)!.title}
            </span>
          )}
        </span>
        {!i.assignee && i.status !== "done" && i.status !== "canceled" && (
          <button
            type="button"
            className="is-go"
            data-tip={tr("Start with an agent · A")}
            onClick={(e) => {
              e.stopPropagation();
              startAgent(i);
            }}
          >
            <I.play /> {tr("Agent")}
          </button>
        )}
        <Avatar who={i.assignee} people={people} task={t} />
      </div>
    );
  };

  const list = (
    <div className="is-list">
      {sections.map((s) => {
        const key = `${listBy}:${s.id}`;
        const openAdd = addingAt === key;
        const target: AddTarget = listBy === "status" ? { kind: "status", status: s.id as IssueStatus } : { kind: "who", who: s.id };
        return s.items.length || openAdd ? (
          <section key={s.id} className="is-sec">
            <div className="is-sec-head">
              <button type="button" className="is-sec-toggle" onClick={() => setFolded((f) => ({ ...f, [s.id]: !f[s.id] }))} aria-expanded={!folded[s.id]}>
                <span className={`chev ${folded[s.id] ? "" : "down"}`}>
                  <I.chevron />
                </span>
                {s.icon}
                <span className="is-sec-title">{s.title}</span>
                <span className="n">{s.items.length}</span>
              </button>
              <button
                type="button"
                className={`is-sec-add ${openAdd ? "on" : ""}`}
                onClick={() => openInlineAdd(key, s.id)}
                aria-label={tr("Add to {name}", { name: s.title })}
                data-tip={tr("Add to {name}", { name: s.title })}
              >
                <I.plus />
              </button>
            </div>
            {!folded[s.id] && (
              <>
                {openAdd && (
                  <InlineAdd
                    variant="row"
                    placeholder={listBy === "who" && s.id === "agent" ? tr("Start an agent on…") : tr("Add to {name}…", { name: s.title })}
                    submitLabel={listBy === "who" && s.id === "agent" ? tr("Start##verb") : tr("Add")}
                    agent={listBy === "who" && s.id === "agent"}
                    group={groupOf(group)}
                    onAdd={(t) => addAt(t, target, s.title)}
                    onClose={() => setAddingAt(null)}
                  />
                )}
                {s.items.map(row)}
              </>
            )}
          </section>
        ) : null;
      })}
      {!shown.length && data && <div className="is-empty big">{q ? tr("Nothing matches “{q}”.", { q }) : who === "agents" ? tr("No agent works on a to-do.") : tr("Nothing here yet. Add a to-do above.")}</div>}
    </div>
  );

  return (
    <section ref={rootRef} className={`page issues-pg ${current ? "with-detail" : ""} ${side ? "beside" : ""}`} aria-label={tr("To-dos")}>
      <header className="is-top">
        {!side && <h1>{tr("To-dos")}</h1>}
        <div className="seg is-seg is-who" role="tablist" aria-label={tr("Whose to-dos")}>
          {WHO.map((w) => (
            <button key={w.id} type="button" role="tab" aria-selected={who === w.id} className={who === w.id ? "on" : ""} onClick={() => setWho(w.id)} data-tip={`${tr(w.tip)} · F`}>
              {tr(w.name)}
            </button>
          ))}
        </div>
        <span className="is-count">{tr("{n} open", { n: counts.open })}</span>
        {!side && <div className="seg is-seg" role="tablist" aria-label={tr("View")}>
          <button type="button" role="tab" aria-selected={view === "board"} className={view === "board" ? "on" : ""} onClick={() => setView("board")} data-tip={tr("Board · V")}>
            {tr("Board")}
          </button>
          <button type="button" role="tab" aria-selected={view === "list"} className={view === "list" ? "on" : ""} onClick={() => setView("list")} data-tip={tr("List · V")}>
            {tr("List")}
          </button>
        </div>}
        {view === "list" && (
          <Select className="is-select" value={listBy} onChange={(v) => setListBy(v as "status" | "who")} ariaLabel={tr("Group the list by")} options={[{ value: "status", label: tr("By status") }, { value: "who", label: tr("By who") }]} />
        )}
        <span className="sp" />
        {onBeside && (
          <button type="button" className="btn sm is-beside" onClick={onBeside} aria-label={tr("Beside the task")} data-tip={tr("Show the to-dos beside the task instead · ⇧J")}>
            <I.panel /> <span className="is-beside-lbl">{tr("Beside the task")}</span>
          </button>
        )}
        <button type="button" className="is-new" onClick={() => addRef.current?.focus()} data-tip={tr("New to-do · C")}>
          <I.plus /> {tr("New to-do")}
        </button>
        <label className="is-search">
          <I.search />
          <input ref={searchRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Search")} aria-label={tr("Search to-dos")} />
          {!q && <kbd>/</kbd>}
        </label>
        <div className="is-menu-wrap">
          <button type="button" className="icon-btn" aria-label={tr("More")} data-tip={tr("More")} onClick={() => setMenu((m) => !m)}>
            <I.more />
          </button>
          {menu && (
            <div className="is-menu" role="menu" onMouseLeave={() => setMenu(false)}>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenu(false);
                  setGroupsOpen(true);
                }}
              >
                {tr("Groups…")}
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={importing}
                onClick={() => {
                  setMenu(false);
                  setImporting(true);
                  api.importLinear().then(
                    (r) => {
                      setImporting(false);
                      const into = r.groups.length ? tr(" into {groups}", { groups: r.groups.join(", ") }) : "";
                      const skipped = r.skipped ? tr(" ({n} were here already)", { n: r.skipped }) : "";
                      flash(r.added ? tr(r.added === 1 ? "Imported {n} open to-do from Linear{into}{skipped}." : "Imported {n} open to-dos from Linear{into}{skipped}.", { n: r.added, into, skipped }) : r.skipped ? tr("Every open Linear item is here already.") : tr("Linear has nothing open."));
                      load();
                    },
                    (e: Error) => {
                      setImporting(false);
                      flash(e.message);
                    },
                  );
                }}
              >
                {importing ? tr("Importing from Linear…") : tr("Import from Linear")}
              </button>
            </div>
          )}
        </div>
      </header>
      <div className="is-filters">
        <div className="is-tabs" role="tablist" aria-label={tr("Groups")}>
        <GroupChip on={group === "all"} onClick={() => setGroup("all")} label={tr("All")} />
        {groups.map((g) => (
          <GroupChip key={g.id} on={group === g.id} onClick={() => setGroup(g.id)} label={g.name} color={g.color} tip={g.shared ? (multi ? tr("Shared with the team") : g.name) : tr("Only you")} />
        ))}
        {(data?.issues ?? []).some((i) => !i.group) && <GroupChip on={group === "none"} onClick={() => setGroup("none")} label={tr("No group")} />}
        </div>
        <NewGroup onDone={(g) => g && setGroup(g.id)} onError={flash} multi={multi} />
      </div>
      <QuickAdd inputRef={addRef} onAdd={add} groupName={groupOf(group)?.name} />
      <div className="is-body">
        <div className="is-main">{!data ? <div className="is-empty big">{tr("Loading…")}</div> : view === "board" ? board : list}</div>
        {current && (
          <Detail
            key={current.id}
            issue={current}
            data={data!}
            task={taskOf(current.agentTask)}
            from={taskOf(current.taskId)}
            onEdit={(f) => edit(current, f)}
            onAgent={(note) => startAgent(current, note)}
            onOpenTask={onOpenTask}
            onDelete={() => remove(current)}
            onClose={() => setOpen(null)}
            onReload={load}
            flash={flash}
          />
        )}
      </div>
      {groupsOpen && data && <GroupsPanel data={data} multi={multi} onClose={() => setGroupsOpen(false)} onReload={load} flash={flash} />}
    </section>
  );
}

/** The issue with the fields applied, as the server will have it (shown at once). */
function optimistic(i: Issue, f: IssueFields): Issue {
  const n: Issue = { ...i };
  if (f.title !== undefined) n.text = f.title;
  if (f.notes !== undefined) n.notes = f.notes || undefined;
  if (f.status) {
    n.status = f.status;
    n.done = f.status === "done" || undefined;
    if (f.status === "done") n.doneAt = Date.now();
  }
  if (f.priority !== undefined) n.priority = f.priority;
  if (f.labels) n.labels = f.labels;
  if (f.group !== undefined) n.group = f.group ?? undefined;
  if (f.assignee !== undefined) n.assignee = f.assignee;
  if (f.due !== undefined) n.due = f.due ?? undefined;
  if (f.remind) n.remind = f.remind;
  if (f.order !== undefined) n.order = f.order;
  return n;
}

function Lbl({ name, labels }: { name: string; labels?: { name: string; color: string }[] }) {
  const c = labels?.find((l) => l.name === name)?.color ?? "var(--ink-disabled)";
  return (
    <span className="is-lbl">
      <i style={{ background: c }} />
      {name}
    </span>
  );
}

function GroupChip({ on, onClick, label, color, tip }: { on: boolean; onClick: () => void; label: string; color?: string; tip?: string }) {
  return (
    <button type="button" role="tab" aria-selected={on} className={`is-chip ${on ? "on" : ""}`} onClick={onClick} data-tip={tip}>
      {color && <span className="is-gdot" style={{ background: color }} />}
      {label}
    </button>
  );
}

function NewGroup({ onDone, onError, multi }: { onDone: (g: IssueGroup | null) => void; onError: (m: string) => void; multi: boolean }) {
  const tr = useT();
  const [on, setOn] = useState(false);
  const [name, setName] = useState("");
  if (!on)
    return (
      <button type="button" className="is-chip add" onClick={() => setOn(true)} data-tip={multi ? tr("New group, shared with the team") : tr("New group")} aria-label={tr("New group")}>
        <I.plus />
      </button>
    );
  const save = () => {
    const n = name.trim();
    setOn(false);
    setName("");
    if (!n) return onDone(null);
    undoable(tr("Made the group “{name}”", { name: n }), () => api.addIssueGroup({ name: n }), (g) => api.deleteIssueGroup(g.id).then(reloadTodos)).then(onDone, (e: Error) => onError(e.message));
  };
  return (
    <input
      className="is-chip-input"
      autoFocus
      placeholder={tr("Group name")}
      value={name}
      onChange={(e) => setName(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          // Handled here: the app must not also take this Enter (it would open a reply box behind this page).
          e.preventDefault();
          save();
        }
        if (e.key === "Escape") {
          e.stopPropagation();
          setOn(false);
          setName("");
        }
      }}
    />
  );
}

function QuickAdd({ inputRef, onAdd, groupName }: { inputRef: React.RefObject<HTMLInputElement | null>; onAdd: (t: string, how: "backlog" | "me" | "agent") => void; groupName?: string }) {
  const tr = useT();
  const [v, setV] = useState("");
  const go = (how: "backlog" | "me" | "agent") => {
    if (!v.trim()) return;
    onAdd(v, how);
    setV("");
  };
  return (
    <div className="is-add">
      <I.plus />
      <input
        ref={inputRef}
        value={v}
        onChange={(e) => setV(e.target.value)}
        placeholder={groupName ? tr("New to-do in {group}… we sort and tag it for you", { group: groupName }) : tr("New to-do… we sort and tag it for you")}
        aria-label={tr("New to-do")}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            go(e.metaKey || e.ctrlKey ? "agent" : e.shiftKey ? "me" : "backlog");
          }
        }}
      />
      {v.trim() ? (
        <span className="is-add-acts">
          <button type="button" onClick={() => go("backlog")} data-tip={tr("To Todo · ↵")}>
            {tr("Todo")} <kbd>↵</kbd>
          </button>
          <button type="button" onClick={() => go("me")} data-tip={tr("I do it · ⇧↵")}>
            {tr("I do it")} <kbd>⇧↵</kbd>
          </button>
          <button type="button" className="primary" onClick={() => go("agent")} data-tip={tr("An agent starts now · ⌘↵")}>
            <I.play /> {tr("Agent now")} <kbd>⌘↵</kbd>
          </button>
        </span>
      ) : (
        <kbd className="is-add-key">C</kbd>
      )}
    </div>
  );
}

/** Inline composer opened from a column's or list section's top-right + button. */
function InlineAdd({
  variant,
  placeholder,
  submitLabel,
  agent,
  group,
  onAdd,
  onClose,
}: {
  variant: "card" | "row";
  placeholder: string;
  submitLabel: string;
  agent?: boolean;
  group?: IssueGroup;
  onAdd: (title: string) => void;
  onClose: () => void;
}) {
  const tr = useT();
  const [v, setV] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const submit = () => {
    const t = v.trim();
    if (!t) return;
    onAdd(t);
    setV("");
    if (agent) onClose();
    else inputRef.current?.focus();
  };
  return (
    <div className={`is-inline-add ${variant}`}>
      {variant === "card" && group && (
        <div className="is-inline-add-group">
          <span className="is-gdot" style={{ background: group.color }} />
          {group.name}
        </div>
      )}
      <div className="is-inline-add-main">
        <input
          ref={inputRef}
          autoFocus
          value={v}
          placeholder={placeholder}
          aria-label={placeholder}
          onChange={(e) => setV(e.target.value)}
          onBlur={(e) => {
            if (!v.trim() && !e.currentTarget.closest(".is-inline-add")?.contains(e.relatedTarget as Node | null)) onClose();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              submit();
            }
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              onClose();
            }
          }}
        />
        <span className="is-inline-add-acts">
          <button
            type="button"
            className={agent ? "primary" : "save"}
            disabled={!v.trim()}
            onMouseDown={(e) => e.preventDefault()}
            onClick={submit}
          >
            {agent && <I.play />}
            {submitLabel}
          </button>
          <button
            type="button"
            className="cancel"
            aria-label={tr("Cancel")}
            data-tip={tr("Cancel · esc")}
            onMouseDown={(e) => e.preventDefault()}
            onClick={onClose}
          >
            <I.close />
          </button>
        </span>
      </div>
    </div>
  );
}

function Detail({
  issue: i,
  data,
  task,
  from,
  onEdit,
  onAgent,
  onOpenTask,
  onDelete,
  onClose,
  onReload,
  flash,
}: {
  issue: Issue;
  data: IssueList;
  task?: Task;
  from?: Task;
  onEdit: (f: IssueFields) => Promise<unknown>;
  onAgent: (note?: string) => void;
  onOpenTask: (t: Task) => void;
  onDelete: () => void;
  onClose: () => void;
  onReload: () => void;
  flash: (m: string, o?: { undo?: boolean }) => void;
}) {
  const tr = useT();
  const [title, setTitle] = useState(i.text);
  const [notes, setNotes] = useState(i.notes ?? "");
  const [label, setLabel] = useState("");
  const [note, setNote] = useState("");
  const [newGroup, setNewGroup] = useState(false);
  useEffect(() => setTitle(i.text), [i.text]);
  useEffect(() => setNotes(i.notes ?? ""), [i.notes]);
  const g = data.groups.find((x) => x.id === i.group);
  const nameOf = (by: string) => (by === "agent" ? tr("Agent") : by === "taskdesk" ? "Taskdesk" : by === data.me ? tr("You") : data.people.find((p) => p.id === by)?.name ?? by);
  const due = i.due ?? "";
  const dueDay = due.slice(0, 10);
  const dueTime = hasTime(due) ? due.slice(11, 16) : "";
  const setDue = (day: string, time: string) => void onEdit({ due: day ? (time ? `${day}T${time}` : day) : null });
  const saveTitle = () => {
    const t = title.trim();
    if (!t) return setTitle(i.text);
    if (t !== i.text) void onEdit({ title: t });
  };
  const live = task && task.status !== "archived";
  return (
    <aside className="is-detail" aria-label={tr("To-do")}>
      <header className="is-d-top">
        {g && <span className="is-gdot" style={{ background: g.color }} />}
        <span className="is-d-crumb">
          {g ? g.name : tr("No group")}
        </span>
        <span className="sp" />
        {i.ext?.url && (
          <a className="icon-btn" href={i.ext.url} target="_blank" rel="noreferrer" data-tip={tr("Open in Linear")} aria-label={tr("Open in Linear")}>
            <I.external />
          </a>
        )}
        <button type="button" className="icon-btn" onClick={onDelete} data-tip={tr("Delete · ⌫")} aria-label={tr("Delete")}>
          <I.trash />
        </button>
        <button type="button" className="icon-btn" onClick={onClose} data-tip={tr("Close · esc")} aria-label={tr("Close")}>
          <I.close />
        </button>
      </header>
      <div className="is-d-scroll">
        <textarea
          className="is-d-title"
          value={title}
          rows={1}
          onChange={(e) => setTitle(e.target.value.replace(/\n/g, " "))}
          onBlur={saveTitle}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              (e.target as HTMLTextAreaElement).blur();
            }
          }}
          aria-label={tr("Title")}
        />
        <textarea className="is-d-notes" value={notes} placeholder={tr("Add notes…")} onChange={(e) => setNotes(e.target.value)} onBlur={() => notes !== (i.notes ?? "") && void onEdit({ notes })} aria-label={tr("Notes")} />
        <div className="is-props">
          <Prop label={tr("Status")}>
            <span className="is-pick">
            <StatusIcon s={i.status} />
            <Select value={i.status} onChange={(v) => void onEdit({ status: v as IssueStatus })} ariaLabel={tr("Status")} options={STATUS_ORDER.map((s) => ({ value: s, label: tr(STATUS_NAMES[s]), icon: <StatusIcon s={s} /> }))} />
            </span>
          </Prop>
          <Prop label={tr("Who")}>
            <span className="is-pick">
            <Avatar who={i.assignee} people={data.people} task={task} />
            <Select
              value={i.assignee ?? ""}
              onChange={(v) => {
                if (v === "agent") return onAgent();
                void onEdit({ assignee: v || null, ...(v && i.status === "backlog" ? { status: "todo" as const } : {}) });
              }}
              ariaLabel={tr("Who does it")}
              options={[{ value: "", label: tr("Nobody yet"), icon: <Avatar who={null} people={data.people} /> }, ...data.people.map((p) => ({ value: p.id, label: p.id === data.me ? tr("You") : p.name, icon: <Avatar who={p.id} people={data.people} /> })), { value: "agent", label: tr("An agent"), icon: <Avatar who="agent" people={data.people} /> }]}
            />
            </span>
          </Prop>
          <Prop label={tr("Priority")}>
            <span className="is-pick">
            <PriorityIcon p={i.priority} />
            <Select value={String(i.priority)} onChange={(v) => void onEdit({ priority: Number(v) })} ariaLabel={tr("Priority")} options={[1, 2, 3, 4, 0].map((p) => ({ value: String(p), label: tr(PRIORITY_NAMES[p]), icon: <PriorityIcon p={p} /> }))} />
            </span>
          </Prop>
          <Prop label={tr("Group")}>
            <span className="is-pick">
            {g && <span className="is-gdot" style={{ background: g.color }} />}
            {newGroup ? (
              <input
                autoFocus
                className="is-inline-input"
                placeholder={tr("Group name")}
                onBlur={(e) => {
                  setNewGroup(false);
                  const n = e.target.value.trim();
                  if (n)
                    undoable(tr("Made the group “{name}”", { name: n }), () => api.addIssueGroup({ name: n }), (g) => api.deleteIssueGroup(g.id).then(reloadTodos)).then(
                      (ng) => {
                        onReload();
                        void onEdit({ group: ng.id });
                      },
                      (err: Error) => flash(err.message),
                    );
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") (e.preventDefault(), (e.target as HTMLInputElement).blur());
                  if (e.key === "Escape") {
                    e.stopPropagation();
                    setNewGroup(false);
                  }
                }}
              />
            ) : (
              <Select
                value={i.group ?? ""}
                onChange={(v) => {
                  if (v === "+new") return setNewGroup(true);
                  void onEdit({ group: v || null });
                }}
                ariaLabel={tr("Group")}
                options={[{ value: "", label: tr("No group"), icon: <span className="is-gdot none" /> }, ...data.groups.map((x) => ({ value: x.id, label: x.name, icon: <span className="is-gdot" style={{ background: x.color }} /> })), { value: "+new", label: tr("New group…"), icon: <I.plus /> }]}
              />
            )}
            </span>
          </Prop>
          <Prop label={tr("Tags")} wrap>
            {i.labels.map((l) => (
              <span key={l} className="is-lbl removable">
                <i style={{ background: data.labels.find((x) => x.name === l)?.color ?? "var(--ink-disabled)" }} />
                {l}
                <button type="button" aria-label={tr("Remove {name}", { name: l })} onClick={() => void onEdit({ labels: i.labels.filter((x) => x !== l) })}>
                  ×
                </button>
              </span>
            ))}
            <TagPick
              value={label}
              onChange={setLabel}
              tags={data.labels.filter((l) => !i.labels.includes(l.name))}
              onPick={(l) => {
                setLabel("");
                if (l && !i.labels.includes(l)) void onEdit({ labels: [...i.labels, l] });
              }}
            />
          </Prop>
          <Prop label={tr("Due")}>
            <DatePick value={dueDay} onChange={(d) => setDue(d, d ? dueTime : "")} ariaLabel="Due day" placeholder={tr("No due date")} />
            {dueDay && <TimePick value={dueTime} onChange={(t) => setDue(dueDay, t)} ariaLabel="Due time" />}
          </Prop>
          {dueDay && (
            <Prop label={tr("Remind")} wrap>
              {REMIND_STEPS.map((s) => {
                const on = (i.remind ?? []).includes(s.min);
                return (
                  <button key={s.min} type="button" className={`is-rchip ${on ? "on" : ""}`} aria-pressed={on} onClick={() => void onEdit({ remind: on ? (i.remind ?? []).filter((x) => x !== s.min) : [...(i.remind ?? []), s.min] })}>
                    {remindLabel(s.min, tr)}
                  </button>
                );
              })}
            </Prop>
          )}
        </div>
        <div className="is-session">
          {live ? (
            <>
              <div className="is-session-head">
                <Avatar who="agent" people={data.people} task={task} />
                {tr("Agent session")}
                <AgentState task={task} />
              </div>
              <p>{task.now?.text && (task.busy || task.status === "working") ? serverText(task.now.text) : serverText(task.title)}</p>
              <button type="button" className="btn sm" onClick={() => onOpenTask(task)}>
                {tr("Open the session")}
              </button>
            </>
          ) : i.status === "done" || i.status === "canceled" ? (
            <>
              <div className="is-session-head">{tr(STATUS_NAMES[i.status])}</div>
              {task && (
                <button type="button" className="btn sm" onClick={() => onOpenTask(task)}>
                  {tr("Open its session")}
                </button>
              )}
            </>
          ) : (
            <>
              <div className="is-session-head">
                <I.play /> {tr("Start with an agent")}
              </div>
              <p>{tr("An agent works on it in a new chat. The to-do moves to Doing and you see here what the agent is doing.")}</p>
              <textarea className="is-agent-note" value={note} placeholder={tr("Anything to add for the agent? (optional)")} onChange={(e) => setNote(e.target.value)} rows={2} />
              <button type="button" className="btn sm primary" onClick={() => onAgent(note.trim() || undefined)} data-tip="A">
                <I.play /> {tr("Start with an agent")}
              </button>
            </>
          )}
          {from && from.id !== task?.id && (
            <button type="button" className="is-link" onClick={() => onOpenTask(from)}>
              {tr("Came from: {title}", { title: from.title })}
            </button>
          )}
        </div>
        {!!i.activity?.length && (
          <ol className="is-activity" aria-label={tr("Activity")}>
            {[...i.activity].reverse().map((a, k) => (
              <li key={k}>
                <b>{nameOf(a.by)}</b> {serverText(a.text)} <span>{ago(a.at)}</span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </aside>
  );
}

function Prop({ label, children, wrap }: { label: string; children: ReactNode; wrap?: boolean }) {
  return (
    <div className={`is-prop ${wrap ? "wrap" : ""}`}>
      <span className="is-prop-label">{label}</span>
      <span className="is-prop-val">{children}</span>
    </div>
  );
}

function ago(at: number): string {
  const s = Math.round((Date.now() - at) / 1000);
  if (s < 60) return t("just now");
  if (s < 3600) return t("{n} min ago", { n: Math.round(s / 60) });
  if (s < 86400) return t("{n} h ago", { n: Math.round(s / 3600) });
  const d = new Date(at);
  return d.toLocaleDateString(getLang() === "en" ? undefined : langLocale(), { day: "numeric", month: "short" });
}

/** Groups: rename, colour, key, shared with the team or only me, remove. A panel on the page, no dialog. */
function GroupsPanel({ data, multi, onClose, onReload, flash }: { data: IssueList; multi: boolean; onClose: () => void; onReload: () => void; flash: (m: string, o?: { undo?: boolean }) => void }) {
  const tr = useT();
  const save = (g: IssueGroup, f: { name?: string; color?: string; shared?: boolean; key?: string }) => {
    const back: typeof f = {};
    for (const k of Object.keys(f) as (keyof typeof f)[]) (back as Record<string, unknown>)[k] = g[k];
    return undoable(f.name !== undefined && f.name !== g.name ? tr("Renamed the group “{name}”", { name: g.name }) : tr("Changed the group “{name}”", { name: g.name }), () => api.editIssueGroup(g.id, f), () => api.editIssueGroup(g.id, back).then(reloadTodos)).then(onReload, (e: Error) => flash(e.message));
  };
  // Removing a group: its to-dos stay, without a group. Undo makes it again (a new id) and puts them back in it.
  const removeGroup = (g: IssueGroup) => {
    const members = data.issues.filter((i) => i.group === g.id).map((i) => i.id);
    return undoable(
      tr("Removed the group “{name}”", { name: g.name }),
      () => api.deleteIssueGroup(g.id),
      async () => {
        const n = await api.addIssueGroup({ name: g.name, color: g.color, shared: g.shared, key: g.key });
        await Promise.all(members.map((id) => api.editIssue(id, { group: n.id })));
        reloadTodos();
      },
    ).then(() => (onReload(), flash(tr("Removed the group “{name}”", { name: g.name }), { undo: true })), (e: Error) => flash(e.message));
  };
  return (
    <div className="is-groups" role="region" aria-label={tr("Groups")}>
      <header>
        <b>{tr("Groups")}</b>
        <span className="hint">{multi ? tr("The projects of the team (Bots' companies too). A shared group shows to everyone of this server.") : tr("Your projects (Bots' companies too).")}</span>
        <span className="sp" />
        <button type="button" className="icon-btn" onClick={onClose} aria-label={tr("Close")} data-tip={tr("Close · esc")}>
          <I.close />
        </button>
      </header>
      {data.groups.map((g) => (
        <div key={g.id} className="is-grow">
          <span className="is-colors">
            {GROUP_COLORS.map((c) => (
              <button key={c} type="button" className={c === g.color ? "on" : ""} style={{ background: c }} aria-label={tr("Colour {c}", { c })} onClick={() => void save(g, { color: c })} />
            ))}
          </span>
          <input className="is-inline-input" defaultValue={g.name} aria-label={tr("Name")} onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== g.name && void save(g, { name: e.target.value })} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} />
          {multi && (
            <label className="is-share">
              <input type="checkbox" checked={g.shared} onChange={(e) => void save(g, { shared: e.target.checked })} /> {tr("Shared")}
            </label>
          )}
          <span className="n">{tr("{n} open", { n: data.issues.filter((i) => i.group === g.id && i.status !== "done" && i.status !== "canceled").length })}</span>
          <button type="button" className="icon-btn" aria-label={tr("Remove {name}", { name: g.name })} data-tip={tr("Remove the group (its to-dos stay)")} onClick={() => void removeGroup(g)}>
            <I.trash />
          </button>
        </div>
      ))}
      {!data.groups.length && <div className="is-empty">{tr("No groups yet: + next to the group chips adds one.")}</div>}
    </div>
  );
}
