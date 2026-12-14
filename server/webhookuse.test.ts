// A webhook delivery whose task started keeps its answer when the use counter cannot be written (disk full).
// Before, it answered 500, the idempotency entry was dropped and a redelivery started a second task.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-webhookuse-'));
process.env.TASKDESK_DATA = tmpDir;

const webhooks = await import('./webhooks.ts');
const routes = await import('./routes/webhooks.ts');

after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

test('GitHub redelivery after a failed use-counter write starts no second task', async () => {
  const started: string[] = [];
  const { token } = webhooks.createWebhook(null, { name: 'GitHub' });
  const openSync = fs.openSync;
  // Disk full from the moment the task has started: webhooks.json's temp file cannot be created.
  const full = () => {
    fs.openSync = ((p: fs.PathLike, ...rest: unknown[]) => {
      if (String(p).startsWith(tmpDir) && String(p).endsWith('.tmp')) throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
      return (openSync as (...a: unknown[]) => number)(p, ...rest);
    }) as typeof fs.openSync;
  };
  after(() => (fs.openSync = openSync));
  const srv = http.createServer((req, res) => {
    // As index.ts routes it: a throw becomes a 500.
    void routes
      .handleIncomingWebhook(req, res, new URL(req.url ?? '/', 'http://127.0.0.1'), {
        startTask: async (_ctx, opts) => {
          started.push(opts.title ?? '');
          full();
          return { status: 201, body: { ok: true, taskId: `task-${started.length}`, created: true } };
        },
      })
      .catch(() => res.headersSent || (res.writeHead(500, { 'content-type': 'application/json' }), res.end(JSON.stringify({ error: 'Webhook failed.' }))));
  });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  try {
    const issue = { action: 'opened', issue: { title: 'Login fails on Safari' } };
    const send = () =>
      fetch(`${base}/webhook/${token}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-github-event': 'issues', 'x-github-delivery': 'd0000000-0000-0000-0000-00000000000a' },
        body: JSON.stringify(issue),
      });
    const first = await send();
    const again = await send();
    assert.equal(started.length, 1, `a redelivery of the same delivery id started a second task (first answer ${first.status}, redelivery ${again.status})`);
    assert.equal(first.status, 201, 'the delivery that started its task did not answer 201');
  } finally {
    fs.openSync = openSync;
    await new Promise<void>((r) => srv.close(() => r()));
  }
});
