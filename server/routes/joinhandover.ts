// The move from the person's computer to their new server at the join (server/joinhandover.ts has the design):
//   GET  /api/join-handover/bundle   (the computer's own service) what the person set up here, keys of connectors
//                                    included; read by the desktop app right before it opens the server
//   POST /api/join-handover/done     (the computer) { server, task? }: the move went through; the setup task here says so
//   POST /api/join-handover          (the server) { bundle }: applies it as the person, starts the moved setup session
//                                    → MoveResult; the same bundle twice gives the first answer again
//   GET  /api/join-handover          (the server) the last move's result, or null
// Who: the person's own app only. Agents (also the person's own, through `api`) get 403: the bundle carries keys.
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Router } from './router.ts';
import { json, readBody, route } from './router.ts';
import type { Ctx } from '../ctx.ts';
import { isServer } from '../mode.ts';
import { isMultiplayer } from '../people.ts';
import { actingPerson, ctxPerson } from '../authz.ts';
import { DATA_DIR, addEvent, broadcast, getEvents, getTask } from '../store.ts';
import { activity } from '../activity.ts';
import { adoptSettings, getSettings, saveSettings, setOwnName, userName } from '../settings.ts';
import { loadTour, saveTour } from '../onboarding.ts';
import { loadStored, saveStored } from '../setupitems.ts';
import { claudeBin } from '../runner.ts';
import { modelsReady } from '../modelready.ts';
import { githubLoginSettled } from '../github.ts';
import { claudeStatus, runKitAs } from '../computerimport.ts';
import { serverSecurity, securityDone } from '../serversecurity.ts';
import { BUNDLE_V, checkBundle, kitImport, mergedItems, mergedTour, movedEvents, movedNote, movedSettings, type Bundle, type MoveResult } from '../joinhandover.ts';
import { startMovedSetup } from './setup.ts';
import { adoptMovedAccount, localTokensForMove } from '../accounts.ts';
import { startMovedSignIns } from '../movedsignin.ts';

/** The person's own app, never an agent; on a shared server a person of it. */
function whoOf(ctx: Ctx): { person: string | null } | { status: number; error: string } {
  if (ctx.actor.kind === 'agent' || ctx.via) return { status: 403, error: 'The move from your computer is the desktop app\'s own step at the join; an agent cannot do it.' };
  if (!isMultiplayer()) return { person: null };
  const p = actingPerson(ctx);
  return p ? { person: p.id } : { status: 403, error: 'You are not a person of this server.' };
}

const run = (bin: string, args: string[], ms = 15_000) =>
  new Promise<string>((resolve) => execFile(bin, args, { timeout: ms, encoding: 'utf8', maxBuffer: 4 << 20 }, (_e, out) => resolve(String(out ?? ''))));

// ---- The computer: what moves -------------------------------------------------------------------------------------

/** What the person set up on this computer (single user: the computer's own service). */
export async function buildBundle(): Promise<Bundle> {
  const s = getSettings(null) as unknown as Record<string, unknown>;
  const tour = loadTour(null);
  const stored = loadStored(null);
  const id = stored.task ?? tour.task;
  const t = id ? getTask(id) : undefined;
  let kit: Record<string, unknown> | null = null;
  try {
    kit = (await runKitAs(null, ['_export-bundle', '--parts', 'connectors,memory,claudeMd'], '')) as Record<string, unknown>;
    if (!kit || kit.v !== 1) kit = null;
  } catch {
    kit = null;
  }
  const gitName = (await run('git', ['config', '--global', 'user.name'], 5000)).trim();
  const gitEmail = (await run('git', ['config', '--global', 'user.email'], 5000)).trim();
  const claude = claudeStatus(await run(claudeBin(), ['auth', 'status']));
  return {
    v: BUNDLE_V,
    id: randomBytes(12).toString('base64url'),
    from: os.hostname().replace(/\.local$/, '') || 'your computer',
    name: userName(null),
    settings: movedSettings(s),
    tour: { marks: tour.marks, ...(tour.finishedAt ? { finishedAt: tour.finishedAt, finishedBy: tour.finishedBy } : {}) },
    onboardedAt: getSettings(null).onboardedAt,
    items: { done: stored.done, skipped: stored.skipped, declined: stored.declined ?? {} },
    task: t && t.status !== 'archived' ? { title: t.title, events: movedEvents(getEvents(t.id)) } : null,
    logins: { claude: claude.loggedIn ? (claude.email ?? 'signed in') : null, github: await githubLoginSettled(undefined) },
    claudeTokens: localTokensForMove(),
    kit,
    git: gitName || gitEmail ? { name: gitName, email: gitEmail } : null,
  };
}

