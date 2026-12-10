// Server first, then the person's computer, end to end in one process: a paired computer over the real channel
// (macagent.ts ↔ macchannel.ts, as in macplace.test.ts), the runner's placement before a turn. A busy server sends a
// person's turn to the computer; with the computer offline it waits ("Waiting for room"), takes later messages along,
// and starts when the computer connects; Start now starts it on the server; Off and a server with room change nothing.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-placeflow-'));
const data = path.join(dir, 'data');
fs.mkdirSync(path.join(data, 'events'), { recursive: true });
process.env.TASKDESK_DATA = data;
process.env.HOME = dir;
process.env.TASKDESK_MODE = 'server';
process.env.TASKDESK_MOBILE = '0';
process.env.TASKDESK_CLAUDE = path.join(dir, 'no-claude');
process.env.TASKDESK_PEOPLE_HOME = path.join(dir, 'homes');
process.env.TASKDESK_MAC_FAILOVER = '0';
process.env.SHELL = '/bin/sh';
fs.writeFileSync(
  path.join(data, 'people.json'),
  JSON.stringify({ people: [{ id: 'ann', name: 'Ann', logins: ['ann@example.com'], linuxUser: 'td-ann', admin: true, git: { name: 'ann', email: 'ann@example.com' }, gateway: { port: 7400 }, accountOrder: [], allowAgentWake: 'no' }] }),
);
// The computer's `claude`: ends at once (the turn there fails; only where it ran matters here).
fs.mkdirSync(path.join(dir, '.local', 'bin'), { recursive: true });
fs.writeFileSync(path.join(dir, '.local', 'bin', 'claude'), '#!/bin/sh\nexit 3\n', { mode: 0o755 });
const sock = path.join(dir, 'serve.sock');
process.env.TASKDESK_MAC_CHANNEL_URL = `ws+unix://${sock}:`;

const mc = await import('./macchannel.ts');
const agent = await import('./macagent.ts');
await import('./macplace.ts');
const store = await import('./store.ts');
const runner = await import('./runner.ts');
const placement = await import('./placement.ts');
const { asPerson, saveSettings } = await import('./settings.ts');

mc.setWhois(async () => ({ node: { id: 'nMac', name: 'anns-mac' }, os: 'macOS', login: 'ann@example.com' }));
const { markSocketConn } = await import('./routes/router.ts');
const server = http.createServer((_q, r) => r.end());
server.on('connection', markSocketConn);
server.on('upgrade', (req, socket, head) => {
  req.headers['x-forwarded-for'] = '100.64.0.201';
  void mc.handleMacUpgrade(req, socket, head, { person: 'ann', actor: { kind: 'person', person: 'ann' } });
});
await new Promise<void>((r) => server.listen(sock, r));
after(() => {
  agent.stopMacAgent();
  server.close();
});

const until = async (fn: () => boolean, what: string, ms = 10_000) => {
  const end = Date.now() + ms;
  while (!fn()) {
    if (Date.now() > end) throw new Error(`timed out: ${what}`);
    await new Promise((r) => setTimeout(r, 25));
  }
};

// The server's load and the folder, as the runner reads them.
let busy = true;
placement.placementDeps.load = () => ({ cpus: 8, cpuPct5: busy ? 95 : 10, memAvailableMb: 16_000, memTotalMb: 32_000, psiFull60: 0 });
placement.placementDeps.folder = async () => ({ git: true, origin: true, changed: 0, ahead: 0, upstream: true });
placement.LIMITS.macMemMb = 0; // the test machine's load must not decide
placement.LIMITS.macMemPct = 101;
placement.LIMITS.macCpuPct = 101;
const cwd = path.join(dir, 'homes', 'td-ann', 'repo');
fs.mkdirSync(cwd, { recursive: true });
const newTask = (prompt = 'Fix the failing unit test') => store.createTask({ prompt, cwd, model: 'claude-sonnet-4-5', owner: 'ann', createdBy: { kind: 'person', person: 'ann' } } as Parameters<typeof store.createTask>[0]);
const say = (id: string, text: string) => asPerson('ann', () => runner.send(id, text, 'continue', 'person', undefined, { person: 'ann' }));
const texts = (id: string) => store.getEvents(id).map((e) => ('text' in e ? String(e.text) : ''));

