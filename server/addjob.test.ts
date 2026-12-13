// One scheduled job added in code (addjob.ts): the agent's `schedule` tool and New task's Repeat share its rules.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-addjob-'));
process.env.TASKDESK_DATA = path.join(dir, 'data');
fs.mkdirSync(process.env.TASKDESK_DATA, { recursive: true });

const { addJob, checkCron, isOneDateCron } = await import('./addjob.ts');
const store = await import('./store.ts');

test('a cron is valid, recurring and at most once an hour without a gate', () => {
  const ok = checkCron(' 0  9 * * 1-5 ');
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.cron, '0 9 * * 1-5');
    assert.ok(ok.next > Date.now());
  }
  assert.deepEqual(checkCron('nope'), { ok: false, why: 'invalid' });
  assert.deepEqual(checkCron('0 9 24 12 *'), { ok: false, why: 'one-date' });
  assert.equal(isOneDateCron('0 9 24 12 *'), true);
  const often = checkCron('*/20 * * * *');
  assert.equal(often.ok, false);
  if (!often.ok) assert.equal(often.why, 'often');
  assert.equal(checkCron('*/20 * * * *', 'test -f /tmp/x').ok, true, 'a gate allows more than once an hour');
  assert.equal(checkCron('15 * * * *').ok, true, 'once an hour is fine');
});

test('a person’s job: fresh runs with every connector; the same cron again replaces it and keeps its id', () => {
  const t = store.createTask({ prompt: 'Summarize my inbox', cwd: dir, model: 'sonnet' });
  addJob(t.id, { cron: '0 9 * * 1-5', prompt: 'Summarize my inbox', fresh: true, connectors: null, about: 'Summarizes the inbox', title: 'Inbox summary' });
  const j = store.getTask(t.id)!.workflow!.jobs;
  assert.equal(j.length, 1);
  assert.equal(j[0].fresh, true);
  assert.equal(j[0].connectors, undefined, 'no list: every connector of the task');
  assert.equal(j[0].about, 'Summarizes the inbox');
  assert.equal(j[0].title, 'Inbox summary');
  addJob(t.id, { cron: '0 9 * * 1-5', prompt: 'Summarize my inbox', connectors: [] });
  const again = store.getTask(t.id)!.workflow!.jobs;
  assert.equal(again.length, 1);
  assert.equal(again[0].id, j[0].id);
  assert.deepEqual(again[0].connectors, []);
  assert.ok(store.getEvents(t.id).some((e) => e.kind === 'activity' && e.text.startsWith('Scheduled 0 9 * * 1-5')));
});

// Day of week in a cron: 0 and 7 are both Sunday (crontab(5)). From Monday 7 Dec 2026, 10:00 local time.
const { nextCron } = await import('./runner.ts');
const MONDAY = new Date(2026, 11, 7, 10, 0).getTime();
/** The weekdays (0 = Sunday) of the next `n` runs of `cron`. */
const weekdays = (cron: string, n: number) => {
  const out: number[] = [];
  let at = MONDAY;
  for (let i = 0; i < n; i++) {
    const next = nextCron(cron, at);
    if (next === null) break;
    out.push(new Date(next).getDay());
    at = next;
  }
  return out;
};

test('day of week: a range that ends at 7 reaches Sunday', async (t) => {
  const cases: [string, number[]][] = [
    ['0 9 * * 0-7', [2, 3, 4, 5, 6, 0, 1]],
    ['0 9 * * 6-7', [6, 0, 6, 0]],
    ['0 9 * * 5-7', [5, 6, 0]],
    ['0 9 * * 1-7/2', [3, 5, 0, 1]],
    ['0 9 * * 0-7/2', [2, 4, 6, 0]],
  ];
  for (const [cron, want] of cases) await t.test(cron, () => assert.deepEqual(weekdays(cron, want.length), want));
  await t.test('checkCron accepts 6-7', () => assert.equal(checkCron('0 10 * * 6-7').ok, true));
});

test('day of week: forms that already worked read the same', async (t) => {
  const cases: [string, number[]][] = [
    ['0 9 * * 7', [0, 0]],
    ['0 9 * * 7-7', [0, 0]],
    ['0 9 * * 7-1', [0, 1, 0]],
    ['0 9 * * 7/2', [2, 4, 6, 0]],
    ['0 9 * * 1/2', [3, 5, 1, 3]],
    ['0 9 * * */2', [2, 4, 6, 0]],
    ['0 9 * * 1-5', [2, 3, 4, 5, 1]],
  ];
  for (const [cron, want] of cases) await t.test(cron, () => assert.deepEqual(weekdays(cron, want.length), want));
  await t.test('out of range stays invalid', () => {
    assert.equal(nextCron('0 9 * * 8', MONDAY), null);
    assert.equal(nextCron('0 9 * * 0-8', MONDAY), null);
  });
});
