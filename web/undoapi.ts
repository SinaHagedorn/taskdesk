// The undo step of every change the web makes through api.ts that has no step of its own at the place of the click
// (undo.ts). Most of these cannot be taken back safely (a key went to the server, a phone was paired, a message went
// to an agent): Z then says why. Some can, from the call's own arguments or answer (a setup item ticked, a place added).
// Calls that only read or open something (a terminal, a preview, a ticket) are not listed and record nothing.
// The places of a click that record a real inverse themselves (archive, rename, model, to-dos, …) call api without an
// entry here. Tested in undoapi.test.ts.

import { recordCant, record, history, type UndoStep } from "./undo.ts";

type Fn = (...a: never[]) => Promise<unknown>;
type Entry = {
  /** What was done, for the toast. */
  what: string | ((args: unknown[]) => string);
  /** Why it cannot be taken back (no inverse). */
  why?: string | ((args: unknown[]) => string);
  /** Calls with these arguments record nothing here (their place of the click records the step itself). */
  skip?: (args: unknown[]) => boolean;
  /** The inverse from the call's arguments and answer; null: this call cannot be taken back (then `why`). */
  inverse?: (api: Record<string, Fn>, args: unknown[], result: unknown) => (() => unknown) | null;
};

const MESSAGE = "The agent already has it.";
const SECURITY = "Security settings change only by a new click, never by Undo.";
const SECRET = "A key or sign-in went to the server; change it again where you set it.";

const setupBack: Record<string, string> = { done: "undone", undone: "done", skip: "unskip", decline: "unskip" };

