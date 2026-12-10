// The server browser's open tabs survive a restart (of the service or of Chrome): while Chrome runs, the open pages
// (address, and the task each belongs to) are kept in browser/open-tabs.json; when Chrome is up again, they are opened
// again in the background and keep their task, so the live view shows the same pages as before (not one blank tab).
import fs from 'node:fs';
import type { CdpCaller } from './cdpmux.ts';
import { blankTab } from '../web/tabpick.ts';

export { blankTab };

export type KeptTab = { url: string; task?: string; at?: number; /** When the tab was last used (watchTabs). */ active?: number };

/** At most this many tabs come back (a profile full of old tabs should not open 50 pages at once). */
export const MAX_KEPT_TABS = 20;

/** An address worth opening again: a real web page (not blank, not Chrome's own pages, not an extension). */
export function keepable(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

/** The tabs to keep: real pages (not empty ones), the newest last, at most MAX_KEPT_TABS. */
export function tabsToKeep(tabs: KeptTab[]): KeptTab[] {
  const real = tabs.filter((t) => keepable(t.url) && !blankTab(t.url));
  return real.sort((a, b) => (a.at ?? 0) - (b.at ?? 0)).slice(-MAX_KEPT_TABS);
}

export function readKept(file: string): KeptTab[] {
  try {
    const v = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Array.isArray(v) ? v.filter((t): t is KeptTab => !!t && typeof t.url === 'string' && keepable(t.url)) : [];
  } catch {
    return [];
  }
}

type Page = { targetId: string; type: string; url: string };

/**
 * For one profile's Chrome: opens the tabs kept from before (claim gives each its task again), then keeps the list
 * current. `frozen` stops saving while the service shuts Chrome down (its closing tabs must not empty the list).
 */
export async function keepTabs(opts: {
  cdp: CdpCaller;
  file: string;
  taskOf: (targetId: string) => { task?: string; at?: number; active?: number };
  claim: (targetId: string, kept: KeptTab) => void;
  frozen: () => boolean;
  /** A page not worth bringing back (the live view's ready "new tab" page). */
  ignore?: (url: string) => boolean;
  onLog?: (line: string) => void;
}) {
  const { cdp, file } = opts;
  const pages = new Map<string, string>();
  let timer: NodeJS.Timeout | null = null;
  let restoring = true;
  const save = () => {
    if (restoring || opts.frozen() || timer) return;
    timer = setTimeout(() => {
      timer = null;
      if (opts.frozen()) return;
      const list = tabsToKeep([...pages].filter(([, url]) => !opts.ignore?.(url)).map(([id, url]) => ({ url, ...opts.taskOf(id) })));
      fs.promises.writeFile(file, JSON.stringify(list), { mode: 0o600 }).catch(() => {});
    }, 1_000);
    timer.unref();
  };
  cdp.on('event', (method: string, params: any) => {
    const t = params?.targetInfo;
    if ((method === 'Target.targetCreated' || method === 'Target.targetInfoChanged') && t?.type === 'page') {
      pages.set(t.targetId, t.url);
      save();
    } else if (method === 'Target.targetDestroyed' && pages.delete(params.targetId)) save();
  });
  await cdp.call('Target.setDiscoverTargets', { discover: true });
  const { targetInfos } = await cdp.call<{ targetInfos: Page[] }>('Target.getTargets');
  for (const t of targetInfos) if (t.type === 'page') pages.set(t.targetId, t.url);
  // Only a fresh Chrome (its blank start tab, nothing real yet) gets the old tabs: a reconnect to a running one does not.
  const fresh = ![...pages.values()].some(keepable);
  const kept = fresh ? readKept(file) : [];
  let opened = 0;
  for (const k of kept) {
    try {
      const { targetId } = await cdp.call<{ targetId: string }>('Target.createTarget', { url: k.url, background: true }, undefined, 10_000);
      pages.set(targetId, k.url);
      opts.claim(targetId, k);
      opened++;
    } catch {}
  }
  if (opened) opts.onLog?.(`reopened ${opened} tab${opened === 1 ? '' : 's'} from before the restart`);
  restoring = false;
  save();
}

// ---------------------------------------------------------------------------------------------------------------
// Closing tabs nobody needs any more (server browser): a task's tabs close when the task is archived or deleted; a
// task's tab nobody used for TAB_IDLE_MS closes by itself; a tab no task owns closes after LOOSE_IDLE_MS, an empty
// one no task owns after BLANK_IDLE_MS. Used means: opened, moved to another address, touched by an agent, or shown in
// the live view while someone watches.

/** A task's tab nobody used for this long closes by itself. */
export const TAB_IDLE_MS = 24 * 3600_000;
/** A tab no task owns (a person's tab outside a task, a page left from an old run) closes after this. */
export const LOOSE_IDLE_MS = 2 * 3600_000;
/** An empty tab (blankTab) no task owns closes after this. */
export const BLANK_IDLE_MS = 15 * 60_000;
/** How often the open tabs are checked. */
export const TAB_SWEEP_MS = 5 * 60_000;

export type SweepTab = { id: string; url: string; task?: string; active: number };

/**
 * Which tabs to close: those of a task that is done (archived or gone) and those idle for `idleMs`; never one in
 * `keep` (the tab someone watches, the live view's ready tab). Chrome keeps at least one tab: when every tab would
 * close, a blank one stays (or `needBlank` asks the caller to open one first).
 */
export function tabsToClose(tabs: SweepTab[], o: { now: number; idleMs?: number; taskDone: (task: string) => boolean; keep?: Set<string> }): { close: string[]; needBlank: boolean } {
  const idle = o.idleMs ?? TAB_IDLE_MS;
  const limit = (t: SweepTab) => (t.task ? idle : Math.min(idle, blankTab(t.url) ? BLANK_IDLE_MS : LOOSE_IDLE_MS));
  const close = tabs.filter((t) => !o.keep?.has(t.id) && ((t.task && o.taskDone(t.task)) || o.now - t.active >= limit(t))).map((t) => t.id);
  if (!close.length || close.length < tabs.length) return { close, needBlank: false };
  const blank = tabs.find((t) => !keepable(t.url));
  if (blank) return { close: close.filter((id) => id !== blank.id), needBlank: false };
  return { close, needBlank: true };
}

/** When each tab of one profile was last used (targetId → ms). Kept in a file: Chrome outlives a service restart. */
export class TabActivity {
  private m = new Map<string, number>();
  private timer: NodeJS.Timeout | null = null;
  private readonly file: string | null;
  constructor(file: string | null) {
    this.file = file;
    if (!file) return;
    try {
      const o = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, number>;
      for (const [k, v] of Object.entries(o)) if (typeof v === 'number') this.m.set(k, v);
    } catch {}
  }
  get(id: string): number | undefined {
    return this.m.get(id);
  }
  /** The tab was used now (or at `at`). */
  touch(id: string, at = Date.now()) {
    const was = this.m.get(id);
    if (was !== undefined && at - was < 60_000 && at >= was) return;
    this.m.set(id, at);
    this.save();
  }
  /** A tab seen for the first time counts as used now; one already known keeps its time. */
  seen(id: string, at = Date.now()) {
    if (!this.m.has(id)) this.touch(id, at);
  }
  forget(id: string) {
    if (this.m.delete(id)) this.save();
  }
  /** Drops tabs that are no longer open. */
  keepOnly(ids: Set<string>) {
    let changed = false;
    for (const id of [...this.m.keys()]) if (!ids.has(id)) changed = this.m.delete(id) || changed;
    if (changed) this.save();
  }
  private save() {
    if (!this.file || this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      const o = Object.fromEntries(this.m);
      fs.promises.writeFile(this.file!, JSON.stringify(o), { mode: 0o600 }).catch(() => {});
    }, 2_000);
    this.timer.unref();
  }
}

