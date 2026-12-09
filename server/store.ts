// Tasks and their chat events, kept as plain files in ~/.taskdesk.
import { unpublishTask } from './publish.ts';
import { promptTitle } from './firsttitle.ts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { VoiceMeta } from './voice.ts';
import type { Route } from './modelroute.ts';
import { viewOf } from '../web/view.ts';
import { openApproval, type Approval } from './approval.ts';
import type { Bot } from './bots.ts';
import type { JobLast, WorkItem } from './worklist.ts';
import { EDIT_TOOLS, gitOf } from './gitplace.ts';
import { addPrs, prsIn } from '../web/prs.ts';
import { doneTodosOf, isPlanTool, nowOf, openTodosOf, planOf, type PlanItem } from './now.ts';

import type { SessionCommand } from '../web/slash.ts';

export const DATA_DIR = process.env.TASKDESK_DATA ?? path.join(os.homedir(), '.taskdesk');
import type { Reaction } from '../web/reactions.ts';
const TASKS_FILE = path.join(DATA_DIR, 'tasks.json');
const EVENTS_DIR = path.join(DATA_DIR, 'events');
fs.mkdirSync(EVENTS_DIR, { recursive: true });

export type Status = 'working' | 'input' | 'archived';
// Why a task in "Needs input" waits: a question, finished work, a stop, an error or a plain reply.
export type Pending = 'ask' | 'done' | 'reply' | 'stopped' | 'error' | 'limit' | null;

export type TaskPreview = { url: string; label: string; at: number };