test('pair the computer', async () => {
  agent.startMacAgent();
  await until(() => agent.macAgentStatus().state === 'waiting-for-ok', 'pending');
  mc.answerPairing('ann', true);
  await until(() => mc.macCanSpawn('ann'), 'connected with spawn');
});

test('Off (the default): a busy server keeps the task', async () => {
  const t = newTask();
  void say(t.id, t.prompt);
  await until(() => texts(t.id).length > 1, 'turn started');
  assert.equal(store.getTask(t.id)?.place, undefined);
  assert.equal(store.getTask(t.id)?.placeWait ?? null, null);
  runner.stop(t.id);
});

test('When the server is busy: the turn goes to the computer, with an activity row and a note', async () => {
  asPerson('ann', () => saveSettings({ useMac: 'busy' }));
  const t = newTask();
  void say(t.id, t.prompt);
  await until(() => store.getTask(t.id)?.place === 'my-mac', 'moved to the computer');
  assert.ok(store.getEvents(t.id).some((e) => e.kind === 'activity' && /Moved to .*CPU was 95 %/.test(e.text)));
  assert.ok(texts(t.id).some((x) => /This task runs on your computer/.test(x)));
  runner.stop(t.id);
});

test('a message while the placement is decided goes along with that turn, never a second turn', async () => {
  const folder = placement.placementDeps.folder;
  const waiting: (() => void)[] = [];
  placement.placementDeps.folder = (p, c) => new Promise((r) => waiting.push(() => r(folder(p, c))));
  const t = newTask();
  void say(t.id, t.prompt);
  await new Promise((r) => setTimeout(r, 50));
  void say(t.id, 'and also the lint');
  await new Promise((r) => setTimeout(r, 50));
  for (const go of waiting) go();
  await until(() => store.getTask(t.id)?.place === 'my-mac', 'moved to the computer');
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(store.getEvents(t.id).filter((e) => e.kind === 'activity' && /^Moved to /.test(e.text)).length, 1, 'one move, one turn');
  placement.placementDeps.folder = folder;
  runner.stop(t.id);
});

test('the computer cannot get the folder (its git login fails): the turn stays on the server with a note', async () => {
  const macFolder = placement.placementDeps.macFolder;
  placement.placementDeps.macFolder = async () => {
    throw new Error('Could not clone https://github.com/acme/app.git on the Mac: remote: Invalid username or token.');
  };
  try {
    const t = newTask();
    void say(t.id, t.prompt);
    await until(() => texts(t.id).some((x) => /could not take this task .*so it goes on on /.test(x)), 'the note');
    await until(() => store.getTask(t.id)?.busy === true || store.getTask(t.id)?.status !== 'working', 'turn started');
    assert.equal(store.getTask(t.id)?.place, undefined, 'still on the server');
    assert.ok(texts(t.id).some((x) => /Invalid username or token/.test(x)), 'the reason is shown');
    assert.equal(store.getEvents(t.id).filter((e) => e.kind === 'activity' && /^Moved to /.test(e.text)).length, 0);
    runner.stop(t.id);
  } finally {
    placement.placementDeps.macFolder = macFolder;
  }
});

test('a server with room keeps it; a task that needs the server stays', async () => {
  busy = false;
  const a = newTask();
  void say(a.id, a.prompt);
  await until(() => texts(a.id).length > 1, 'turn started');
  assert.equal(store.getTask(a.id)?.place, undefined);
  runner.stop(a.id);
  busy = true;
  const b = newTask('Sign in to the dashboard and download the invoices');
  void say(b.id, b.prompt);
  await until(() => texts(b.id).length > 1, 'turn started');
  assert.equal(store.getTask(b.id)?.place, undefined);
  runner.stop(b.id);
});