const DONE_FILE = () => path.join(DATA_DIR, 'join-handover.json');

/** The move went through: remember where to, and the setup task here says where it goes on. */
function markDone(body: Record<string, unknown>): { ok: true } {
  const server = typeof body.server === 'string' ? body.server.slice(0, 200) : '';
  const moved = typeof body.task === 'string' && /^[\w-]{1,64}$/.test(body.task) ? body.task : null;
  fs.writeFileSync(DONE_FILE(), JSON.stringify({ server, task: moved, at: Date.now() }, null, 2));
  const id = loadStored(null).task ?? loadTour(null).task;
  if (id && getTask(id)) activity(id, 'place', `Moved to your server${server ? ` (${server})` : ''}: this setup session goes on there`);
  return { ok: true };
}

// ---- The server: applying it --------------------------------------------------------------------------------------

const resultFile = (person: string | null) => (person ? path.join(DATA_DIR, 'people', person, 'join-handover.json') : path.join(DATA_DIR, 'join-handover.json'));
function lastMove(person: string | null): { id: string; at: number; result: MoveResult } | null {
  try {
    const j = JSON.parse(fs.readFileSync(resultFile(person), 'utf8'));
    return j && typeof j.id === 'string' && j.result ? j : null;
  } catch {
    return null;
  }
}

const KIT_PART: Record<string, string> = { connectors: 'connectors and their keys', memory: 'memory', claudeMd: 'your rules (CLAUDE.md)', git: 'git name and email' };

/** The kit's report → one line per part (names and counts only, never a value). */
function kitLines(report: unknown, moved: string[], failed: string[]) {
  const parts = (report && typeof report === 'object' && 'parts' in report ? (report as { parts: Record<string, { state?: unknown; detail?: unknown }> }).parts : {}) ?? {};
  for (const [id, p] of Object.entries(parts)) {
    const label = KIT_PART[id] ?? id;
    const detail = String(p?.detail ?? '').slice(0, 200);
    if (p?.state === 'done') moved.push(`${label}${detail ? ` (${detail})` : ''}`);
    else if (p?.state === 'failed') failed.push(`${label}: ${detail || 'failed'}`);
  }
}

