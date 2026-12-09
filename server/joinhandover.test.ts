// The move from the person's computer to their new server at the join (joinhandover.ts, routes/joinhandover.ts) and
// the name that follows at once (Bug B: the server's tour proposed "Admin", the person typed their name, the corner
// still said "Admin"). Server mode with people.json, as mesh-first.sh sets it up: the first person is "Admin".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-joinhandover-'));
const data = path.join(dir, 'data');
fs.mkdirSync(path.join(data, 'events'), { recursive: true });
process.env.TASKDESK_DATA = data;
process.env.HOME = dir;
process.env.TASKDESK_MODE = 'server';
process.env.TASKDESK_MOBILE = '0';
process.env.TASKDESK_BROWSER = 'off';
process.env.TASKDESK_RETRO = 'off';
process.env.TASKDESK_CLAUDE = path.join(dir, 'no-claude');
process.env.TASKDESK_PEOPLE_HOME = path.join(dir, 'home');
process.env.TASKDESK_SECURITY_STATUS = path.join(dir, 'no-security.json');
const person = (id: string, name: string, admin: boolean) => ({ id, name, logins: [`${id}@taskdesk.invalid`], linuxUser: `td-${id}`, admin, git: { name, email: `${id}@example.com` }, gateway: { port: 7400 }, accountOrder: [], allowAgentWake: 'no' });
const PEOPLE = path.join(data, 'people.json');
fs.writeFileSync(PEOPLE, JSON.stringify({ people: [person('admin', 'Admin', true), person('kim', 'Kim', false)] }));
fs.chmodSync(PEOPLE, 0o640);

const store = await import('./store.ts');
const { callApi } = await import('./tools.ts');
const { getSettings } = await import('./settings.ts');
const { loadTour } = await import('./onboarding.ts');
const { loadStored } = await import('./setupitems.ts');
const j = await import('./joinhandover.ts');
const ctx = (p: string) => ({ person: p, actor: { kind: 'person' as const, person: p } });
const agent = (p: string, taskId: string) => ({ person: p, actor: { kind: 'agent' as const, taskId, person: p } });
const nameIn = (id: string) => JSON.parse(fs.readFileSync(PEOPLE, 'utf8')).people.find((p: { id: string }) => p.id === id);

