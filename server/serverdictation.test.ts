// "Install local dictation" from the app (serverdictation.ts, /api/server-dictation in routes/update.ts): the service
// only leaves the word `install` for root and reads root's status file; only an admin's own click asks root.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-dictation-'));
const data = path.join(dir, 'data');
fs.mkdirSync(path.join(data, 'events'), { recursive: true });
process.env.TASKDESK_DATA = data;
process.env.HOME = dir;
process.env.TASKDESK_MODE = 'server';
process.env.TASKDESK_MOBILE = '0';
process.env.TASKDESK_BROWSER = 'off';
process.env.TASKDESK_RETRO = 'off';
process.env.TASKDESK_CLAUDE = path.join(dir, 'no-claude');
const STATE = path.join(dir, 'state');
const STATUS = path.join(STATE, 'status.json');
process.env.TASKDESK_DICTATION_STATUS = STATUS;
const person = (id: string, admin: boolean) => ({ id, name: id, logins: [`${id}@example.com`], linuxUser: `td-${id}`, admin, git: { name: id, email: `${id}@example.com` }, gateway: { port: 7400 }, accountOrder: [], allowAgentWake: 'no' });
fs.writeFileSync(path.join(data, 'people.json'), JSON.stringify({ people: [person('ann', true), person('bob', false)] }));

const s = await import('./serverdictation.ts');
const { callApi } = await import('./tools.ts');
const ctx = (p: string) => ({ person: p, actor: { kind: 'person' as const, person: p } });
const REQ = path.join(data, 'dictation', 'request');

test('parseDictation: no file or odd values give nothing; seconds become ms; long messages are cut', () => {
  assert.deepEqual(s.parseDictation(null), {});
  assert.deepEqual(s.parseDictation('not json'), {});
  assert.deepEqual(s.parseDictation('null'), {});
  assert.deepEqual(s.parseDictation(JSON.stringify({ state: 'rm -rf /', message: 7, at: -1 })), {});
  const p = s.parseDictation(JSON.stringify({ state: 'failed', message: 'x'.repeat(900), at: 1700000000 }));
  assert.equal(p.state, 'failed');
  assert.equal(p.message?.length, 400);
  assert.equal(p.at, 1700000000000);
});

test('dictationRequest: only install', () => {
  assert.equal(s.dictationRequest({ action: 'install' }), 'install');
  assert.notEqual(s.dictationRequest({ action: 'install; rm -rf /' }), 'install');
  assert.notEqual(s.dictationRequest({}), 'install');
});

test('requestDictation: one word, no temp file left; serverDictation shows it as pending', () => {
  const d = path.join(dir, 'req-test');
  s.requestDictation(d);
  assert.equal(fs.readFileSync(path.join(d, 'request'), 'utf8'), 'install\n');
  assert.deepEqual(fs.readdirSync(d), ['request']);
  assert.equal(s.serverDictation(d, STATUS, STATE).pending, true);
  fs.writeFileSync(path.join(d, 'request'), 'other\n');
  assert.equal(s.serverDictation(d, STATUS, STATE).pending, undefined);
});