export async function applyBundle(ctx: Ctx, person: string | null, b: Bundle): Promise<MoveResult> {
  const before = lastMove(person);
  if (before?.id === b.id) return before.result;
  const moved: string[] = [];
  const failed: string[] = [];
  // A server whose own tour is done already (the person set it up there before): its name and tour stay.
  const fresh = getSettings(person).onboardedAt === null;
  if (b.name && fresh && setOwnName(b.name, person)) {
    moved.push(`your name (${b.name})`);
    broadcast({ type: 'me', ...(person ? { person } : {}) });
  }
  if (Object.keys(b.settings).length) {
    adoptSettings(b.settings, person);
    moved.push('your settings');
  }
  const tour = mergedTour(loadTour(person), b.tour);
  if (fresh) saveSettings({ onboardedAt: Date.now() }, person);
  saveStored(person, mergedItems(loadStored(person), b.items));
  moved.push('the welcome tour and the setup checklist');
  const input = kitImport(b);
  if (input) {
    try {
      kitLines(await runKitAs(person, ['_import-from-computer'], JSON.stringify(input)), moved, failed);
    } catch (e) {
      failed.push(`connectors, memory and CLAUDE.md: ${(e as Error).message.slice(0, 200)}`);
    }
  }
  // The computer's setup-token accounts: long-lived, safe on both machines; the person's own here, no sign-in.
  let adopted = 0;
  if (person && isMultiplayer()) {
    for (const a of b.claudeTokens) {
      let r: ReturnType<typeof adoptMovedAccount>;
      try {
        r = adoptMovedAccount(person, a);
      } catch (e) {
        failed.push(`Claude account ${a.email}: ${(e as Error).message.slice(0, 200)}`);
        continue;
      }
      if (r === 'added') {
        adopted++;
        moved.push(`your Claude account ${a.email} (no sign-in needed)`);
      } else if (r === 'invalid') failed.push(`Claude account ${a.email}: not a Claude token`);
    }
  }
  if (adopted) {
    const { resumeOnServerAccount } = await import('../runner.ts');
    resumeOnServerAccount();
  }
  const signIn: MoveResult['signIn'] = [];
  if (b.logins.claude) signIn.push({ id: 'claude', account: b.logins.claude === 'signed in' ? null : b.logins.claude });
  if (b.logins.github) signIn.push({ id: 'github', account: b.logins.github });
  let task: string | null = null;
  if (b.task) {
    const p = ctxPerson(ctx);
    const claudeReady = (await modelsReady(person, claudeBin())).ready;
    const githubReady = !!(await githubLoginSettled(p, 2000));
    const sec = isServer() ? serverSecurity() : { installed: false };
    const events = b.task.events;
    // The sign-ins the server still needs: Taskdesk starts them itself and puts one card into the session.
    const email = b.logins.claude && b.logins.claude !== 'signed in' ? b.logins.claude : null;
    const claudeEmail = !claudeReady && isMultiplayer() && email ? email : null;
    const github = !githubReady && !!p && (!!b.logins.github || !loadStored(person).declined?.github);
    const card = !!(claudeEmail || github);
    const t = await startMovedSetup(ctx, {
      title: b.task.title,
      lead: movedNote({ name: p?.name ?? userName(person), from: b.from, result: { moved, signIn, failed }, claudeReady, githubReady, security: sec.installed && !securityDone(sec), signInCard: card }),
      copy: (id) => {
        for (const ev of events) {
          if (ev.kind === 'user') addEvent(id, { kind: 'user', text: ev.text, by: 'person', mode: 'continue', ...(person ? { person } : {}) });
          else if (ev.kind === 'assistant') addEvent(id, { kind: 'assistant', text: ev.text });
          else if (ev.kind === 'ask') addEvent(id, { kind: 'ask', question: ev.question, ...(ev.context ? { context: ev.context } : {}), options: ev.options, links: [], commands: [], answered: true });
          else if (ev.kind === 'done') addEvent(id, { kind: 'done', summary: ev.summary, links: [] });
        }
        activity(id, 'place', `Moved over from ${b.from}: the chat so far came along`);
      },
    });
    task = t.id;
    moved.push('the setup session with its chat');
    // In the background: the move answers at once; the card follows within seconds.
    if (card) void startMovedSignIns(ctx, { taskId: t.id, from: b.from, claudeEmail, github }).catch(() => undefined);
  }
  saveTour(person, { ...tour, ...(task ? { task } : {}) });
  const result: MoveResult = { task, moved, signIn, failed };
  const f = resultFile(person);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify({ id: b.id, at: Date.now(), from: b.from, result }, null, 2));
  broadcast({ type: 'setup-items', ...(person ? { person } : {}) });
  return result;
}

export function register(router: Router) {
  router.add(async (ctx, req, res, url) => {
    const { parts, method } = route(req, url);
    if (parts[1] !== 'join-handover') return false;
    const who = whoOf(ctx);
    if ('error' in who) return json(res, who.status, { error: who.error });
    if (!isServer()) {
      if (parts.length === 3 && parts[2] === 'bundle' && method === 'GET') {
        res.setHeader('cache-control', 'no-store');
        return json(res, 200, await buildBundle());
      }
      if (parts.length === 3 && parts[2] === 'done' && method === 'POST') return json(res, 200, markDone(await readBody(req)));
      return json(res, 404, { error: 'This computer hands its setup to a server; the server takes it (POST /api/join-handover there).' });
    }
    if (parts.length !== 2) return false;
    if (method === 'GET') return json(res, 200, lastMove(who.person));
    if (method !== 'POST') return false;
    // Memory and CLAUDE.md can be a few MB (the kit's own limits: 4 MB of memory, 190 KB of CLAUDE.md).
    const b = checkBundle((await readBody(req, 16 << 20)).bundle);
    if (typeof b === 'string') return json(res, 400, { error: b });
    try {
      return json(res, 200, await applyBundle(ctx, who.person, b));
    } catch (e) {
      return json(res, 500, { error: (e as Error).message.slice(0, 300) });
    }
  });
}