test('computer offline: the task waits, later messages go along, it starts there when the computer connects', async () => {
  agent.stopMacAgent();
  await until(() => !mc.macConnected('ann'), 'offline');
  const t = newTask();
  await say(t.id, t.prompt);
  const w = store.getTask(t.id)!;
  assert.ok(w.placeWait, 'waiting for room');
  assert.match(w.placeWait!.reason, /busy over the last 5 minutes, and your computer is offline/);
  assert.equal(w.status, 'working');
  assert.equal(w.busy, false, 'no session');
  assert.ok(texts(t.id).some((x) => x.startsWith('Waiting for room:')));
  await say(t.id, 'and also the lint');
  assert.match(store.getTask(t.id)!.placeWait!.text, /Fix the failing unit test\n\nand also the lint/);
  assert.equal(texts(t.id).filter((x) => x.startsWith('Waiting for room:')).length, 1, 'one note');
  assert.equal(runner.neverStarted(store.getTask(t.id)!), false, 'a restart does not start it by itself');
  agent.startMacAgent();
  await until(() => mc.macConnected('ann'), 'back');
  await runner.retryPlaceWaits();
  await until(() => store.getTask(t.id)?.place === 'my-mac', 'started on the computer');
  assert.equal(store.getTask(t.id)?.placeWait ?? null, null);
  runner.stop(t.id);
});

test('Start now starts a waiting task on the server; Stop drops the wait', async () => {
  agent.stopMacAgent();
  await until(() => !mc.macConnected('ann'), 'offline');
  const a = newTask();
  await say(a.id, a.prompt);
  assert.ok(store.getTask(a.id)?.placeWait);
  assert.equal(runner.startHeld(a.id, null, 'Started now on this server.'), true);
  assert.equal(store.getTask(a.id)?.placeWait ?? null, null);
  assert.equal(store.getTask(a.id)?.place, undefined);
  assert.ok(texts(a.id).includes('Started now on this server.'));
  runner.stop(a.id);
  const b = newTask();
  await say(b.id, b.prompt);
  assert.ok(store.getTask(b.id)?.placeWait);
  runner.stop(b.id);
  assert.equal(store.getTask(b.id)?.placeWait ?? null, null);
});

test('waiting too long: it starts on the server', async () => {
  const t = newTask();
  await say(t.id, t.prompt);
  const pw = store.getTask(t.id)!.placeWait!;
  store.updateTask(t.id, { placeWait: { ...pw, since: Date.now() - 31 * 60_000 } });
  await runner.retryPlaceWaits();
  assert.equal(store.getTask(t.id)?.placeWait ?? null, null);
  assert.equal(store.getTask(t.id)?.place, undefined);
  assert.ok(texts(t.id).some((x) => /Starting on this server: waited 31 min/.test(x)));
  runner.stop(t.id);
});

test('a waiting turn whose computer cannot get the folder starts on the server, not in an error', async () => {
  agent.stopMacAgent();
  await until(() => !mc.macConnected('ann'), 'offline');
  const t = newTask();
  await say(t.id, t.prompt);
  assert.ok(store.getTask(t.id)?.placeWait, 'waiting for room');
  const macFolder = placement.placementDeps.macFolder;
  placement.placementDeps.macFolder = async () => {
    throw new Error('Could not clone https://github.com/acme/app.git on the Mac: remote: Invalid username or token.');
  };
  try {
    agent.startMacAgent();
    await until(() => mc.macConnected('ann'), 'back');
    await runner.retryPlaceWaits();
    assert.equal(store.getTask(t.id)?.placeWait ?? null, null, 'started');
    assert.equal(store.getTask(t.id)?.place, undefined, 'on the server');
    assert.ok(texts(t.id).some((x) => /could not take this task .*Invalid username or token/.test(x)));
    runner.stop(t.id);
  } finally {
    placement.placementDeps.macFolder = macFolder;
  }
});
