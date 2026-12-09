// The computer's side of the move at the join (routes/joinhandover.ts): the local service of the desktop app hands
// over what the person set up here. Single-user (no people.json), not server mode.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-joinhandover-mac-'));
const data = path.join(dir, 'data');
fs.mkdirSync(path.join(data, 'events'), { recursive: true });
process.env.TASKDESK_DATA = data;
process.env.HOME = dir;
process.env.TASKDESK_MOBILE = '0';
process.env.TASKDESK_CLAUDE = path.join(dir, 'no-claude');
delete process.env.TASKDESK_MODE;

const store = await import('./store.ts');
const { callApi } = await import('./tools.ts');
const { saveSettings } = await import('./settings.ts');
const { saveStored, loadStored } = await import('./setupitems.ts');
const { setKitRunner } = await import('./computerimport.ts');
const { checkBundle } = await import('./joinhandover.ts');
const me = { person: null, actor: { kind: 'system' as const } };
const callHeaders = (ctx: typeof me, p: string, h: Record<string, string>) => callApi(ctx, 'GET', p, undefined, h);

test('the bundle: name, settings, the setup session\'s chat, the kit\'s export; agents get 403', async () => {
  setKitRunner(async (_p, args) => (args[0] === '_export-bundle' ? { v: 1, connectors: { keys: { K: 'v' } } } : null));
  saveSettings({ name: 'Sina', onboardedAt: 5, language: 'de' } as never);
  const t = store.createTask({ prompt: 'Set me up', cwd: dir, model: 'opus' });
  store.addEvent(t.id, { kind: 'assistant', text: 'Hi Sina' });
  saveStored(null, { ...loadStored(null), task: t.id, done: { model: { by: 'person', at: 1 } } });
  // Without the desktop app's one-time key: no bundle (any local program reaches this service).
  assert.equal((await callApi(me, 'GET', '/api/join-handover/bundle')).status, 403);
  const { armHandover } = await import('../electron/joinhandover.cjs' as string);
  const key = armHandover(data) as string;
  assert.equal(fs.statSync(path.join(data, 'join-handover.key')).mode & 0o777, 0o600);
  assert.equal((await callHeaders(me, '/api/join-handover/bundle', { 'x-taskdesk-handover': 'x'.repeat(key.length) })).status, 403, 'a wrong key');
  assert.ok(!fs.existsSync(path.join(data, 'join-handover.key')), 'a wrong try uses the key up');
  const key2 = armHandover(data) as string;
  const r = await callHeaders(me, '/api/join-handover/bundle', { 'x-taskdesk-handover': key2 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await callHeaders(me, '/api/join-handover/bundle', { 'x-taskdesk-handover': key2 })).status, 403, 'once only');
  const key3 = armHandover(data) as string;
  const old = new Date(Date.now() - 3 * 60_000);
  fs.utimesSync(path.join(data, 'join-handover.key'), old, old);
  assert.equal((await callHeaders(me, '/api/join-handover/bundle', { 'x-taskdesk-handover': key3 })).status, 403, 'older than 2 minutes');
  const b = r.body as Record<string, any>;
  assert.equal(b.v, 1);
  assert.equal(b.name, 'Sina');
  assert.equal(b.settings.language, 'de');
  assert.equal(b.onboardedAt, 5);
  assert.ok(b.items.done.model);
  assert.ok(b.task.events.some((e: { kind: string; text?: string }) => e.kind === 'assistant' && e.text === 'Hi Sina'));
  assert.deepEqual(b.kit, { v: 1, connectors: { keys: { K: 'v' } } });
  assert.deepEqual(b.claudeTokens, [], 'no setup-token accounts added in the app here');
  assert.ok(typeof checkBundle(b) !== 'string', 'the server takes what the computer sends');
  const agent = { person: null, actor: { kind: 'agent' as const, taskId: t.id, person: null as unknown as string } };
  assert.equal((await callApi(agent, 'GET', '/api/join-handover/bundle')).status, 403);
  assert.equal((await callApi(me, 'POST', '/api/join-handover', { bundle: b })).status, 404, 'the computer does not take a move');
  // Done: remembered, and the setup session here says where it goes on.
  assert.equal((await callApi(me, 'POST', '/api/join-handover/done', { server: 'box.example', task: 'abc123' })).status, 200);
  assert.equal(JSON.parse(fs.readFileSync(path.join(data, 'join-handover.json'), 'utf8')).task, 'abc123');
  assert.ok(store.getEvents(t.id).some((e) => e.kind === 'activity' && /Moved to your server \(box\.example\)/.test((e as { text: string }).text)));
  setKitRunner(null);
});