/**
 * For one profile's Chrome: follows its tabs (opened, new address, closed) into `activity`, and returns `sweep`,
 * which closes the tabs tabsToClose picks. `taskOf` gives a tab's task, `keep` the tabs never to close now.
 */
export async function watchTabs(opts: {
  cdp: CdpCaller;
  activity: TabActivity;
  taskOf: (targetId: string) => string | undefined;
  /** A page opened a new tab (window.open, a target=_blank link): its target and its opener's (absent: none). */
  onOpened?: (targetId: string, openerId: string | undefined) => void;
  /** A tab is at a (new) address, also each tab found at the start (the sensitive sites' SiteTrail). */
  onUrl?: (targetId: string, url: string) => void;
  /** A tab closed. */
  onClosed?: (targetId: string) => void;
  taskDone: (task: string) => boolean;
  keep: () => string[];
  idleMs?: number;
  onLog?: (line: string) => void;
}): Promise<{ sweep: () => Promise<number> }> {
  const { cdp, activity } = opts;
  const pages = new Map<string, string>();
  cdp.on('event', (method: string, params: any) => {
    const t = params?.targetInfo;
    if (method === 'Target.targetCreated' && t?.type === 'page') {
      pages.set(t.targetId, t.url);
      activity.seen(t.targetId);
      opts.onUrl?.(t.targetId, t.url);
      opts.onOpened?.(t.targetId, typeof t.openerId === 'string' ? t.openerId : undefined);
    } else if (method === 'Target.targetInfoChanged' && t?.type === 'page') {
      const was = pages.get(t.targetId);
      pages.set(t.targetId, t.url);
      // A new address is use; a title or load-state change alone is not (a page that counts its unread mails).
      if (was !== t.url) {
        activity.touch(t.targetId);
        opts.onUrl?.(t.targetId, t.url);
      }
    } else if (method === 'Target.targetDestroyed') {
      pages.delete(params.targetId);
      activity.forget(params.targetId);
      opts.onClosed?.(params.targetId);
    }
  });
  await cdp.call('Target.setDiscoverTargets', { discover: true });
  const { targetInfos } = await cdp.call<{ targetInfos: Page[] }>('Target.getTargets');
  for (const t of targetInfos) if (t.type === 'page') pages.set(t.targetId, t.url);
  activity.keepOnly(new Set(pages.keys()));
  for (const [id, url] of pages) {
    activity.seen(id);
    opts.onUrl?.(id, url);
  }
  let running: Promise<number> | null = null;
  const sweep = () =>
    (running ??= (async () => {
      const now = Date.now();
      const keep = new Set(opts.keep());
      for (const id of keep) if (pages.has(id)) activity.touch(id, now);
      const tabs: SweepTab[] = [...pages].map(([id, url]) => ({ id, url, task: opts.taskOf(id), active: activity.get(id) ?? now }));
      const { close, needBlank } = tabsToClose(tabs, { now, idleMs: opts.idleMs, taskDone: opts.taskDone, keep });
      if (!close.length) return 0;
      if (needBlank) await cdp.call('Target.createTarget', { url: 'about:blank', background: true }).catch(() => {});
      let n = 0;
      for (const id of close) {
        try {
          await cdp.call('Target.closeTarget', { targetId: id }, undefined, 5_000);
          n++;
        } catch {}
      }
      if (n) opts.onLog?.(`closed ${n} tab${n === 1 ? '' : 's'} (task done, or unused)`);
      return n;
    })().finally(() => (running = null)));
  return { sweep };
}

/**
 * The task of a tab that a task's own page opened (a sign-in popup: YouTube Studio's "Verify it's you" opens
 * accounts.google.com with window.open): the first task up the opener chain (CDP `targetInfo.openerId`). Undefined
 * when no tab up the chain has a task. Cycle-safe.
 */
export function openerTask(targetId: string, openerOf: (id: string) => string | undefined, taskOf: (id: string) => string | undefined): string | undefined {
  const seen = new Set<string>([targetId]);
  for (let id = openerOf(targetId); id && !seen.has(id) && seen.size < 20; id = openerOf(id)) {
    seen.add(id);
    const t = taskOf(id);
    if (t) return t;
  }
  return undefined;
}

