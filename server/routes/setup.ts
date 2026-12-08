// The setup checklist (server/setupitems.ts, web/SetupChecklist.tsx).
//   GET  /api/setup-items              { platform, items: [definition + state], open } for the person
//   POST /api/setup-items/<id>         { action: done|undone|skip|decline|unskip, note? } (decline: "no, not needed"; unskip clears skip and decline): `by` is "agent" when a task's agent
//                                      calls it (the `api` tool), else "person"
//   POST /api/setup-items/agent        { ids? }: starts the "Set up Taskdesk" task with the open, not skipped items
//                                      (or only `ids`); a second click while it works opens it again
//   GET  /api/mac-permissions          (Mac) { installed, accessibility, screenRecording }: Cua Driver's own permissions (read-only)
//   POST /api/mac-permissions/cua      (Mac) opens Cua Driver's guide that walks through both switches
//   POST /api/github/login             { star? }: the GitHub sign-in in a terminal; star: true stars Taskdesk after it worked
//   POST /api/setup/create-server      { provider?, size? }: opens "Create my server" in the person's open desktop app
//                                      (also for the setup agent); 409 with the docs/deploy.md way when none is open
import os from 'node:os';
import type { Router } from './router.ts';
import { DEMO, json, readBody, route } from './router.ts';
import type { Ctx } from '../ctx.ts';
import { ctxPerson, personHome, trackTerminal } from '../authz.ts';
import { MODE, isServer } from '../mode.ts';
import { getProvider, listProviders } from '../providers.ts';
import { defaultProvider } from '../modelready.ts';
import { parseServerAccounts } from '../serveraccounts.ts';
import { listPlaces } from '../places.ts';
import { macGuardShown, macStatus } from '../macchannel.ts';
import { phoneSeen, phonesOf } from '../push.ts';
import { summary, whatsappAvailable } from '../whatsapp.ts';
import { hasVaults } from '../sitelogins.ts';
import { accountsOf } from '../vault.ts';
import { isMultiplayer } from '../people.ts';
import { getSettings, saveSettings, userName } from '../settings.ts';
import { starRepo } from '../githubstar.ts';
import { modelFor } from './accounts.ts';
import { claudeConfigured } from '../accounts.ts';
import { broadcast, createTask, getTask } from '../store.ts';
import { setupAgentPrompt } from '../setupPrompt.ts';
import { origin } from './tasks.ts';
import { send } from '../runner.ts';
import { setupBase } from './system.ts';
import { dictationStatus } from '../dictate.ts';
import { cuaPermissions, startCuaGrant } from '../macperms.ts';
import { GH_LOGIN_COMMAND, forgetGithubLogin, githubLoginSettled } from '../github.ts';
import { openTerminal } from '../terminal.ts';
import { createServerPreset, desktopOpen } from '../desktopwindows.ts';
import { ACTIONS, applyAction, isItemId, isMailConnector, itemsFor, loadStored, openItems, resolve, saveStored, type Action, type Detected, type ItemId, type Platform } from '../setupitems.ts';

/** WhatsApp: the cheap summary of `GET /api/whatsapp` (available, linked, state, masked number, allowed count). */
function whatsappState(person: string | null): Detected {
  if (!whatsappAvailable()) return { ok: false, na: 'Turned off on this server' };
  const s = summary(person);
  if (!s.linked) return { ok: false };
  const bits = [s.number ?? 'Linked', s.state !== 'connected' ? 'offline now' : '', !s.allowed ? 'no number allowed yet' : ''].filter(Boolean);
  return { ok: true, detail: bits.join(', ') };
}

const platform: Platform = MODE === 'server' ? 'server' : 'mac';

