// install-server.sh runs independent downloads as background jobs (bg_start) and waits for each in the step that needs
// it (bg_wait), which prints the job's log and fails or warns on its exit code. A job started but never waited for
// would lose its errors (and the install could end before it): every job has its wait, and every wait its job.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const src = fs.readFileSync(new URL('./install-server.sh', import.meta.url), 'utf8');
const names = (re) => new Set([...src.matchAll(re)].map((m) => m[1]));

test('every background job is waited for, and every wait has its job', () => {
  const started = names(/\bbg_start (\w+) /g);
  const waited = names(/\bbg_wait (\w+)\b/g);
  assert.ok(started.size >= 8, `found the jobs: ${[...started]}`);
  assert.deepEqual([...started].sort(), [...waited].sort());
});

test('a wait never swallows a failure silently', () => {
  for (const line of src.split('\n').filter((l) => /\bbg_wait \w+/.test(l) && !/^\s*bg_wait\(\)/.test(l))) {
    // Either fail/warn on it, or the job prints its own reason (speech to text: dictation.sh warns itself).
    assert.match(line, /\|\| (fail|warn) |bg_wait dictation \|\| true/, line);
  }
});

test('stopped jobs end with the install', () => {
  assert.match(src, /^trap bg_stop EXIT$/m);
});