export const UNDO_TABLE: Record<string, Entry> = {
  // Tasks and the agent. Archive, unarchive and reminders record at the click (App.tsx remember).
  action: {
    what: (a) => (a[1] === "stop" ? "Stopped the agent" : a[1] === "unschedule" ? "Ended the workflow" : "Deleted a task"),
    skip: (a) => !["stop", "unschedule", "delete"].includes(String(a[1])),
    why: (a) => (a[1] === "unschedule" ? "Ask the task's agent to schedule it again." : "The task is gone."),
    inverse: (api, a) => (a[1] === "stop" ? () => api.action(...([a[0], "resume"] as never[])) : null),
  },
  setContext: {
    what: (a) => (a[1] === "full" ? "Context window 1M" : "Context window 400k"),
    inverse: (api, a) => () => api.setContext(...([a[0], a[1] === "full" ? "default" : "full"] as never[])),
  },
  todo: {
    what: (a) => (a[2] ? "Ticked a to-do" : "Unticked a to-do"),
    inverse: (api, a) => () => api.todo(...([a[0], a[1], !a[2]] as never[])),
  },
  editCardTodo: { what: "Changed a to-do of a card", why: "Change it again on the card." },
  cancelQueued: { what: "Took back a message", why: "Write it again." },
  command: { what: "Ran a command", why: "It already ran." },
  replyVoice: { what: "Sent a voice message", why: MESSAGE },
  explain: { what: "Asked the agent to explain an option", why: MESSAGE },
  next: { what: "Picked a next step", why: MESSAGE },
  nextMany: { what: "Picked next steps", why: MESSAGE },
  compact: { what: "Compacted the session", why: "The summary already replaced the conversation." },
  rewind: { what: "Rewound the task", why: "The later messages and file changes are gone from the session." },
  startNow: { what: "Started a waiting task now", why: "Its turn already started; stop it with X." },
  setPlace: { what: "Moved a task to another place", why: "It moved with a handover; move it back with ⇧P." },
  brief: { what: "Asked for a brief", why: MESSAGE },
  replyBugCard: { what: "Answered the bug report card", why: "The answer is already sent." },
  bugSend: { what: "Sent a bug report", why: "The report is already sent." },
  bugGithub: { what: "Took a bug report to GitHub", why: "A task already started on it; stop it with X." },
  fixSystem: {
    what: "Started an agent to free up this computer",
    inverse: (api, _a, t) => {
      const id = (t as { id?: string } | null)?.id;
      return id ? async () => { await api.action(...([id, "stop"] as never[])).catch(() => {}); await api.action(...([id, "delete"] as never[])); } : null;
    },
  },
  // Bots and workflows
  takeBot: { what: "Answered the Bot offer", why: "The answer is already sent." },
  endBot: { what: "Ended a Bot", why: "Make it a Bot again in Hire a Bot (⇧N)." },
  unscheduleJob: { what: "Ended a workflow job", why: "Ask the task's agent to schedule it again." },
  pauseJob: { what: "Paused a workflow job", inverse: (api, a) => () => api.resumeJob(...([a[0], a[1]] as never[])) },
  resumeJob: { what: "Resumed a workflow job", inverse: (api, a) => () => api.pauseJob(...([a[0], a[1]] as never[])) },
  runJob: { what: "Ran a workflow now", why: "The run already started." },
  moveJob: { what: "Moved a workflow job", why: "Move it back in the panel." },
  // Setup checklist: ticks and skips go back.
  setupItem: {
    what: (a) => ({ done: "Ticked a setup item", undone: "Unticked a setup item", skip: "Put a setup item off", decline: "Said no to a setup item", unskip: "Brought a setup item back" })[String(a[1])] ?? "Changed a setup item",
    why: "Change it again in the checklist.",
    inverse: (api, a) => {
      const back = setupBack[String(a[1])];
      return back ? () => api.setupItem(...([a[0], back] as never[])) : null;
    },
  },
  githubStarNow: { what: "Starred Taskdesk on GitHub", why: "Unstar it on GitHub." },
  githubStarDismiss: { what: "Closed the GitHub star prompt", why: "It is not shown again." },
  // Places and providers
  addPlace: {
    what: "Added a place",
    inverse: (api, _a, p) => {
      const id = (p as { id?: string } | null)?.id;
      return id ? () => api.removePlace(...([id] as never[])) : null;
    },
  },
  removePlace: { what: "Removed a place", why: "Add it again in Places (⇧P)." },
  addProvider: {
    what: "Added a provider",
    inverse: (api, _a, p) => {
      const id = (p as { id?: string } | null)?.id;
      return id ? () => api.removeProvider(...([id] as never[])) : null;
    },
  },
  removeProvider: { what: "Removed a provider", why: "Add it again in Models; its key is gone." },
  updateProvider: { what: "Changed a provider", why: "Change it again in Models." },
  providerKey: { what: "Saved a provider key", why: SECRET },
  setProviderKey: { what: "Saved a provider key", why: SECRET },
  providerLogin: { what: "Signed in to a provider", why: SECRET },
  // Claude accounts
  loginAccount: { what: "Signed in to Claude", why: SECRET },
  addAccount: { what: "Added a Claude account", why: SECRET },
  accountRemove: { what: "Removed a Claude account", why: "Add it again with ⇧A." },
  accountSharing: { what: "Changed who may use an account", why: "Change it again on the account." },
  accountRelogin: { what: "Started a new sign-in for an account", why: SECRET },
  usagePlan: { what: "Set an account's plan", why: "Pick the plan again on the Usage page." },
  // Server
  setServerUpdate: { what: "Changed server updates", why: "An update cannot be taken back; change the setting again." },
  // WhatsApp
  whatsappLink: { what: "Linked WhatsApp", why: "Unlink it in Settings › Personal assistant › WhatsApp." },
  whatsappUnlink: { what: "Unlinked WhatsApp", why: "Link it again with a new QR code." },
  whatsappAllow: { what: "Changed who may write on WhatsApp", why: "Change the list again in Settings › Personal assistant › WhatsApp." },
  whatsappInvite: { what: "Made a WhatsApp invite", why: "The code is out; it runs out after 24 h." },
  whatsappNewChat: { what: "Started a new WhatsApp chat", why: "The old chat is in the chat log." },
  // Passwords and website logins
  siteLoginsAddFree: { what: "Added a password vault", why: SECRET },
  siteLoginsAddFreeOther: { what: "Added a password vault", why: SECRET },
  siteLoginsRemove: { what: "Removed a password vault", why: SECRET },
  siteLoginsRemoveMac: { what: "Removed a vault of your computer", why: SECRET },
  passwordVault: { what: "Made a password vault", why: SECRET },
  passwordLevel: { what: "Changed a vault's level", why: SECURITY },
  passwordDeleteVault: { what: "Deleted a password vault", why: SECRET },
  passwordItem: { what: "Saved a password", why: "Its old values are in the item's history." },
  passwordDeleteItem: {
    what: (a) => (a[2] === false ? "Deleted a password for good" : "Put a password in the archive"),
    why: "It is deleted for good.",
    inverse: (api, a) => (a[2] === false ? null : () => api.passwordRestoreItem(...([a[0], a[1]] as never[]))),
  },
  passwordRestoreItem: { what: "Restored a password", inverse: (api, a) => () => api.passwordDeleteItem(...([a[0], a[1], true] as never[])) },
  passwordMove: { what: "Moved a password", why: "Move it back in Passwords." },
  passwordImport: { what: "Imported passwords", why: "Delete them in Passwords." },
  passwordCopy: { what: "Copied a vault", why: "Delete the copy in Passwords." },
  passwordStopSync: { what: "Stopped a vault's sync", why: "Copy it in again to sync." },
  // Your computer and the phone
  macPairing: { what: "Paired a computer", why: SECURITY },
  macUnpair: { what: "Unpaired a computer", why: SECURITY },
  macPrimary: { what: "Changed the default computer", why: "Pick it again in ⇧D." },
  macAuto: { what: "Changed “Run without asking”", why: SECURITY },
  macClosing: { what: "Moved tasks off your computer", why: "They go on on the server; move one back with ⇧P." },
  macGuard: { what: "Changed the Mac guard", why: SECURITY },
  macGuardForget: { what: "Forgot the phone", why: SECURITY },
  cuaGrant: { what: "Gave Cua Driver a permission", why: SECURITY },
  meshJoin: { what: "Made a join code", why: SECURITY },
  meshRemove: { what: "Removed a device", why: SECURITY },
  // Published pages: public at once, so no Undo (Unpublish is the way back; a page unpublished needs Publish again).
  publish: { what: "Published a page", why: "It was public at once; Unpublish it in its full screen." },
  unpublish: { what: "Unpublished a page", why: "Its link is gone; Publish it again for a new link." },
  // Connectors and keys
  saveConnectors: { what: "Changed the connectors", why: "Change them again in ⇧M." },
  kitAdd: { what: "Added a connector", why: "Remove it in Connectors." },
  kitRemove: { what: "Removed a connector", why: "Add it again in Connectors." },
  kitLogin: { what: "Signed in a connector", why: SECRET },
  install: { what: "Installed what Taskdesk needs", why: "Installed programs stay on this computer: agents need them." },
  setKey: { what: "Saved a key", why: SECRET },
  deleteKey: { what: "Deleted a key", why: SECRET },
  replaceSecret: { what: "Replaced a key", why: SECRET },
  loginAgain: { what: "Signed in again", why: SECRET },
  // Server browser
  browserRoute: { what: "Changed where a site goes out", why: "Change it again in the browser's settings." },
  setSensitiveSites: { what: "Changed the sensitive sites", why: "Change the list again." },
  macBrowserSettings: { what: "Changed the Taskdesk Chrome settings", why: "Change them again." },
  macBrowserSend: { what: "Sent a login to the server", why: SECRET },
  macBrowserShare: { what: "Changed sharing of your Chrome", why: SECURITY },
  // The Inbox. Done, snooze, drafts, channels added, levels, styles, rules and drafts' settings record a real inverse at
  // the click (InboxPage.tsx).
  inboxSend: { what: "Sent a message", why: "It went out already." },
  inboxResearch: { what: "Asked the agent for research and a draft", why: MESSAGE },
  inboxStudyStyle: { what: "Started a study of your writing style", why: "The agent already works on it." },
  inboxRemoveSource: { what: "Removed a channel", why: "Its conversations went with it; add the channel again to read them." },
  inboxRemoveThread: { what: "Removed a conversation", why: "It comes back with the channel's next sync." },
  // Chat
  react: { what: (a) => (a[3] ? "Reacted to a message" : "Took back a reaction"), inverse: (api, a) => () => api.react(...([a[0], a[1], a[2], !a[3]] as never[])) },
  sendNow: { what: "Sent a waiting message now", why: MESSAGE },
  slashOut: { what: "Ran a slash command", why: "It already ran." },
  // Messengers (Telegram, Slack, Discord, Email)
  channelSetup: { what: "Set up a messenger", why: SECRET },
  channelLink: { what: "Made a link code", why: "The code is out; it runs out by itself." },
  channelAllow: { what: "Changed who may write", why: "Change the list again on the messenger's page." },
  channelUnlink: { what: "Unlinked a messenger", why: "Link it again with a new code." },
  // Sign-ins, approvals and the browser connection
  authorizeOpenRouter: { what: "Signed in to OpenRouter", why: SECRET },
  addAccountCancel: { what: "Cancelled adding an account", why: "Add it again with ⇧A." },
  siteLoginsAskMac: { what: "Asked your computer for an approval", why: "The request is out; deny it there." },
  siteLoginsAskPhone: { what: "Asked your phone for an approval", why: "The request is out; deny it there." },
  siteLoginsDeny: { what: "Denied a login request", why: SECURITY },
  macForgetRefused: { what: "Forgot a refused computer", why: SECURITY },
  chromeBridgeInstall: { what: "Installed the browser connection", why: SECURITY },
  chromeBridgeReload: { what: "Reloaded the browser connection", why: "It already reloaded." },
  chromeBridgeCode: { what: "Made a browser connection code", why: SECURITY },
  chromeBridgeRotate: { what: "Made a new browser connection key", why: SECURITY },
  webPushSubscribe: { what: "Turned on notifications in this browser", why: "Turn them off again in Settings › Notifications." },
  webPushRemove: { what: "Turned off notifications in this browser", why: "Turn them on again in Settings › Notifications." },
  onboardingFinish: { what: "Finished the welcome tour", why: "Open it again with ⌘K › Welcome tour." },
  // To-do labels (the To-dos page)
  importLinear: { what: "Imported from Linear", why: "Delete the to-dos you do not want." },
  deleteIssueLabel: { what: "Deleted a label", why: "Make it again; to-dos lost it." },
};