/** Mail and calendar: a Google or Microsoft connector (isMailConnector), or a protected account (vault.ts). */
function mailState(person: string | null, connections: string[]): Detected {
  const open = connections.filter(isMailConnector);
  const prot = isServer() ? accountsOf(isMultiplayer() ? (person ?? '') : '').map((a) => a.email) : [];
  if (!open.length && !prot.length) return { ok: false };
  return { ok: true, detail: [...prot.map((e) => `${e} (protected)`), ...open].join(', ') };
}
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** The real checks. What has none (notifications: only the browser knows) stays on the stored marks. */
async function detect(ctx: Ctx): Promise<Partial<Record<ItemId, Detected>>> {
  const person = ctx.person;
  if (DEMO)
    return {
      model: { ok: true, detail: 'alex@example.com' },
      place: { ok: platform === 'server', detail: platform === 'server' ? 'Runs on this server' : undefined },
      folders: { ok: true, detail: '12 folders' },
      connectors: { ok: true, detail: '5 connectors' },
      desktop: { ok: true, detail: 'Desktop app' },
    };
  const s = setupBase(ctx);
  const others = listProviders().filter((p) => p.kind !== 'claude');
  const login = s.login && typeof s.login === 'object' && 'email' in s.login ? String((s.login as { email?: string }).email ?? '') : '';
  const envAccounts = isServer() ? parseServerAccounts() : [];
  // A shared server's accounts live in its registry (added on the Models page or in the tour), not only in the env.
  const claudeHere = isServer() && isMultiplayer() && claudeConfigured(person);
  const server = envAccounts.length ? envAccounts : claudeHere ? [null] : [];
  const model: Detected = login || server.length || others.length
    ? { ok: true, detail: [login || (server.length ? plural(server.length, 'Claude account') : ''), ...others.map((p) => p.name)].filter(Boolean).join(', ') }
    : { ok: false };
  const places = listPlaces(person).filter((p) => p.id !== 'mac');
  const conns = s.connections.filter((c) => !/^taskdesk$/i.test(c));
  const wa = whatsappState(person);
  const phones = phonesOf(person);
  const ui = s.caps;
  const stored = loadStored(person);
  const out: Partial<Record<ItemId, Detected>> = {
    model,
    place: platform === 'server' ? { ok: true, detail: `Runs on ${os.hostname()}` } : places.length ? { ok: true, detail: `This Mac + ${plural(places.length, 'place')}` } : { ok: false },
    folders: s.folders > 0 ? { ok: true, detail: plural(s.folders, 'folder') } : { ok: false },
    connectors: conns.length ? { ok: true, detail: plural(conns.length, 'connector') } : { ok: false },
    iphone: !ui.mobile ? { ok: false, na: 'The phone listener is not set up here' } : phones.length ? { ok: true, detail: phones.map((d) => d.name).filter(Boolean).join(', ') || plural(phones.length, 'phone') } : phoneSeen(person) ? { ok: true, detail: 'Phone paired' } : { ok: false },
    whatsapp: wa,
    desktop: stored.desktopAt ? { ok: true, detail: 'Desktop app seen' } : { ok: false },
    mail: mailState(person, s.connections),
  };
  // The GitHub CLI's login (as the person): known within a minute of a sign-in; the app asks again by itself.
  const gh = await githubLoginSettled(isMultiplayer() ? ctxPerson(ctx) : undefined);
  out.github = gh ? { ok: true, detail: gh } : { ok: false };
  if (platform === 'server') {
    out.logins = hasVaults(isMultiplayer() ? (person ?? '') : '') ? { ok: true, detail: '1Password connected' } : { ok: false };
    out.mac = macStatus(person).online ? { ok: true, detail: 'Online' } : macGuardShown(person) ? { ok: true, detail: 'Paired, offline now' } : { ok: false };
  } else {
    out.chrome = s.chrome ? (s.connections.some((c) => /chrome-devtools/i.test(c)) ? { ok: true, detail: 'Chrome and its connector' } : { ok: false, detail: 'Connector not added (taskdesk add chrome-devtools)' }) : { ok: false, detail: 'Google Chrome is not installed' };
    out.dictation = dictationStatus().installed ? { ok: true, detail: 'Installed' } : { ok: false, detail: 'Not installed (run install.sh again)' };
    out.cua = await cuaState(s.connections.some((c) => /cua/i.test(c)));
    out.awake = getSettings().keepAwake ? { ok: true, detail: 'On' } : { ok: false };
  }
  return out;
}

