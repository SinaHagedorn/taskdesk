// Stop during a crash-retry countdown cancels the pending retry and leaves Working (#1146).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-crashretry-'));
const data = path.join(dir, 'data');
const log = path.join(dir, 'log');
const work = path.join(dir, 'work');
for (const d of [data, log, work]) fs.mkdirSync(d);

process.env.TASKDESK_DATA = data;
process.env.HOME = dir;
process.env.TASKDESK_PEOPLE_HOME = log;
process.env.TASKDESK_MODE = 'server';
process.env.TASKDESK_CRASH_RETRIES = '1';
process.env.TASKDESK_ACCOUNT_USAGE = 'off';
process.env.TASKDESK_ACCOUNT_TEST_TOKEN = 'tok-test-123';
process.env.TASKDESK_ACCOUNT_TEST_EMAIL = 'team@example.com';
process.env.TASKDESK_ACCOUNT_TEST_SHARED = '*';

fs.writeFileSync(path.join(dir, 'sudo'), `#!/bin/bash\n[ "$1" = -n ] || exit 1\nshift\nexec "$@"\n`, { mode: 0o755 });
fs.writeFileSync(
  path.join(dir, 'taskdesk-as'),
  `#!/bin/bash
L='${log}'
cmd=$1; shift
if [ "$cmd" = stop ]; then exit 0; fi
user=$1 mode=$2 unit=$3; shift 3
echo "$unit" >> "$L/runs"
exit 1
`,
  { mode: 0o755 },
);
process.env.PATH = `${dir}:${process.env.PATH}`;
process.env.TASKDESK_RUNAS_SUDO = path.join(dir, 'sudo');
process.env.TASKDESK_RUNAS_WRAPPER = path.join(dir, 'taskdesk-as');
process.env.TASKDESK_CLAUDE = path.join(dir, 'taskdesk-as');

fs.writeFileSync(
  path.join(data, 'people.json'),
  JSON.stringify({
    people: [{ id: 'sam', name: 'Sam', logins: ['sam@example.com'], linuxUser: 'td-sam', admin: false, git: { name: 'Sam', email: 'sam@example.com' }, gateway: { port: 7400 }, accountOrder: [], allowAgentWake: 'no' }],
  }),
);

const store = await import('./store.ts');
const { send, stop } = await import('./runner.ts');

process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));

test('stop during a crash-retry countdown cancels the retry and sets status to input/stopped', async () => {
  const task = store.createTask({ prompt: 'p', cwd: work, model: 'opus', owner: 'sam', createdBy: { kind: 'person', person: 'sam' } });
  await send(task.id, 'hello', 'continue', 'person', undefined, { person: 'sam' });

  const waiting = store.getTask(task.id)!;
  assert.equal(waiting.status, 'working', 'task stays working during the crash-retry countdown');
  assert.ok(store.getEvents(task.id).some((e) => e.kind === 'status' && /Trying again in \d+ s \(1\/1\)/.test(e.text)));
  assert.equal(fs.readFileSync(path.join(log, 'runs'), 'utf8').trim().split('\n').length, 1);

  stop(task.id);

  const stopped = store.getTask(task.id)!;
  assert.equal(stopped.status, 'input');
  assert.equal(stopped.pending, 'stopped');
  assert.ok(store.getEvents(task.id).some((e) => e.kind === 'activity' && e.text === 'Stopped'));
});