export type Task = {
  id: string;
  title: string;
  prompt: string;
  /** One sentence on what the task is, for the details panel. */
  brief?: string;
  /** Pages the agent opened in the preview next to the chat (`ui` open_artifact), newest first, at most 8: the
   *  Artifacts tab at the top of the details panel opens them again (web/Artifacts.tsx). */
  previews?: TaskPreview[];
  cwd: string;
  model: string;
  /** Provider id (providers.ts); missing = Claude. */
  provider?: string;
  /** The provider the current session (sessionId) belongs to; another provider starts a new session. */
  sessionProvider?: string | null;
  /** An incognito task (incognito.ts): its agent runs in a box of its own and knows nothing of the person or this server. */
  incognito?: boolean;
  /** 'whatsapp': the assistant chat (channels.ts). 'inbox': one conversation's own session in the Inbox (inbox.ts);
   *  both stay out of the task lists. */
  channel?: 'whatsapp' | 'inbox';
  /** An Inbox conversation's session the person wrote to themselves: it shows in the task lists like any task. */
  listed?: boolean;
  /** The task "Fix it" on the disk/memory/CPU notice started (routes/system.ts): the notice opens it instead of starting another. */
  systemFix?: boolean;
  /** The nightly care task (retro.ts): its idle row stays out of Needs you and Working (web/view.ts quietAway); an open card or a failure still shows. It stays in Scheduled and Settings › Care. */
  quiet?: boolean;
  /** Where the agent runs (places.ts); missing = this Mac. */
  place?: string;
  /** The person's own context window for this task (tokens, e.g. 1M): the session compacts only near it. Missing = the
   *  default (COMPACT_WINDOW in env.ts, 400k). Set with the `context` action (⇧K); applies from the next turn. */
  contextWindow?: number;
  /** A priority task (`priority` action, ⇧X): pinned at the top of its list, its cards drop in as a pop-up over other
   *  tasks (web/Peek.tsx) and push as time-sensitive. `until` ends it by itself (null: until turned off); see
   *  `isPriority` in web/priority.ts. */
  priority?: { at: number; until: number | null } | null;
  /** Smart order (rank.ts): 1 = most important of the tasks in Needs you, set quietly in the background. */
  rank?: number | null;
  /** Pinned per person (like Claude desktop's pinned sessions; `pin` action, I on the web): person id ('' in
   *  single-user mode) → when they pinned it. Their sidebar shows it in a Pinned group on top of every list but Archive
   *  (web/pins.ts). */
  pins?: Record<string, number> | null;
  /** The first, one-for-all pin (before `pins`): read as the owner's pin (`pinnedAt` in web/pins.ts) until the next pin
   *  action moves it into `pins`. Remove after 2027-03-31. */
  pinned?: number | null;
  /** Unread per person (`seen` action, web/unread.ts): person id ('' in single-user mode) → when they last looked at
   *  the task, or -1 when they marked it unread. The row shows its title in bold while the task has news (viewAt)
   *  newer than that. */
  seen?: Record<string, number> | null;
  /** What the session's last request sent to the model (tokens: system prompt, tools, memory and the messages), as
   *  the API reported it. The panel shows it next to the window; a compaction resets it to the summary's size. */
  contextUsed?: number;
  /** When contextUsed was measured (the panel's tooltip). */
  contextUsedAt?: number;
  reportedContext?: { provider: string; used: number; capacity: number };
  /** The place the current session belongs to; another place starts a new session. */
  sessionPlace?: string | null;
  /** Multiplayer: a Bot its owner offered to someone on its team (Bot settings › Owner); it changes hands only when
   *  they take it (handover.ts). */
  ownerOffer?: { to: string; from: string; at: number; /** taken with its Bot while it worked: moves when its turn ends */ taken?: boolean } | null;
  /** Multiplayer: who handed this task over to its owner, and its folder then. Its next turn starts a new session as
   *  the new owner's user, with the conversation so far (runner.ts); then it is cleared. */
  ownerFrom?: { person: string; cwd: string } | null;
  /** Claude Code could not resume the session: the next turn starts a new one with a handover (runner.ts). */
  lostSession?: boolean | null;
  status: Status;
  busy: boolean;
  pending: Pending;
  sessionId: string | null;
  autoTurns: number;
  costUsd: number;
  createdAt: number;
  updatedAt: number;
  /** When the task came into the list it shows in now (web/view.ts viewOf): the lists sort by it, newest on top, so a
   *  task keeps its place while it stays in a list (updatedAt changes with every small update). Old tasks: absent. */
  viewAt?: number;
  /** When the task was last archived (the Archived list sorts by it); absent while it is not archived. */
  archivedAt?: number;
  queue: { text: string; mode: 'wait' | 'continue' }[];
  /** Server: the session went on in its unit's relay while the service restarted (`detach` in runner.ts); the next
   *  start attaches again from `offset` (recover). `pending`: Claude Code's requests no service answered yet; `run`:
   *  the turn's state (runner.ts RunSnap); `init`: Claude Code's answer to the SDK's first `initialize` (relaychild.ts).
   *  A Codex or agy turn: `engine` (runner.ts EngineSnap) and `token`, the task's MCP token its CLI still sends.
   *  Cleared once read. */
  relay?: { unit: string; offset: number; pending: string[]; at: number; init?: unknown; run: Record<string, unknown>; engine?: Record<string, unknown>; token?: string } | null;
  /** Taskdesk's notes for the agent's next turn (streams.ts: a part was split off while it was idle). */
  notes?: string[];
  lastMode: 'wait' | 'continue';
  turnStartedAt?: number;
  chrome?: boolean;
  /** The connectors (MCP servers) of the last Claude session and the folder rule that chose them (rule null = default). */
  mcp?: { rule: string | null; limited: boolean; servers: { name: string; status: string }[] } | null;
  /** The slash commands of the task's Claude Code session (web/slash.ts): the reply box's "/" menu. */
  commands?: SessionCommand[];
  /** Set while the task waits for the usage limit (pending 'limit'). */
  limitResetsAt?: number | null;
  /** The Claude model this task ran on before it moved to another provider because of a usage limit: it goes back to
   * it as soon as a Claude account has room again (returnFromLimit in runner.ts). A model the person picks later clears it. */
  limitFrom?: { provider: string; model: string; until?: number } | null;
  /** Automatic model routing (modelroute.ts): on while set. A model the person picks by hand clears it. */
  route?: Route | null;
  /** The wait is for a Claude login that expired (pending 'limit'): sign in again, not a usage limit. */
  limitLogin?: boolean | null;
  /** On the person's Mac: since when the task waits for the Mac to connect again (runner.ts `waitForMac`). */
  macWait?: number | null;
  /** Server first, then the person's computer (placement.ts): the turn a person's message started waits for room on
   *  the server or their computer; `text` etc. are that turn (for a restart). Null or absent: not waiting. */
  placeWait?: { since: number; reason: string; text: string; mode: 'wait' | 'continue'; askId?: string | null; evIds?: string[] } | null;
  /** A command of its agent waits for one of the server's heavy-job slots (heavy.ts); null or absent: none waits. */
  heavyWait?: { since: number; label: string; inUse: number; slots: number } | null;
  /** Hidden until this time (Remind), then back in Needs input. */
  remindAt?: number | null;
  /** What happens when the reminder is due, besides coming back: the agent goes on with `reply` (a "remind" step or
   *  option of a card that has one; `askId`: the question card it answers). Null: the task only comes back. */
  remindThen?: { reply: string; askId?: string } | null;
  /** Recurring runs Taskdesk starts itself (a Workflow). */
  workflow?: Workflow | null;
  /** A Bot (bots.ts, docs/bots.md): this task has a job instead of an end; its workflow's runs are its wake-ups. */
  bot?: Bot | null;
  /** A Bot's work list (worklist.ts): its one-off items with Backlog / In progress / Done. */
  work?: WorkItem[];
  /** A fresh scheduled run in progress (its own session), see FreshRun. */
  freshRun?: FreshRun | null;
  /** The last fresh run that ended with a card still open: an answer to that card goes on in its session. */
  freshCards?: FreshRun | null;
  /** Fresh runs happened since the task's own session last ran: its next turn gets what they did (since this time). */
  freshSince?: number | null;
  /** A card waits for the person (a question, a split or merge proposal, a Mac command): the task shows in Needs input,
   *  also while its agent still works. Kept by addEvent/patchEvent (syncAsking). */
  asking?: boolean;
  /** The label of the open approval card (a passkey OK, approval.ts): the lists show "Passkey". Kept by syncAsking. */
  approval?: string | null;
  /** The open to-dos of the newest done card (`i`: its index on the card), kept by addEvent/patchEvent (syncTodos).
   *  They stay after Archive. They are issues of the person too (issues.ts `syncCardTodos`, the To-dos page); older
   *  phone apps read them from here. */
  openTodos?: OpenTodo[];
  /** The ticked to-dos of that card (`at`: when), for "Your to-dos" › Done (undo a misclick). */
  doneTodos?: { i: number; text: string; at: number }[];
  /** While the agent works: what it does right now, from its plan or its last step (now.ts, syncNow). */
  now?: { text: string; step?: number; of?: number } | null;
  /** Subagents the session started (newest last), live while they run. */
  subagents?: Subagent[];
  /** Multiplayer: the person the task belongs to (people.ts id). Absent in single-user mode. */
  owner?: string;
  /** Multiplayer: who started the task: a person, or another task's agent or workflow. */
  createdBy?: CreatedBy;
  /** Multiplayer: people besides the owner who follow a task a Bot started: the Bot's manager and team (and the
   *  followers of a task such a task started). It shows in their Mine list and its cards reach them (web/view.ts). */
  followers?: string[];
  /** The GitHub PRs the task's chat links, "owner/repo#123", newest last (web/prs.ts): the sidebar search and ⌘K find
   *  the task by them. */
  prs?: string[];
  /** The Claude account the session runs on (null = the default order). */
  account?: string | null;
  /** An account the person picked for this task; it stays on it (null = none). */
  accountPin?: string | null;
  /** The task that started this one (an agent's mail or a workflow run). */
  parentTaskId?: string | null;
  /** A side chat (sidechats.ts): the main task it belongs to. It shows as a tab of that task, not in the lists. */
  sideOf?: string | null;
  /** How many agent mails led to this task; limits mail loops between agents. */
  mailHop?: number;
  /** The last entry of the session's conversation Taskdesk saw (a Claude Code message uuid): the parent of the next message. */
  lastUuid?: string | null;
  /** Rewound: the next turn resumes the session at this entry (`resumeSessionAt`), dropping what came after. */
  resumeAt?: string | null;
};