async function checklist(ctx: Ctx) {
  const items = itemsFor(platform);
  const states = resolve(items, await detect(ctx), loadStored(ctx.person));
  return {
    platform,
    items: items.map((i, n) => ({ title: i.title, about: i.about, optional: !!i.optional, ...(i.recommended ? { recommended: true } : {}), manual: i.manual, you: i.agent.you, ...states[n] })),
    open: states.filter((s) => s.state === 'todo').length,
    agentTask: setupTaskOf(ctx.person)?.status === 'working' ? setupTaskOf(ctx.person)!.id : null,
    // The setup task while it is not archived (working or waiting for the person): the app shows the checklist next to it.
    setupTask: setupTaskOf(ctx.person)?.id ?? null,
  };
}

/** The person's setup task, while it is not archived. */
function setupTaskOf(person: string | null) {
  const id = loadStored(person).task;
  const t = id ? getTask(id) : undefined;
  return t && t.status !== 'archived' ? t : undefined;
}
const homeOf = (ctx: Ctx) => {
  const p = ctxPerson(ctx);
  return p ? personHome(p) : os.homedir();
};

/** Computer use is done when Cua Driver is installed, its connector is added and both permissions are on. */
async function cuaState(connector: boolean): Promise<Detected> {
  const p = await cuaPermissions();
  if (!p.installed) return { ok: false, detail: 'Cua Driver is not installed' };
  const missing = [p.accessibility ? '' : 'Accessibility', p.screenRecording ? '' : 'Screen Recording'].filter(Boolean);
  if (missing.length) return { ok: false, detail: `Allow ${missing.join(' and ')}` };
  return connector ? { ok: true, detail: 'Ready' } : { ok: false, detail: 'Connector not added (taskdesk add cua-driver)' };
}