test('the route: admins only, never without the root side; an agent only puts a card up', async () => {
  const get = await callApi(ctx('ann'), 'GET', '/api/server-dictation');
  assert.equal(get.status, 200);
  assert.equal((get.body as { installed: boolean }).installed, false);
  assert.equal((get.body as { admin: boolean }).admin, true);
  assert.equal((get.body as { local: boolean }).local, false, 'no whisper-server and model in this test home');
  assert.equal((await callApi(ctx('ann'), 'POST', '/api/server-dictation', { action: 'install' })).status, 409, 'not installed: nothing to start it');
  fs.mkdirSync(STATE, { recursive: true });
  fs.writeFileSync(STATUS, JSON.stringify({ state: 'failed', message: 'Under 2 GB free disk', at: 1700000000 }));
  assert.equal(((await callApi(ctx('bob'), 'GET', '/api/server-dictation')).body as { admin: boolean }).admin, false);
  assert.equal((await callApi(ctx('bob'), 'POST', '/api/server-dictation', { action: 'install' })).status, 403);
  assert.ok(!fs.existsSync(REQ));
  assert.equal((await callApi(ctx('ann'), 'POST', '/api/server-dictation', { action: 'nuke' })).status, 400);
  assert.ok(!fs.existsSync(REQ));

  // An admin's agent: a card, never a request to root by itself (and only one card at a time).
  const store = await import('./store.ts');
  const t = store.createTask({ prompt: 'Set up', cwd: dir, model: 'opus', owner: 'ann' } as never);
  const agent = { person: 'ann', actor: { kind: 'agent' as const, taskId: t.id, person: 'ann' } };
  const r = await callApi(agent, 'POST', '/api/server-dictation', { action: 'install' });
  assert.equal(r.status, 202, JSON.stringify(r.body));
  assert.ok(!fs.existsSync(REQ), 'nothing asked of root yet');
  assert.match((((await callApi(agent, 'POST', '/api/server-dictation', { action: 'install' })).body) as { note: string }).note, /still open/);
  // A non-admin's agent gets nothing.
  const bobTask = store.createTask({ prompt: 'x', cwd: dir, model: 'opus', owner: 'bob' } as never);
  assert.equal((await callApi({ person: 'bob', actor: { kind: 'agent' as const, taskId: bobTask.id, person: 'bob' } }, 'POST', '/api/server-dictation', { action: 'install' })).status, 403);
  const card = store.getEvents(t.id).find((e) => e.kind === 'ask' && (e as { proposal?: { kind: string } }).proposal?.kind === 'dictation') as { id: string };
  assert.ok(card);
  // The agent cannot answer its own card; the admin's click asks root.
  assert.equal((await callApi(agent, 'POST', `/api/tasks/${t.id}/reply`, { text: 'dictation-yes', askId: card.id })).status, 403);
  assert.ok(!fs.existsSync(REQ));
  const yes = await callApi(ctx('ann'), 'POST', `/api/tasks/${t.id}/reply`, { text: 'dictation-yes', askId: card.id });
  assert.equal(yes.status, 200, JSON.stringify(yes.body));
  assert.equal(fs.readFileSync(REQ, 'utf8'), 'install\n');
  fs.rmSync(REQ);

  // The admin themselves asks directly.
  const own = await callApi(ctx('ann'), 'POST', '/api/server-dictation', { action: 'install' });
  assert.equal(own.status, 200, JSON.stringify(own.body));
  assert.equal(fs.readFileSync(REQ, 'utf8'), 'install\n');
  assert.equal((own.body as { pending: boolean }).pending, true);
  assert.equal((own.body as { state: string }).state, 'failed');
});

test('a card answered yes before the root side is set up stays open (409), nothing asked of root', async () => {
  const store = await import('./store.ts');
  fs.rmSync(STATE, { recursive: true, force: true });
  fs.rmSync(REQ, { force: true });
  const t = store.createTask({ prompt: 'Mic', cwd: dir, model: 'opus', owner: 'ann' } as never);
  const agent = { person: 'ann', actor: { kind: 'agent' as const, taskId: t.id, person: 'ann' } };
  assert.equal((await callApi(agent, 'POST', '/api/server-dictation', { action: 'install' })).status, 202);
  const card = store.getEvents(t.id).find((e) => e.kind === 'ask' && (e as { proposal?: { kind: string } }).proposal?.kind === 'dictation') as { id: string; answered?: boolean };
  const yes = await callApi(ctx('ann'), 'POST', `/api/tasks/${t.id}/reply`, { text: 'dictation-yes', askId: card.id });
  assert.equal(yes.status, 409, JSON.stringify(yes.body));
  assert.ok(!fs.existsSync(REQ));
  const after = store.getEvents(t.id).find((e) => e.id === card.id) as { answered?: boolean };
  assert.ok(!after.answered, 'the card stays open');
});
