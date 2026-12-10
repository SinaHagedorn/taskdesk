// What one GET /api/tasks?archived=none costs, part by part (TASKDESK_DATA=/tmp/… node scripts/load/listbench.ts).
import crypto from 'node:crypto';
import zlib from 'node:zlib';

if (!process.env.TASKDESK_DATA?.startsWith('/tmp/')) throw new Error('refusing: TASKDESK_DATA must be a /tmp folder');
const store = await import('../../server/store.ts');
const { listOf, slimTask } = await import('../../server/tasklist.ts');
const url = new URL('http://x/api/tasks?archived=none');
const time = (label: string, fn: () => unknown, n = 20) => {
  fn();
  const t0 = performance.now();
  let out: unknown;
  for (let i = 0; i < n; i++) out = fn();
  console.log(`${label.padEnd(14)} ${((performance.now() - t0) / n).toFixed(2)} ms`);
  return out;
};
const list = time('filter+slim', () => listOf(store.tasksFor(null), url).map(slimTask)) as unknown[];
const text = time('stringify', () => JSON.stringify(list)) as string;
console.log(`tasks ${list.length}, ${(text.length / 1e6).toFixed(2)} MB`);
time('sha1', () => crypto.createHash('sha1').update(text).digest('base64url'));
for (const level of [1, 3, 6]) {
  const out = time(`gzip ${level}`, () => zlib.gzipSync(text, { level }), 5) as Buffer;
  console.log(`  -> ${(out.length / 1e3).toFixed(0)} KB`);
}