test('Bug B: the tour\'s first step renames the person in people.json, /api/me follows at once', async () => {
  const before = await callApi(ctx('admin'), 'GET', '/api/me');
  assert.equal((before.body as { name: string }).name, 'Admin');
  const r = await callApi(ctx('admin'), 'POST', '/api/onboarding', { step: 'hello', action: 'done', value: 'Sina' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(nameIn('admin').name, 'Sina');
  assert.equal(nameIn('admin').git.name, 'Sina', 'a git name that was the old name follows');
  assert.equal(fs.statSync(PEOPLE).mode & 0o777, 0o640, 'the file keeps its mode');
  assert.equal(((await callApi(ctx('admin'), 'GET', '/api/me')).body as { name: string }).name, 'Sina');
  assert.equal(getSettings('admin').name, 'Sina');
  assert.equal(nameIn('kim').name, 'Kim', 'other people stay');
});

test('Bug B: Settings › name works for a person who is not an admin too; a bad name is refused', async () => {
  const r = await callApi(ctx('kim'), 'POST', '/api/settings', { name: 'Kimberly' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(nameIn('kim').name, 'Kimberly');
  assert.equal(((await callApi(ctx('kim'), 'GET', '/api/me')).body as { name: string }).name, 'Kimberly');
  assert.equal((await callApi(ctx('kim'), 'POST', '/api/settings', { name: 'two\nlines' })).status, 400);
  assert.equal(nameIn('kim').name, 'Kimberly');
});

const bundle = (over: Record<string, unknown> = {}) => ({
  v: 1,
  id: 'move-0000001',
  from: 'sinas-laptop',
  name: 'Sina',
  settings: { language: 'de', routeMode: 'quality', keepAwake: true },
  tour: { marks: { hello: { state: 'done', by: 'person', at: 1, value: 'Sina' }, model: { state: 'done', by: 'person', at: 2 } }, finishedAt: 3, finishedBy: 'person' },
  onboardedAt: 3,
  items: { done: { model: { by: 'person', at: 2 }, place: { by: 'agent', at: 4 } }, skipped: { whatsapp: 5 }, declined: {} },
  task: {
    title: 'Set up Taskdesk',
    events: [
      { kind: 'user', text: 'I want agents for my web shop.' },
      { kind: 'tool', name: 'Bash', input: { command: 'ls /Users/sina' } },
      { kind: 'assistant', text: 'Let us set up your own server.' },
      { kind: 'ask', question: 'Create your server?', options: [{ label: 'Create my server' }] },
    ],
  },
  logins: { claude: 'sina@example.com', github: 'sina-gh' },
  kit: null,
  git: null,
  ...over,
});

test('the server takes the move: tour done, settings and checklist marks, the setup session goes on with its chat', async () => {
  fs.writeFileSync(PEOPLE, JSON.stringify({ people: [person('admin', 'Admin', true), person('kim', 'Kimberly', false)] }));
  (await import('./people.ts')).reloadPeople();
  assert.equal(getSettings('admin').onboardedAt, null, 'a fresh server: its tour has not run');
  const r = await callApi(ctx('admin'), 'POST', '/api/join-handover', { bundle: bundle() });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const res = r.body as { task: string; moved: string[]; signIn: { id: string }[]; failed: string[] };
  assert.ok(res.task);
  assert.deepEqual(res.signIn.map((s) => s.id), ['claude', 'github']);
  assert.deepEqual(res.failed, []);
  // The name, the settings that move (keep awake does not), the tour.
  assert.equal(nameIn('admin').name, 'Sina');
  const s = getSettings('admin') as unknown as Record<string, unknown>;
  assert.equal(s.language, 'de');
  assert.equal(s.routeMode, 'quality');
  assert.notEqual(s.onboardedAt, null, 'the tour counts as done: it does not start again');
  const tour = loadTour('admin');
  assert.ok(tour.finishedAt);
  assert.equal(tour.marks.model?.note, 'on your computer');
  assert.equal(tour.marks.hello?.note, undefined, 'the server\'s own mark stays');
  assert.equal(tour.task, res.task);
  // The checklist: the computer's marks, not the place item (that is the server itself).
  const st = loadStored('admin');
  assert.ok(st.done.model);
  assert.equal(st.done.place, undefined);
  assert.equal(st.skipped.whatsapp, 5);
  assert.equal(st.task, res.task);
  // The setup session: the chat so far (no tool calls), then the note that says where it is, as the first line.
  const t = store.getTask(res.task)!;
  assert.equal(t.owner, 'admin');
  const evs = store.getEvents(res.task);
  const users = evs.filter((e) => e.kind === 'user').map((e) => (e as { text: string }).text);
  assert.equal(users[0], 'I want agents for my web shop.');
  assert.ok(evs.some((e) => e.kind === 'assistant' && e.text === 'Let us set up your own server.'));
  assert.ok(evs.some((e) => e.kind === 'ask' && e.answered));
  assert.ok(!JSON.stringify(evs).includes('/Users/sina'), 'tool calls of the computer stay there');
  const note = users.find((u) => u.startsWith('Moved from sinas-laptop'));
  assert.ok(note, 'the moved session says where it is');
  assert.match(note!, /never start it again/);
  assert.match(note!, /Claude \(sina@example\.com\)/);
  assert.match(note!, /taskdesk github login/);
  // The same bundle again: the first answer, nothing twice.
  const again = await callApi(ctx('admin'), 'POST', '/api/join-handover', { bundle: bundle() });
  assert.deepEqual(again.body, r.body);
  assert.equal(store.listTasks().filter((x) => x.title === t.title).length, 1);
  assert.deepEqual((await callApi(ctx('admin'), 'GET', '/api/join-handover')).body && ((await callApi(ctx('admin'), 'GET', '/api/join-handover')).body as { result: unknown }).result, r.body);
});

test('only the person\'s own app moves a setup: agents get 403, a broken bundle 400, the bundle route is the computer\'s', async () => {
  assert.equal((await callApi(agent('admin', 'x1'), 'POST', '/api/join-handover', { bundle: bundle({ id: 'move-0000002' }) })).status, 403);
  assert.equal((await callApi(ctx('admin'), 'POST', '/api/join-handover', { bundle: { v: 9 } })).status, 400);
  assert.equal((await callApi(ctx('admin'), 'POST', '/api/join-handover', { bundle: bundle({ id: 'x' }) })).status, 400);
  assert.equal((await callApi(ctx('admin'), 'GET', '/api/join-handover/bundle')).status, 404);
});

test('a server set up before keeps its own name and tour; the chat still moves', async () => {
  const r = await callApi(ctx('kim'), 'POST', '/api/onboarding', { action: 'finish', then: 'none' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const before = getSettings('kim').onboardedAt;
  assert.notEqual(before, null);
  const m = await callApi(ctx('kim'), 'POST', '/api/join-handover', { bundle: bundle({ id: 'move-kim-0001', name: 'Someone' }) });
  assert.equal(m.status, 200, JSON.stringify(m.body));
  assert.equal(nameIn('kim').name, 'Kimberly');
  assert.equal(getSettings('kim').onboardedAt, before);
  assert.ok((m.body as { task: string }).task);
});

test('pure: events, settings, items, the note', () => {
  const many = [{ kind: 'user', text: 'goal' }, ...Array.from({ length: 500 }, (_, i) => ({ kind: 'assistant', text: `a${i}` }))] as never;
  const ev = j.movedEvents(many);
  assert.equal(ev.length, 400);
  assert.deepEqual(ev[0], { kind: 'user', text: 'goal' });
  assert.equal((ev.at(-1) as { text: string }).text, 'a499');
  assert.deepEqual(j.movedSettings({ language: 'en', keepAwake: true, defaultModel: 'x' }), { language: 'en' });
  const b = j.checkBundle(bundle());
  assert.ok(typeof b !== 'string');
  assert.equal(j.kitImport(b as never), null);
  const note = j.movedNote({ name: 'Sina Example', from: 'laptop', result: { moved: ['your name (Sina)'], signIn: [{ id: 'claude', account: null }], failed: [] }, claudeReady: true, githubReady: false, security: true });
  assert.match(note.split('\n')[0], /^Moved from laptop to this server/);
  assert.doesNotMatch(note, /⇧A › Add account/, 'Claude is ready here: no sign-in line');
  assert.match(note, /POST \/api\/server-security/);
});

test('connectors, memory and CLAUDE.md go through the kit as the person; its report becomes the lines', async () => {
  const { setKitRunner } = await import('./computerimport.ts');
  const seen: { person: string | null; args: string[]; stdin: string }[] = [];
  setKitRunner(async (p, args, stdin) => {
    seen.push({ person: p, args, stdin });
    return { parts: { connectors: { state: 'done', detail: '2 connectors, 1 key' }, memory: { state: 'failed', detail: 'too big' } } };
  });
  try {
    const kit = { v: 1, connectors: { list: [{ name: 'linear' }], keys: { LINEAR_KEY: 'sk-secret-value' } }, memory: { files: [] } };
    const r = await callApi(ctx('admin'), 'POST', '/api/join-handover', { bundle: bundle({ id: 'move-kit-00001', task: null, kit, git: { name: 'Sina E', email: 's@example.com' } }) });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(seen.length, 1);
    assert.equal(seen[0].person, 'admin');
    assert.deepEqual(seen[0].args, ['_import-from-computer']);
    const input = JSON.parse(seen[0].stdin);
    assert.equal(input.connectors.keys.LINEAR_KEY, 'sk-secret-value', 'the keys reach the kit (the key store), nothing else');
    assert.deepEqual(input.git, { name: 'Sina E', email: 's@example.com' });
    const body = r.body as { task: string | null; moved: string[]; failed: string[] };
    assert.equal(body.task, null);
    assert.ok(body.moved.includes('connectors and their keys (2 connectors, 1 key)'));
    assert.deepEqual(body.failed, ['memory: too big']);
    // Never stored or answered: the result file and the answer hold no key.
    assert.ok(!JSON.stringify(body).includes('sk-secret-value'));
    assert.ok(!fs.readFileSync(path.join(data, 'people', 'admin', 'join-handover.json'), 'utf8').includes('sk-secret-value'));
  } finally {
    setKitRunner(null);
  }
});

test('pure: Taskdesk\'s own cards (a bug report offer) stay on the computer', () => {
  const ev = j.movedEvents([{ kind: 'user', text: 'hi' }, { kind: 'ask', question: 'Report this error to the Taskdesk team?', options: [], proposal: { kind: 'bug', report: 'br_1' } }, { kind: 'ask', question: 'Create your server?', options: [] }] as never);
  assert.deepEqual(ev.map((e) => e.kind), ['user', 'ask']);
});