/** What an activity row says happened (its icon). */
export type Act = 'split' | 'kept' | 'merge' | 'closed' | 'account' | 'provider' | 'place' | 'schedule' | 'unschedule' | 'remind' | 'unremind' | 'reminded' | 'archive' | 'unarchive' | 'reply' | 'stop' | 'resume' | 'rename' | 'access' | 'report' | 'priority' | 'page' | 'widget';

export type CreatedBy = { kind: 'person'; person: string } | { kind: 'agent'; taskId: string } | { kind: 'workflow'; taskId: string };

export type Subagent = {
  id: string;
  description: string;
  type?: string;
  status: 'running' | 'completed' | 'failed' | 'stopped';
  background?: boolean;
  startedAt: number;
  endedAt?: number;
  toolUses?: number;
  tokens?: number;
  lastTool?: string;
  summary?: string;
};

/**
 * One scheduled run of a workflow. Optional, to make quiet runs cheap (schedgate.ts):
 * `gate`: a shell command that runs as the task's user before the run; exit 1 or a `TASKDESK_SKIP` line skips the run
 *   (no agent turn, nothing in the chat), exit 0 runs it with the gate's output, another exit runs it with a note.
 * `fresh`: the run starts a new short session with only the prompt and a state file, not the task's whole chat; its
 *   cards and done report still land in this task. `model`: the Claude model for the run (e.g. "haiku", "sonnet").
 * `connectors`: fresh runs only: the connectors the run gets (names as in Connectors; "browser" for the server browser,
 *   "cua_mac" for computer use on the Mac). Absent: every connector (jobs from before). `[]`: none but Taskdesk's tools.
 * `lastCheckAt`, `skips`: when the gate last ran, how many runs it skipped in a row.
 * `failures`: runs in a row that ended with "Failed:" or an error; at FAIL_PAUSE the job pauses (`paused`: since when).
 */
/** `title`: a short name for the job (2-5 words), shown in the app instead of the prompt (`nameJobs` in runner.ts). */
export type JobTally = { checks: number; runs: number; quiet: number; since: number };
/** `tally`: checks (gate asked or a due run), runs started and runs that ended quiet, since `since` (bumpTally). */
export type WorkflowJob = { id: string; cron: string; prompt: string; title?: string; /** one sentence in plain words: what it checks or does (the work list shows it) */ about?: string; /** how its last run ended (worklist.ts jobLast) */ last?: JobLast; tally?: JobTally; nextRunAt: number; lastRunAt?: number | null; gate?: string; fresh?: boolean; model?: string; connectors?: string[]; lastCheckAt?: number | null; skips?: number; failures?: number; paused?: number | null };
/** A fresh scheduled run in progress (WorkflowJob.fresh): its own session; follow-ups of the run (orchestrator, a
 *  crash retry, a restart) go on in it. The person's next message goes to the task's own session with a handover.
 *  `input`: what changes from run to run (the gate's output, cards still open). It is not in the run's first message,
 *  so that message is the same every run and the prompt cache holds its whole start; the agent reads it with the
 *  `run_input` tool. `connectors`: the job's (WorkflowJob.connectors). */
export type FreshRun = { jobId: string; sessionId: string | null; lastUuid: string | null; model?: string; startedAt: number; input?: string; connectors?: string[] };
export type Workflow = { jobs: WorkflowJob[] };

export type Link = { label: string; url: string };
/** The sign-ins of a moved setup session's first card (movedsignin.ts). No secret: a flow id, the account's email, GitHub's one-time device code. */
export type MovedSignIn = { claude?: { flow: string; email: string; state: 'open' | 'done' | 'failed' }; github?: { code: string; state: 'open' | 'done' | 'failed' } };
/** A command on a question card. `where: 'mac'`: it runs on the person's Mac over the Mac channel (macchannel.ts),
 *  `action` then names a kit action the Mac runs without a shell (macactions.ts); `command` is what the card shows. */
export type Command = { label: string; command: string; cwd?: string; secret?: boolean; where?: 'mac'; mac?: string; action?: { name: string; args?: Record<string, string> } };
/** An option of a question card. `kind: 'remind'`: a reminder the agent suggests (`at`: when, see remindAtOf in
 *  web/when.ts); picking it hides the task until then, and `reply`, if set, goes to the agent when it is due. `title`:
 *  the task's new title while it waits in Later (why to look at it again; laterTitle in runner.ts writes one without). */
/** `more`: a rare choice of a "Taskdesk suggests" card; the web shows it in the card's ⋯ menu (its key 1–9 still works). */
export type Option = { label: string; reply?: string; description?: string; kind?: 'remind'; at?: string; title?: string; more?: boolean };
/** A button on the done card: "here" sends `reply` to this session; "new" archives this task and starts a new one with
 *  `prompt`; "remind" hides the task until `at` and then brings it back (and sends `reply` to the agent, if set), with
 *  `title` as the task's title while it waits (see Option). */
