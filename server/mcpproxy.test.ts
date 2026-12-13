import { after, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registerEngineServers, dropEngineServers, handleEngineMcp } from './enginemcp.ts';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-list-cache-'));
process.env.TASKDESK_DATA = dir;
process.env.HOME = dir;
const init = { capabilities: { tools: {} }, serverInfo: { name: 'demo', version: '1' } };
const lists = { 'tools/list': { tools: [{ name: 'old' }] } };
fs.writeFileSync(path.join(dir, 'mcp-cache.json'), JSON.stringify({
  expired: { at: Date.now() - 25 * 3600_000, init, lists },
  fresh: { at: Date.now(), init, lists },
  incomplete: { at: Date.now(), init },
}));
const { proxyServer, closeProxies, MacStdioTransport } = await import('./mcpproxy.ts');
after(() => {
  closeProxies();
  fs.rmSync(dir, { recursive: true, force: true });
});

// A local stdio connector with a different catalog from the saved one.
const server = `
  require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
    const { id, method, params } = JSON.parse(line);
    if (id === undefined) return;
    const result = method === 'initialize'
      ? { protocolVersion: params.protocolVersion, ...${JSON.stringify(init)} }
      : { tools: [{ name: 'current' }] };
    console.log(JSON.stringify({ jsonrpc: '2.0', id, result }));
  });
`;

async function list(key: string) {
  const connector = proxyServer(key, { command: process.execPath, args: ['-e', server] }, dir, { cacheKey: key });
  registerEngineServers(key, { demo: connector });
  try {
    const ask = (method: string) => handleEngineMcp(key, 'demo', { id: 1, method });
    const start = await ask('initialize');
    assert.ok(start?.result, start?.error?.message);
    const reply = await ask('tools/list');
    assert.ok(reply?.result, reply?.error?.message);
    return reply.result;
  } finally {
    dropEngineServers(key);
  }
}

test('initializing a connector never renews an expired tool list', async () => {
  assert.deepEqual(await list('expired'), { tools: [{ name: 'current' }] });
});

test('a fresh tool list still serves a new session from cache', async () => {
  assert.deepEqual(await list('fresh'), lists['tools/list']);
});

test('a cache entry missing its lists recovers through the connector', async () => {
  assert.deepEqual(await list('incomplete'), { tools: [{ name: 'current' }] });
});

// A stdio MCP server that holds every tools/call until the file `go` exists, and leaves when stdin ends (writing the file `exited` first).
const SLOW_SERVER = `
const fs = require('fs'), dir = process.argv[1];
const send = (m) => process.stdout.write(JSON.stringify(m) + '\\n');
const hold = (id) => fs.existsSync(dir + '/go') ? send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: 'done' }] } }) : setTimeout(() => hold(id), 5);
let buf = '';
process.stdin.on('data', (d) => {
  buf += d;
  for (let i; (i = buf.indexOf('\\n')) >= 0; ) {
    const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1);
    if (m.method === 'initialize') send({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'slow', version: '1' } } });
    else if (m.method === 'tools/call') { fs.writeFileSync(dir + '/started', '1'); hold(m.id); }
  }
});
process.stdin.on('end', () => { fs.writeFileSync(dir + '/exited', '1'); process.exit(0); });
`;

test('a tool call that runs past the idle time keeps its shared connector open', async () => {
  const work = fs.mkdtempSync(path.join(dir, 'slow-'));
  const cfg = { type: 'stdio', command: process.execPath, args: ['-e', SLOW_SERVER, work] };
  const inst = (proxyServer('slow', cfg as never, work) as unknown as { instance: { connect(t: unknown): Promise<void> } }).instance;
  const got: { result?: unknown; error?: { message: string } }[] = [];
  const t: { start(): Promise<void>; send(m: never): Promise<void>; close(): Promise<void>; onmessage?: (m: unknown) => void } = {
    start: async () => {},
    send: async (m) => void got.push(m),
    close: async () => {},
  };
  // A local poll on purpose: testuntil's until() runs on the mocked timers and Date; setImmediate is not mocked.
  const poll = async (ok: () => boolean) => {
    for (const end = performance.now() + 15_000; !ok() && performance.now() < end; ) await new Promise((r) => setImmediate(r));
    assert.ok(ok(), 'timed out waiting for the connector');
  };
  try {
    await inst.connect(t);
    mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
    t.onmessage!({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'slow', arguments: {} } });
    await poll(() => fs.existsSync(path.join(work, 'started')));
    mock.timers.tick(15 * 60_000 + 2000); // 15 minutes since the call started, and it is still running
    fs.writeFileSync(path.join(work, 'go'), '1');
    await poll(() => got.length > 0);
    assert.equal(got.length, 1);
    assert.ok(got[0].result, `expected the tool result, got ${JSON.stringify(got[0])}`);
    // The call has ended: the connection must still close after the idle time (the child leaves on stdin EOF).
    assert.ok(!fs.existsSync(path.join(work, 'exited')), 'the connector must still be open right after the call');
    mock.timers.tick(15 * 60_000 + 2000);
    await poll(() => fs.existsSync(path.join(work, 'exited')));
  } finally {
    mock.timers.reset();
  }
});

test('a computer connector message over the read limit ends that connector, not the service (#1864)', () => {
  const t = new MacStdioTransport({ person: null, argv: ['cua-driver'], label: 'demo' });
  const errors: string[] = [];
  const messages: unknown[] = [];
  let closed = 0;
  t.onerror = (e) => errors.push(e.message);
  t.onmessage = (m) => messages.push(m);
  t.close = async () => {
    closed++;
  };
  // 11 MiB with no newline yet: one huge tool result. Before the fix this threw out of the stdout listener.
  assert.doesNotThrow(() => t.onData(Buffer.alloc(11 * 1024 * 1024, 65)));
  assert.deepEqual(errors, ['ReadBuffer exceeded maximum size of 10485760 bytes']);
  assert.equal(closed, 1);
  // The buffer starts empty again: a normal message after it is read.
  t.onData(Buffer.from(JSON.stringify({ jsonrpc: '2.0', id: 1, result: {} }) + '\n'));
  assert.deepEqual(messages, [{ jsonrpc: '2.0', id: 1, result: {} }]);
});
