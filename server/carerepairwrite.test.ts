// A care-log write that fails (disk full, an unwritable folder) inside tick() must not throw out of the 30 s timer:
// a throw there ends the service, and tick() also runs at start, so it would end again on every start.
// The temp file's path is a folder, so the write fails as it does on ENOSPC or EACCES.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-carewrite-'));
process.env.TASKDESK_DATA = path.join(dir, 'data');
fs.mkdirSync(process.env.TASKDESK_DATA, { recursive: true });
process.env.HOME = dir;
process.env.TASKDESK_MOBILE = '0';

const { tick, startRepairs } = await import('./runner.ts');

const care = path.join(process.env.TASKDESK_DATA!, 'care');

function queued(id: string) {
  fs.mkdirSync(care, { recursive: true });
  // A repair queued for a task that is gone: startRepairs drops it with setRepair, which writes the care file.
  const file = { failures: [{ id, task: 'deadbeef', kind: 'run-failed', text: 'x', at: Date.now(), repair: { state: 'queued', at: Date.now() } }], repairs: {} };
  fs.writeFileSync(path.join(care, '_.json'), JSON.stringify(file));
}

test('tick(): a queued repair whose care file cannot be written does not throw out of the timer', () => {
  queued('f1');
  fs.mkdirSync(path.join(care, '_.json.tmp'), { recursive: true });
  try {
    assert.doesNotThrow(() => tick());
    assert.doesNotThrow(() => startRepairs());
  } finally {
    fs.rmSync(path.join(care, '_.json.tmp'), { recursive: true, force: true });
  }
});

test('startRepairs(): once the file can be written again, the dropped repair is saved', () => {
  queued('f2');
  startRepairs();
  const file = JSON.parse(fs.readFileSync(path.join(care, '_.json'), 'utf8'));
  assert.equal(file.failures[0].repair.state, 'dropped');
  assert.equal(file.failures[0].repair.why, 'the task is gone');
});