export type NextStep = { label: string; description?: string; kind: 'here' | 'new' | 'remind'; reply?: string; prompt?: string; at?: string; title?: string };
/** Something left that only the person can do. While any is open, the done card offers no Archive. */
/** A to-do of a done card. `due`, `remind`, `group`, `fired`: the to-do list's fields (server/todos.ts, web/todos.ts). */
export type Todo = { text: string; done?: boolean; doneAt?: number; due?: string; remind?: number[]; group?: string; fired?: string[]; /** the task an agent does it in */ agentTask?: string };
/** An open to-do of a task's newest done card as the lists show it (Task.openTodos). */
export type OpenTodo = { i: number; text: string; due?: string; remind?: number[]; group?: string; agentTask?: string };

/** Who wrote a user message. A person typed it ('person', with `person` in multiplayer), the orchestrator,
 *  Taskdesk itself ('system') or another task's agent ('agent', with `fromTask`/`fromOwner`/`hop`). 'coordinator':
 *  the removed Coordinator session wrote it (old chats only). */
export type UserBy = 'person' | 'orchestrator' | 'system' | 'agent' | 'coordinator';
/** How an agent's mail reached the other task: into the running turn, by waking it, queued, or refused. */
export type MailDelivery = 'live' | 'woke' | 'queued' | 'refused';

/** A card Taskdesk itself shows (streams.ts), answered by Taskdesk and not by the agent: merge this task into
 *  another one (`other`), or split a part off into its own task. */
export type Proposal = { kind: 'merge'; other: string } | { kind: 'split'; title: string; brief: string } | { kind: 'move'; place: string } | { kind: 'mac' } | { kind: 'budget'; usd: number; from: number } | { kind: 'bug'; report: string } | { kind: 'security'; action: 'apply-close-ssh' | 'undo' | 'confirm' };

/** Where a user message sits in the Claude Code session, for rewind: `uuid` is the message's own id in the session,
 *  `parentUuid` the entry before it (resume there to drop it and all after), `sessionId` the session it went into.
 *  `queued`: sent while the agent works, not read yet (it can still be cancelled). `sendingNow`: the person pressed
 *  Send now; the agent's step is being stopped and it reads the message at once (the clients show "Sending now…"). */
export type SessionRef = { uuid?: string; parentUuid?: string | null; sessionId?: string; queued?: boolean; sendingNow?: boolean };

/** `hidden`: the person rewound the conversation to before this event, or cancelled this queued message. Hidden events
 *  stay in the file but getEvents leaves them out. */
export type ChatEvent = { id: string; at: number; hidden?: 'rewound' | 'cancelled'; /** emoji reactions (web/reactions.ts) */ reactions?: Reaction[] } & (
  /** Events written before multiplayer say `by: 'tim'` for 'person'; getEvents reads them through normalizeEvent. */
  | ({ kind: 'user'; text: string; codexPosition?: { threadId: string; parentId?: string; turnId?: string }; by: UserBy; mode: 'wait' | 'continue'; person?: string; fromTask?: string; fromOwner?: string; hop?: number; /** an "Explain this option" click (asks.ts explainText): answers no card */ explain?: boolean; /** the turn it started only answered a question (runner.ts: asked): the open done card stays, as after an Explain */ asks?: boolean; /** Taskdesk's note of a person's act that hands this task new work (a merge, streams.ts mergeMessage): it moves the work on like the person's own message, so an open done card closes (web/dock.ts movesOn) */ handover?: boolean; /** a voice message (voice.ts): text is the typed part plus the transcript once it is ready */ voice?: VoiceMeta } & SessionRef)
  | { kind: 'assistant'; text: string }
  | { kind: 'tool'; name: string; summary: string; input: string; result?: string; isError?: boolean; file?: string; added?: number; removed?: number; /** edits: the branch the file's checkout was on at the edit (null: detached or unknown; streams.ts) */ branch?: string | null }
  | { kind: 'ask'; question: string; context?: string; options: Option[]; /** the person may tick several options and send them together (else one choice) */ multi?: boolean; /** more questions on the same card, one page each (web/multiask.ts) */ more?: { question: string; options: Option[]; multi?: boolean }[]; /** a small next-step box: one action and Not now (ask_user `offer`) */ offer?: boolean; /** the card asks for a written answer: a text field first, options below as suggestions */ input?: { placeholder?: string }; links: Link[]; commands: Command[]; media?: string[]; answered?: boolean; /** server mode: a sign-in page for the live view */ browser?: string; /** a passkey OK on a page of another site, opened in-app (approval.ts) */ approval?: Approval; proposal?: Proposal; /** ask_user: the orchestrator still decides whether it answers in the person's place; not shown as waiting yet */ deciding?: boolean; /** The agent closed it because it no longer applies (close_question, a done report): why */ closed?: string; /** Mac commands approved but not done: index → queued (waits for the Mac) or running */ mac?: Record<number, { state: 'queued' | 'running'; by: string }>; /** run_on_mac's "Waits for your computer" card: its one job's result answers it, whatever the exit code */ macJob?: boolean; /** Put up by a fresh scheduled run (WorkflowJob.fresh): its session; an answer goes on there (Task.freshCards) */ freshSession?: string; /** The sign-ins Taskdesk itself started after the move from the person's computer (movedsignin.ts): the card's text field takes Claude's code, GitHub finishes by itself */ signIn?: MovedSignIn }
  | { kind: 'done'; summary: string; links: Link[]; media?: string[]; nextSteps?: NextStep[]; todos?: Todo[]; chosen?: number; /** Several next steps picked at once (chosen is the first of them). */ chosenMany?: number[]; newTaskIds?: string[]; newTaskId?: string }
  | { kind: 'orchestrator'; action: 'continue' | 'answer' | 'escalate'; text: string; reason?: string }
  /** `askId`/`index`: the question card and the command on it that this run belongs to. */
  | { kind: 'command'; label: string; command: string; exitCode: number | null; secret?: boolean; output?: string; askId?: string; index?: number; where?: 'mac'; approvedBy?: string }
  | { kind: 'status'; text: string }
  /** The session compacted (`summary`: what the agent keeps of the conversation from now on; the row is written with
   *  the boundary and the summary follows when Claude Code sends it). `manual`: the person asked for it (/compact,
   *  the Compact button); else Claude Code compacted by itself at the window. */
  | { kind: 'compact'; summary?: string; before: number; after?: number; trigger: 'manual' | 'auto' }
  /** Something done to the task without a chat message (activity.ts): a quiet one-line row. `ref`: the other task it
   *  names (a split, a merge, the task whose agent did it); `who`: who did it, when it was not the task's own agent. */
  | { kind: 'activity'; act: Act; text: string; ref?: { id: string; title: string }; who?: string; url?: string; label?: string; where?: 'preview' | 'browser'; title?: string; html?: string; folded?: boolean; /** widget: the shape a whole page shows in (web/widget.ts) */ aspect?: '16:9' | '4:3' | '2:1' | '1:1' }
  | { kind: 'error'; text: string }
  /** The printed result of a slash command Taskdesk answers itself (/context, /status, /usage, /todos, /agents; server/slashout.ts). */
  | { kind: 'slash'; name: string; text: string }
  /** A message between two tasks' agents: 'out' in the sender's chat, 'in' in the receiver's. */
  | { kind: 'mail'; dir: 'out' | 'in'; toTask: string; toOwner?: string; fromTask?: string; text: string; delivered: MailDelivery }
);

