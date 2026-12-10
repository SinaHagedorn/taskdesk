// New mail in the Inbox (routes/inbox.ts `compose`, docs/inbox.md "New mail"): POST /api/inbox/compose sends a new
// Gmail thread in code (a fake Gmail here) and reads it into the Inbox at once; only the person's own click sends
// (agents 403); GET /api/inbox/contacts gives the people of the synced mail.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-inboxcompose-'));
fs.mkdirSync(path.join(dir, 'data', 'events'), { recursive: true });
process.env.TASKDESK_DATA = path.join(dir, 'data');
process.env.HOME = dir;
process.env.TASKDESK_KIT_HOME = path.join(dir, 'kit');
process.env.XDG_CACHE_HOME = path.join(dir, 'cache');
process.env.TASKDESK_MOBILE = '0';
process.env.TASKDESK_INBOX_SYNC = 'off';
process.env.TASKDESK_CLAUDE = path.join(dir, 'no-claude');
fs.mkdirSync(path.join(dir, 'kit', 'google'), { recursive: true });
fs.writeFileSync(path.join(dir, 'kit', 'connectors.json'), JSON.stringify({ connectors: { 'google-demo': { recipe: 'google', type: 'stdio', email: 'me@example.com', env: { USER_GOOGLE_EMAIL: 'me@example.com', WORKSPACE_MCP_CREDENTIALS_DIR: '${TASKDESK_KIT_HOME}/google' } } } }));
fs.writeFileSync(path.join(dir, 'kit', 'google', 'me@example.com.json'), JSON.stringify({ token: 'ya29.fake', expiry: '2999-01-01T00:00:00Z', refresh_token: 'r', client_id: 'c', token_uri: 'https://oauth2.googleapis.com/token' }));

const enc = (t: string) => Buffer.from(t).toString('base64').replace(/\+/g, '-').replace(/\//g, '_');
const sent: { raw: string; threadId?: string }[] = [];
let down = false;
const real = globalThis.fetch;
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const u = new URL(String(input instanceof Request ? input.url : input));
  if (u.hostname !== 'gmail.googleapis.com') return real(input, init);
  const ok = (j: unknown) => new Response(JSON.stringify(j), { status: 200 });
  if (u.pathname.endsWith('/profile')) return ok({ emailAddress: 'me@example.com', historyId: '1' });
  if (u.pathname.endsWith('/messages/send')) {
    sent.push(JSON.parse(String(init?.body)));
    if (down) return new Response('bad gateway', { status: 502 });
    return ok({ id: 'm-new', threadId: 't-new' });
  }
  if (u.pathname.endsWith('/threads/t-new'))
    return ok({ id: 't-new', messages: [{ id: 'm-new', labelIds: ['SENT'], internalDate: String(Date.now()), payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: 'Me <me@example.com>' }, { name: 'To', value: 'Jane <jane@example.com>' }, { name: 'Subject', value: 'Lunch' }], body: { data: enc('Lunch on Friday?') } } }] });
  return new Response('{}', { status: 404 });
}) as typeof fetch;

const { callApi } = await import('./tools.ts');
const { LOCAL_CTX } = await import('./ctx.ts');
const { listTasks } = await import('./store.ts');
const api = async (method: 'GET' | 'POST', p: string, body?: Record<string, unknown>, ctx: typeof LOCAL_CTX = LOCAL_CTX) => (await callApi(ctx, method, p, body)) as { status: number; body: any };