/** Change calls whose place of the click records the step itself (with a real inverse where there is one): the
 *  table must not record them a second time. */
export const AT_CLICK = [
  "setModel", "use", "switchAccount", "defaultPlace", "openSideChat", "setSeen", "create", "todoTask", "reply", "setBugOffers",
  "remind", "fork", "setBot", "nameJob", "cronJob", "setWork", "rename", "saveSettings", "accountOrder",
  "addTodo", "editTodo", "deleteTodo", "addTodoGroup", "editTodoGroup", "deleteTodoGroup",
  "addIssue", "editIssue", "deleteIssue", "restoreIssue", "addIssueGroup", "editIssueGroup", "deleteIssueGroup",
  "inboxSetRules", "inboxSetAuto", "inboxAddSource", "inboxEditSource", "inboxEditThread",
];
/** Calls that change nothing a person would take back: they read, check, open or preview something, or keep an edit
 *  that has its own undo (the file editor's ⌘Z). */
export const NO_STEP = [
  "saveFile", "rewindPreview", "inboxSession", "inboxSync", "passwordPreview", "passwordGenerate", "terminal", "openTerminal",
  "openClaude", "browserTicket", "macBrowserOpen", "checkLogin", "accountCheck", "addAccountStatus",
];

/** Wraps every listed call of the api so that it records its step at the click (dropped again when the call fails). */
export function withUndo<T extends Record<string, unknown>>(raw: T, table: Record<string, Entry> = UNDO_TABLE): T {
  const out: Record<string, unknown> = { ...raw };
  for (const [name, e] of Object.entries(table)) {
    const fn = raw[name];
    if (typeof fn !== "function") continue;
    out[name] = (...args: unknown[]) => {
      if (e.skip?.(args)) return (fn as (...a: unknown[]) => Promise<unknown>)(...args);
      const what = typeof e.what === "function" ? e.what(args) : e.what;
      const why = (typeof e.why === "function" ? e.why(args) : e.why) || "This cannot be taken back.";
      let inv: (() => unknown) | null = null;
      let done = false;
      const step: UndoStep | null = e.inverse
        ? record(what, () => {
            if (!done) throw new Error("It has not finished yet.");
            if (!inv) throw new Error(why);
            return inv();
          })
        : recordCant(what, why);
      return (fn as (...a: unknown[]) => Promise<unknown>)(...args).then(
        (r) => {
          done = true;
          if (e.inverse) inv = e.inverse(raw as unknown as Record<string, Fn>, args, r);
          return r;
        },
        (err) => {
          if (step) history.drop(step);
          throw err;
        },
      );
    };
  }
  return out as T;
}