type EventInput = ChatEvent extends infer E ? (E extends ChatEvent ? Omit<E, 'id' | 'at'> : never) : never;

let tasks: Task[] = load();

/** The followers of a new task started by another task's agent or workflow: that Bot's manager and team, or the
 *  followers of the task that started it; never the owner. Pure, for tests. */
export function followersOf(owner: string | undefined, createdBy: CreatedBy | undefined, parent: Pick<Task, 'bot' | 'followers'> | undefined): string[] {
  if (!owner || !createdBy || createdBy.kind === 'person' || !parent) return [];
  const all = [...(parent.bot ? [parent.bot.manager ?? '', ...(parent.bot.team ?? [])] : []), ...(parent.followers ?? [])];
  return [...new Set(all)].filter((p) => p && p !== owner);
}

// Tasks Bots started before followers existed: their followers from the Bot, once.
for (const t of tasks) {
  if (t.followers || t.createdBy?.kind !== 'agent' && t.createdBy?.kind !== 'workflow') continue;
  const f = followersOf(t.owner, t.createdBy, tasks.find((x) => x.id === (t.createdBy as { taskId: string }).taskId));
  if (f.length) t.followers = f;
}
const events = new Map<string, ChatEvent[]>();
type Listener = (msg: unknown) => void;
const listeners = new Set<Listener>();

function load(): Task[] {
  try {
    return JSON.parse(fs.readFileSync(TASKS_FILE, 'utf8')) as Task[];
  } catch {
    return [];
  }
}

// A failed write (disk full, ENOSPC) must never stop the service: a crash ends every running session and the
// taskdesk tool call in flight (a report_done card is lost). Tasks and events stay in memory; writes retry.
let tasksDirty = false;
const unwritten = new Map<string, string>();
const broken = new Set<string>();
let retryTimer: NodeJS.Timeout | null = null;
let lastWriteError = '';

function writeFailed(e: unknown) {
  const text = e instanceof Error ? e.message : String(e);
  if (text !== lastWriteError) console.error(`store: cannot write, keeping changes in memory and retrying: ${text}`);
  lastWriteError = text;
  retryTimer ??= setTimeout(() => {
    retryTimer = null;
    flush();
  }, 10_000);
}

/** Why the last write failed, while it still fails (disk.ts shows it). */
export const writeProblem = () => lastWriteError || null;

/** Writes what is still unsaved; true when everything is on disk. `withTasks: false`: only the event lines (an event
 *  append), tasks.json waits for save()'s timer, so a busy turn does not rewrite the whole task list per event. */