test('compose: the person sends a new mail in code, it shows in the Inbox at once; agents get 403; contacts from synced mail', async () => {
  await api('POST', '/api/inbox/auto', { on: false });
  const src = (await api('POST', '/api/inbox/sources', { channel: 'email', account: 'me@example.com', connector: 'google-demo' })).body.source;
  const slack = (await api('POST', '/api/inbox/sources', { channel: 'slack', account: 'acme' })).body.source;
  await api('POST', '/api/inbox/threads', { source: src.id, ext: 'old1', subject: 'Hello', messages: [{ id: 'a', from: 'Bob', addr: 'bob@example.com', at: 1, text: 'hi', to: 'me@example.com, Carla <carla@example.com>' }, { id: 'b', from: 'Me', fromMe: true, at: 2, text: 'hey', to: 'Bob Stone <bob@example.com>' }] });

  // Agents never send a new mail, also not through a task's api tool.
  const agent = await api('POST', '/api/inbox/compose', { source: src.id, to: 'jane@example.com', subject: 'x', text: 'x' }, { ...LOCAL_CTX, via: 'agent-task' });
  assert.equal(agent.status, 403);
  assert.equal(sent.length, 0);

  const tasks = listTasks().length;
  const r = await api('POST', '/api/inbox/compose', { source: src.id, to: 'Jane <jane@example.com>', cc: '', bcc: 'boss@example.com', subject: 'Lunch\nBcc: x@example.com', text: 'Lunch on Friday?' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(sent.length, 1);
  assert.equal(sent[0].threadId, undefined, 'a new thread');
  const mime = Buffer.from(sent[0].raw, 'base64url').toString('utf8');
  assert.match(mime, /^To: Jane <jane@example\.com>\r\nBcc: boss@example\.com\r\nSubject: Lunch Bcc: x@example\.com\r\n/);
  assert.deepEqual([r.body.thread.ext, r.body.thread.state, r.body.thread.unread], ['t-new', 'done', false]);
  assert.equal(listTasks().length, tasks, 'no session starts for it');
  assert.ok((await api('GET', '/api/inbox')).body.threads.some((t: any) => t.ext === 't-new'));

  // Refused before Gmail is asked: a bad address, no channel, a channel that is not Gmail.
  assert.match((await api('POST', '/api/inbox/compose', { source: src.id, to: 'jane', text: 'x' })).body.error, /not a mail address/);
  assert.equal((await api('POST', '/api/inbox/compose', { source: 'nope', to: 'jane@example.com', text: 'x' })).status, 404);
  assert.equal((await api('POST', '/api/inbox/compose', { source: slack.id, to: 'jane@example.com', text: 'x' })).status, 400);
  assert.equal(sent.length, 1);

  // Contacts: whom the person wrote to first (their own mail counts more), never the person.
  const c = (await api('GET', '/api/inbox/contacts')).body.contacts as { name: string; email: string }[];
  assert.deepEqual(c.map((x) => x.email).slice(0, 3), ['bob@example.com', 'jane@example.com', 'carla@example.com']);
  assert.equal(c[0].name, 'Bob Stone');
  assert.ok(!c.some((x) => x.email === 'me@example.com'));

  // One send per attempt key: a repeat (double click, retry after a lost answer) gets the first answer, no second mail.
  const n = sent.length;
  const k1 = await api('POST', '/api/inbox/compose', { key: 'attempt-0001', source: src.id, to: 'jane@example.com', text: 'once' });
  const k2 = await api('POST', '/api/inbox/compose', { key: 'attempt-0001', source: src.id, to: 'jane@example.com', text: 'once' });
  assert.deepEqual([k1.status, k2.status, sent.length], [200, 200, n + 1]);
  // A send that may have left: 502 + unsure, and the same key never sends again.
  down = true;
  const u = await api('POST', '/api/inbox/compose', { key: 'attempt-0002', source: src.id, to: 'jane@example.com', text: 'maybe' });
  assert.deepEqual([u.status, u.body.unsure], [502, true]);
  assert.match(u.body.error, /^Not sure it went out/);
  assert.equal((await api('POST', '/api/inbox/compose', { key: 'attempt-0002', source: src.id, to: 'jane@example.com', text: 'maybe' })).status, 502);
  assert.equal(sent.length, n + 2);
  down = false;
  // Too long is refused, never cut (a cut address could be someone else's).
  const before = sent.length;
  assert.match((await api('POST', '/api/inbox/compose', { source: src.id, to: 'a@example.com,' + 'b'.repeat(4000) + '@example.com', text: 'x' })).body.error, /Too many recipients/);
  assert.match((await api('POST', '/api/inbox/compose', { source: src.id, to: 'a@example.com', text: 'x'.repeat(50_001) })).body.error, /too long/);
  assert.match((await api('POST', '/api/inbox/compose', { source: src.id, to: 'a(b@example.com', text: 'x' })).body.error, /not a mail address/);
  assert.equal(sent.length, before);
});