export function register(router: Router) {
  router.add(async (_ctx, req, res, url) => {
    const { parts, method } = route(req, url);
    if (parts[0] !== 'api' || parts[1] !== 'mac-permissions') return false;
    if (platform !== 'mac') return json(res, 404, { error: 'Mac permissions exist only on a Mac.' });
    if (parts.length === 2 && method === 'GET') return json(res, 200, await cuaPermissions());
    if (parts.length === 3 && parts[2] === 'cua' && method === 'POST') {
      if (!startCuaGrant()) return json(res, 400, { error: 'Cua Driver is not installed.' });
      return json(res, 200, await cuaPermissions());
    }
    return false;
  });
  // The GitHub sign-in in a terminal of the app (the setup checklist's GitHub item): as the person, a device code.
  router.add(async (ctx, req, res, url) => {
    const { parts, method } = route(req, url);
    if (parts[0] !== 'api' || parts[1] !== 'github' || parts[2] !== 'login' || parts.length !== 3 || method !== 'POST') return false;
    const me = ctxPerson(ctx);
    if (isMultiplayer() && !me) return json(res, 403, { error: 'You are not a person of this server.' });
    if (ctx.actor.kind === 'agent' || ctx.via) return json(res, 403, { error: 'The GitHub sign-in is the person\'s own: put the command on a card instead.' });
    const who = isMultiplayer() ? (me ?? undefined) : undefined;
    // `star`: the "Star Taskdesk on GitHub" tickbox next to the button (ticked by default, the person can untick it):
    // once the sign-in worked, that new login stars the repository, like the star prompt's own button.
    const star = (await readBody(req).catch(() => ({} as Record<string, unknown>))).star === true;
    const person = ctx.person ?? null;
    forgetGithubLogin(who);
    const id = openTerminal({ cwd: homeOf(ctx), command: GH_LOGIN_COMMAND, onExit: (code) => {
      forgetGithubLogin(who);
      broadcast({ type: 'setup-items', ...(person ? { person } : {}) });
      if (star && code === 0 && getSettings(person).githubStar !== 'starred') void starRepo(who).then((ok) => { if (ok) saveSettings({ githubStar: 'starred' }, person); });
    } });
    trackTerminal(id, ctx.person);
    return json(res, 200, { terminalId: id });
  });
  router.add(async (ctx, req, res, url) => {
    const { parts, method } = route(req, url);
    if (parts[0] !== 'api' || parts[1] !== 'setup-items') return false;
    try {
      if (parts.length === 2 && method === 'GET') return json(res, 200, await checklist(ctx));
      if (parts.length === 3 && parts[2] === 'agent' && method === 'POST') {
        const body = await readBody(req);
        const open = setupTaskOf(ctx.person);
        if (open && open.status === 'working') return json(res, 200, open);
        const items = itemsFor(platform);
        const states = resolve(items, await detect(ctx), loadStored(ctx.person));
        const want = Array.isArray(body.ids) ? body.ids.map(String) : null;
        const todo = want ? items.filter((i) => want.includes(i.id) && states.find((s) => s.id === i.id)?.state !== 'na') : openItems(items, states);
        if (!todo.length) return json(res, 400, { error: 'Nothing open on the checklist.' });
        // The person's default model (⇧A), else Claude when signed in, else the first provider that is ready.
        const use = defaultProvider(ctx.person);
        const provider = use.provider;
        const model = await modelFor(getProvider(provider), use.model);
        if (model === null) return json(res, 400, { error: `Pick a model for ${getProvider(provider).name} first.` });
        const name = ctxPerson(ctx)?.name ?? userName();
        const task = createTask({
          prompt: setupAgentPrompt({ platform, items: todo, name, only: !!want }),
          cwd: homeOf(ctx), provider, model, place: 'mac',
          title: todo.length === 1 ? `Set up ${todo[0].title.toLowerCase()}` : 'Set up Taskdesk',
          ...origin(ctx),
        });
        saveStored(ctx.person, { ...loadStored(ctx.person), task: task.id });
        // A Taskdesk line, not the person's message: the chat shows only its first line, not the whole brief.
        void send(task.id, task.prompt, 'continue', 'system', undefined, { person: ctx.person ?? null });
        broadcast({ type: 'setup-items', ...(ctx.person ? { person: ctx.person } : {}) });
        return json(res, 200, task);
      }
      if (parts.length === 3 && method === 'POST') {
        const id = parts[2];
        if (!isItemId(id) || !itemsFor(platform).some((i) => i.id === id)) return json(res, 404, { error: `No setup item "${id}" here.` });
        const body = await readBody(req);
        const action = String(body.action ?? 'done') as Action;
        if (!(ACTIONS as string[]).includes(action)) return json(res, 400, { error: `action: ${ACTIONS.join(', ')}` });
        const by = ctx.actor.kind === 'agent' || ctx.via ? 'agent' : 'person';
        saveStored(ctx.person, applyAction(loadStored(ctx.person), id, action, by, typeof body.note === 'string' ? body.note : undefined));
        broadcast({ type: 'setup-items', ...(ctx.person ? { person: ctx.person } : {}) });
        return json(res, 200, await checklist(ctx));
      }
    } catch (e) {
      return json(res, 400, { error: (e as Error).message });
    }
    return false;
  });
  // "Create my server" (electron/createpage.cjs) in the person's desktop app: the window gets `create-server` and asks
  // the app (preload openCreateServer). The provider token is still pasted there by the person, never through here.
  router.add(async (ctx, req, res, url) => {
    const { parts, method } = route(req, url);
    if (parts[0] !== 'api' || parts[1] !== 'setup' || parts[2] !== 'create-server' || parts.length !== 3 || method !== 'POST') return false;
    const body = await readBody(req).catch(() => ({} as Record<string, unknown>));
    const preset = createServerPreset(body);
    const person = ctx.person ?? null;
    if (!desktopOpen(person)) return json(res, 409, { error: NO_DESKTOP, fallback: 'docs/deploy.md' });
    broadcast({ type: 'create-server', preset, ...(person ? { person } : {}) });
    return json(res, 200, { ok: true, preset, note: 'Sent to the open desktop app: its window now shows Create my server. The person picks or confirms the provider there and pastes the API token on that page (never in the chat). If the window still shows Taskdesk, the desktop app is older than this call: walk them through docs/deploy.md instead.' });
  });
}

const NO_DESKTOP =
  'Create my server is a page of the Taskdesk desktop app, and no desktop app window is open here. Ask the person to open the desktop app (Mac, Windows or Linux) and call this again; or, without it, walk them through docs/deploy.md: Make a setup token at taskdesk.dev/setup/ and paste the user data it shows into a new Ubuntu 24.04 machine at their provider.';