function flush(withTasks = true): boolean {
  try {
    for (const [taskId, lines] of unwritten) {
      // A failed append may have left half a line: start on a new line, the loader skips the broken one.
      const text = broken.has(taskId) ? `\n${lines}` : lines;
      broken.add(taskId);
      fs.appendFileSync(eventsFile(taskId), text);
      broken.delete(taskId);
      unwritten.delete(taskId);
    }
    if (tasksDirty && withTasks) {
      const tmp = `${TASKS_FILE}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(tasks, null, 2));
      fs.renameSync(tmp, TASKS_FILE);
      tasksDirty = false;
    }
    if (lastWriteError) console.error('store: writes work again');
    lastWriteError = '';
    return true;
  } catch (e) {
    writeFailed(e);
    return false;
  }
}

/** Events of a task go to disk in order: a line waits behind the ones that could not be written yet. */
function appendEventLine(taskId: string, line: string) {
  unwritten.set(taskId, (unwritten.get(taskId) ?? '') + line);
  flush(false);
}

let saveTimer: NodeJS.Timeout | null = null;
function save() {
  tasksDirty = true;
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    flush();
  }, 50);
}

export function onChange(fn: Listener) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
/** Live-only messages (streamed text), not stored. */
export function broadcast(msg: unknown) {
  emit(msg);
}
function emit(msg: unknown) {
  for (const fn of listeners) fn(msg);
}

export const listTasks = () => tasks;
/** Tasks the apps show: not the WhatsApp chat (whatsapp.ts), which the person sees only in WhatsApp, and not the Inbox's
 *  conversation sessions (inbox.ts), which show in the Inbox page. Agents still see all. */
export const isHiddenTask = (t: Pick<Task, 'channel' | 'listed'> | undefined) => t?.channel === 'whatsapp' || (t?.channel === 'inbox' && !t.listed);
export const shownTasks = () => tasks.filter((t) => !isHiddenTask(t));
/** The tasks a person's app gets: all but someone else's WhatsApp chat (its owner opens it from Bots). */
export const tasksFor = (person: string | null) => tasks.filter((t) => !isHiddenTask(t) || person === null || t.owner === person);
export const getTask = (id: string) => tasks.find((t) => t.id === id);

/** A task id as the service makes them: 8 hex digits. */
export const isTaskId = (id: unknown): id is string => typeof id === 'string' && /^[0-9a-f]{8}$/.test(id);

type TaskOrigin = Pick<Task, 'owner' | 'createdBy' | 'account' | 'accountPin' | 'parentTaskId' | 'mailHop'>;

export function createTask(input: { id?: string; prompt: string; cwd: string; model: string; provider?: string; place?: string; title?: string; incognito?: boolean; channel?: 'whatsapp' | 'inbox'; route?: Route; systemFix?: boolean; quiet?: boolean; sideOf?: string } & TaskOrigin): Task {
  const now = Date.now();
  const task: Task = {
    // The app may pick the id itself (it shows the task before the service has it); never one that is taken.
    id: input.id && isTaskId(input.id) && !getTask(input.id) ? input.id : randomUUID().slice(0, 8),
    title: input.title?.trim() || promptTitle(input.prompt),
    prompt: input.prompt,
    cwd: input.cwd,
    model: input.model,
    provider: input.provider && input.provider !== 'claude' ? input.provider : undefined,
    place: input.place && input.place !== 'mac' ? input.place : undefined,
    status: 'working',
    busy: false,
    pending: null,
    sessionId: null,
    autoTurns: 0,
    costUsd: 0,
    createdAt: now,
    updatedAt: now,
    viewAt: now,
    queue: [],
    lastMode: 'continue',
  };
  if (input.incognito) task.incognito = true;
  if (input.route) task.route = input.route;
  if (input.channel) task.channel = input.channel;
  if (input.systemFix) task.systemFix = true;
  if (input.quiet) task.quiet = true;
  if (input.sideOf) task.sideOf = input.sideOf;
  // Multiplayer fields only when given: a single-user task stays exactly as before.
  for (const key of ['owner', 'createdBy', 'account', 'accountPin', 'parentTaskId', 'mailHop'] as const) {
    if (input[key] !== undefined) Object.assign(task, { [key]: input[key] });
  }
  const by = input.createdBy;
  const followers = by && by.kind !== 'person' ? followersOf(input.owner, by, tasks.find((x) => x.id === by.taskId)) : [];
  if (followers.length) task.followers = followers;
  tasks.unshift(task);
  save();
  emit({ type: 'task', task });
  return task;
}

export function updateTask(id: string, patch: Partial<Task>): Task | undefined {
  const task = getTask(id);
  if (!task) return undefined;
  const now = Date.now();
  const wasArchived = task.status === 'archived';
  // When clearing a due reminder, compare with the view just before it expired.
  const before = 'remindAt' in patch && task.remindAt && !patch.remindAt ? Math.min(now, task.remindAt - 1) : now;
  const viewBefore = viewOf(task, before);
  // A task from before viewAt keeps its place: its last update stands in for the time it came into its list.
  task.viewAt ??= task.updatedAt;
  // A result or an error that comes while a reminder is set ends the reminder:
  // the task needs the person now. One that was already there when it was put away keeps it in Later.
  const result = (p: Task['pending'] | undefined) => p === 'done' || p === 'error';
  if ('pending' in patch && result(patch.pending) && !result(task.pending) && task.remindAt && task.remindAt > now && !('remindAt' in patch)) patch = { ...patch, remindAt: null };
  Object.assign(task, patch, { updatedAt: now });
  if (viewOf(task, now) !== viewBefore) task.viewAt = now;
  // The Now line belongs to a turn: gone when the agent stops.
  if (patch.busy === false && task.now) task.now = null;
  // A reminder that ends without firing (removed, a reply, archive) takes its follow-up with it.
  if (patch.remindAt === null && !('remindThen' in patch)) delete task.remindThen;
  if (task.status === 'archived') {
    if (!wasArchived) task.archivedAt = now;
  } else delete task.archivedAt;
  // Archiving a task with a schedule puts its open cards away: the person decided, and an archived workflow with an
  // open card would stay under Needs input (viewOf in push.ts, the apps' `view`). A card a later run puts up still shows.
  const closing = !wasArchived && task.status === 'archived' && !!task.workflow?.jobs?.length;
  if (closing && task.asking) task.asking = false;
  save();
  emit({ type: 'task', task });
  if (closing) {
    for (const e of storedEvents(id)) if (e.kind === 'ask' && !e.answered && !e.closed) patchEvent(id, e.id, { answered: true, closed: 'Archived', mac: {} });
  }
  return task;
}

/** Startup migrations (migrate.ts): `fn` changes a task in place and returns true when it did. No updatedAt, no
 *  broadcast; written at once. Returns how many tasks changed. */
export function migrateTasks(fn: (task: Task) => boolean): number {
  let changed = 0;
  for (const task of tasks) if (fn(task)) changed++;
  if (changed) {
    tasksDirty = true;
    flush();
  }
  return changed;
}

export function deleteTask(id: string) {
  tasks = tasks.filter((t) => t.id !== id);
  // Its published pages (publish.ts) go with it: their links stop working.
  try {
    unpublishTask(path.join(DATA_DIR, 'published'), id);
  } catch {}
  save();
  emit({ type: 'task-deleted', id });
}

function eventsFile(taskId: string) {
  return path.join(EVENTS_DIR, `${taskId}.jsonl`);
}

/** A task's events in the current shape: an old `by: 'tim'` message reads as 'person' with the task's owner
 *  (see normalizeEvent). Hidden events (rewound, cancelled) are left out. The stored events and the file keep what they have. */
/** A task's events as stored (also rewound ones), without a copy: for indexes that only read them (routes/media.ts). */
export const rawEvents = (taskId: string): readonly ChatEvent[] => storedEvents(taskId);

export function getEvents(taskId: string): ChatEvent[] {
  const owner = getTask(taskId)?.owner;
  return storedEvents(taskId)
    .filter((ev) => !ev.hidden)
    .map((ev) => normalizeEvent(ev, owner));
}

/** Copies the visible events before `beforeId` into another task (a fork), with their times. The copies point to no
 *  session (a forked session has new uuids), so they offer no rewind. */
export function copyEvents(fromTask: string, toTask: string, beforeId: string) {
  const list = getEvents(fromTask);
  const end = list.findIndex((e) => e.id === beforeId);
  const target = storedEvents(toTask);
  let lines = '';
  for (const ev of end < 0 ? list : list.slice(0, end)) {
    const { uuid: _u, parentUuid: _p, sessionId: _s, queued: _q, sendingNow: _n, ...rest } = ev as ChatEvent & SessionRef;
    const copy = { ...rest, id: randomUUID().slice(0, 12) } as ChatEvent;
    target.push(copy);
    lines += `${JSON.stringify(copy)}\n`;
  }
  if (lines) appendEventLine(toTask, lines);
}

/** The events as stored (patchEvent changes these). */
function storedEvents(taskId: string): ChatEvent[] {
  let list = events.get(taskId);
  if (list) return list;
  list = [];
  try {
    const byId = new Map<string, ChatEvent>();
    for (const line of fs.readFileSync(eventsFile(taskId), 'utf8').split('\n')) {
      if (!line) continue;
      let rec;
      try {
        rec = JSON.parse(line);
      } catch {
        continue; // half a line from a write that failed (disk full)
      }
      if (rec.patch) {
        const ev = byId.get(rec.patch);
        if (ev) Object.assign(ev, rec.fields);
      } else {
        list.push(rec);
        byId.set(rec.id, rec);
      }
    }
  } catch {
    // no events yet
  }
  events.set(taskId, list);
  return list;
}

/** An edit's branch at the time of the edit, so the merge check (streams.ts) never reads a later switch of a shared
 *  checkout as this task's branch. Only for files in a checkout on this machine. */
function editBranch(taskId: string, ev: { name: string; file?: string; branch?: string | null }): string | null | undefined {
  if (!ev.file || ev.branch !== undefined || !EDIT_TOOLS.has(ev.name)) return undefined;
  const cwd = getTask(taskId)?.cwd;
  if (!cwd) return undefined;
  try {
    const g = gitOf(path.dirname(path.resolve(cwd, ev.file)));
    return g ? g.branch : undefined;
  } catch {
    return undefined;
  }
}

export function addEvent(taskId: string, input: EventInput): ChatEvent {
  if (input.kind === 'tool') {
    const branch = editBranch(taskId, input);
    if (branch !== undefined) input = { ...input, branch };
  }
  const ev = { id: randomUUID().slice(0, 12), at: Date.now(), ...input } as ChatEvent;
  storedEvents(taskId).push(ev);
  appendEventLine(taskId, `${JSON.stringify(ev)}\n`);
  emit({ type: 'event', taskId, event: ev });
  if (ev.kind === 'ask') syncAsking(taskId);
  if (ev.kind === 'done') syncTodos(taskId);
  if (ev.kind === 'done' || ev.kind === 'user') plans.delete(taskId);
  if (ev.kind === 'tool') syncNow(taskId, ev);
  syncPrs(taskId, JSON.stringify(input));
  return ev;
}

/** Keeps Task.prs in step with the PR links of the chat (web/prs.ts). Not updateTask: it must not move the task in the
 *  lists. */
function syncPrs(taskId: string, text: string) {
  const found = prsIn(text);
  if (!found.length) return;
  const task = getTask(taskId);
  const next = task && addPrs(task.prs, found);
  if (!task || !next) return;
  task.prs = next;
  save();
  emit({ type: 'task', task });
}

/** Tasks from before Task.prs: their PRs from their events, once (`prs-indexed` in the data folder), in the background
 *  a task at a time so the start is not held up. */
export async function indexPrs(): Promise<void> {
  const mark = path.join(DATA_DIR, 'prs-indexed');
  if (fs.existsSync(mark)) return;
  for (const t of [...tasks]) {
    let text = '';
    try {
      text = await fs.promises.readFile(eventsFile(t.id), 'utf8');
    } catch {
      continue;
    }
    const next = addPrs(t.prs, prsIn(text));
    if (next) {
      t.prs = next;
      emit({ type: 'task', task: t });
    }
  }
  save();
  try {
    fs.writeFileSync(mark, `${new Date().toISOString()}\n`);
  } catch {
    // read-only data: it runs again at the next start
  }
}

/** How often a task's events were changed in place (patchEvent): indexes over them (routes/media.ts) build again. */
const patchCount = new Map<string, number>();
export const eventPatches = (taskId: string): number => patchCount.get(taskId) ?? 0;

export function patchEvent(taskId: string, eventId: string, fields: Record<string, unknown>) {
  const ev = storedEvents(taskId).find((e) => e.id === eventId);
  if (!ev) return;
  patchCount.set(taskId, eventPatches(taskId) + 1);
  if (ev.kind === 'tool' && typeof fields.file === 'string') {
    const branch = editBranch(taskId, { name: typeof fields.name === 'string' ? fields.name : ev.name, file: fields.file, branch: ev.branch });
    if (branch !== undefined) fields = { ...fields, branch };
  }
  Object.assign(ev, fields);
  appendEventLine(taskId, `${JSON.stringify({ patch: eventId, fields })}\n`);
  syncPrs(taskId, JSON.stringify(fields));
  // `patch`: an update of an event already sent (a card answered or closed), not a new one (channels.ts sends only new ones).
  emit({ type: 'event', taskId, event: ev, patch: true });
  if (ev.kind === 'ask') syncAsking(taskId);
  if (ev.kind === 'done' || 'hidden' in fields) syncTodos(taskId);
  if ((ev.kind === 'tool' && isPlanTool(ev.name)) || 'hidden' in fields) plans.delete(taskId);
}

/** Keeps Task.openTodos in step with the newest done card (also after Archive; the issues follow the card through
 *  issues.ts `watchTasks`). */
export function syncTodos(taskId: string) {
  const task = getTask(taskId);
  if (!task) return;
  const events = storedEvents(taskId);
  const open = openTodosOf(events);
  const done = doneTodosOf(events);
  const was = task.openTodos ?? [];
  const wasDone = task.doneTodos ?? [];
  const same = <T extends { i: number; text: string }>(a: T[], b: T[]) => a.length === b.length && a.every((t, k) => JSON.stringify(t) === JSON.stringify(b[k]));
  if (same(open, was) && same(done, wasDone)) return;
  // Not updateTask: ticking a to-do must not move the task in the lists (updatedAt).
  if (open.length) task.openTodos = open;
  else delete task.openTodos;
  if (done.length) task.doneTodos = done;
  else delete task.doneTodos;
  save();
  emit({ type: 'task', task });
}

/** The step list of each task's chat (planOf: also closed by a done card, gone once the agent stops following it),
 *  rebuilt from the events when missing. */
const plans = new Map<string, PlanItem[] | null>();

/** Keeps Task.now (what the agent does right now) in step while it works. */
function syncNow(taskId: string, ev: Extract<ChatEvent, { kind: 'tool' }>) {
  const task = getTask(taskId);
  if (!task) return;
  // Every tool call can make a list stale (planOf counts them), so the list is read again from the events; the
  // cache only saves that work for the calls between two changes of the list.
  let plan = plans.get(taskId);
  if (plan === undefined || isPlanTool(ev.name) || plan) plan = planOf(storedEvents(taskId));
  plans.set(taskId, plan);
  const now = nowOf(plan, isPlanTool(ev.name) ? null : ev) ?? task.now ?? null;
  if (!now || (task.now && task.now.text === now.text && task.now.step === now.step && task.now.of === now.of)) return;
  task.now = now;
  save();
  emit({ type: 'task', task });
}

/** Whether a card of the task waits for the person: not answered, not closed, not still with the orchestrator. */
export const hasOpenCard = (taskId: string) =>
  storedEvents(taskId).some((e) => e.kind === 'ask' && !e.answered && !e.closed && !e.deciding);

/** Keeps Task.asking in step with the task's cards (the lists show a task with an open card under Needs input). A card
 *  that opens while the task waits in Later ends the reminder: the task needs the person now and comes back to Needs
 *  you (a task put away with a card already open stays in Later). */
export function syncAsking(taskId: string) {
  const task = getTask(taskId);
  if (!task) return;
  const asking = hasOpenCard(taskId);
  const approval = asking ? openApproval(storedEvents(taskId)) : null;
  const back = asking && !task.asking && !!task.remindAt && task.remindAt > Date.now();
  if (!!task.asking !== asking || (task.approval ?? null) !== approval) updateTask(taskId, { asking, approval, ...(back ? { remindAt: null } : {}) });
}

/** An Answer card of the removed `answer` tool (events written before 01.12.2026). */
type OldAnswer = { id: string; at: number; kind: 'answer'; question: string; answer: string; links?: Link[] };

/** The current shape of an event: an old `by: 'tim'` becomes `by: 'person'` with the task's owner (none in
 *  single-user mode); an old Answer card reads as the agent's plain text. Returns a copy when it changes something;
 *  the stored event stays as it is. */
export function normalizeEvent(ev: ChatEvent, owner?: string): ChatEvent {
  if ((ev as { kind: string }).kind === 'answer') {
    const { id, at, question, answer, links } = ev as unknown as OldAnswer;
    const more = (links ?? []).map((l) => `- [${l.label}](${l.url})`).join('\n');
    return { id, at, kind: 'assistant', text: `**${question}**\n\n${answer}${more ? `\n\n${more}` : ''}` };
  }
  if (ev.kind !== 'user' || (ev.by as string) !== 'tim') return ev;
  const person = ev.person ?? owner;
  return { ...ev, by: 'person', ...(person ? { person } : {}) };
}

/** A message a person typed (of getEvents, where an old 'tim' already reads as 'person'). */
export const isPersonMessage = (ev: ChatEvent) => ev.kind === 'user' && ev.by === 'person';

type MailEvent = Extract<ChatEvent, { kind: 'mail' }>;

/** Records an agent mail in a task's chat. */
export function addMail(taskId: string, mail: Omit<MailEvent, 'id' | 'at' | 'kind'>): MailEvent {
  return addEvent(taskId, { kind: 'mail', ...mail }) as MailEvent;
}

/** Updates how a recorded mail was delivered (a queued mail that went out later). */
export function setMailDelivered(taskId: string, eventId: string, delivered: MailDelivery) {
  patchEvent(taskId, eventId, { delivered });
}

/** A page the agent showed in the preview: newest first, one entry per address, at most 8. */
export function addPreview(list: TaskPreview[] | undefined, url: string, label: string, at = Date.now()): TaskPreview[] {
  const old = (list ?? []).find((p) => p.url === url);
  return [{ url, label: label || old?.label || '', at }, ...(list ?? []).filter((p) => p.url !== url)].slice(0, 8);
}
