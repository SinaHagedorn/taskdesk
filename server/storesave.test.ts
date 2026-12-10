// tasks.json is written one task at a time (TaskFileCache in taskfile.ts): a write stringifies only the tasks that
// changed. These tests change tasks through every public path of store.ts and check that the file on disk is exactly
// what a full write of every task gives, so no change is ever left out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-storesave-'));
fs.mkdirSync(path.join(dir, 'data', 'events'), { recursive: true });
process.env.TASKDESK_DATA = path.join(dir, 'data');
process.env.HOME = dir;
process.env.TASKDESK_MOBILE = '0';
process.env.TASKDESK_SAVE_MS = '60000'; // the tests write themselves (flushTasks)

const store = await import('./store.ts');
const { toDisk, fromDisk } = await import('./taskfile.ts');
type Task = ReturnType<typeof store.listTasks>[number];

const file = path.join(dir, 'data', 'tasks.json');
const commandsFile = path.join(dir, 'data', 'task-commands.json');
const pr = (n: number) => `https://github.com/acme/app/pull/${n}`;

/** The file must be the full write's text, byte for byte, and read back to the same tasks. */
function check(label: string) {
  assert.equal(store.flushTasks(), true, `${label}: written`);
  const expected = JSON.stringify(toDisk(store.listTasks()).tasks);
  const text = fs.readFileSync(file, 'utf8');
  assert.equal(text, expected, `${label}: tasks.json equals a full write`);
  const back = fromDisk(JSON.parse(text), JSON.parse(fs.readFileSync(commandsFile, 'utf8')));
  assert.deepEqual(back, JSON.parse(JSON.stringify(store.listTasks())), `${label}: reads back the same tasks`);
}

const cmds = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `cmd${i}`, description: `Command ${i}` }));

test('every public path of the store lands in tasks.json', async () => {
  const a = store.createTask({ prompt: 'first', cwd: dir, model: 'm' });
  const b = store.createTask({ prompt: 'second', cwd: dir, model: 'm', owner: 'alice', createdBy: { kind: 'person', person: 'alice' } as never });
  check('createTask');
  store.updateTask(a.id, { title: 'renamed: Grüße 👋', costUsd: 1.5 });
  check('updateTask');
  store.updateTask(a.id, { commands: cmds(3) as never });
  store.updateTask(b.id, { commands: cmds(3) as never });
  check('commands, shared list');
  store.updateTask(b.id, { commands: cmds(5) as never });
  check('commands, new list');
  store.updateTask(a.id, { busy: true, now: { text: 'Reading' } as never });
  store.updateTask(a.id, { busy: false });
  check('Now line cleared with busy false');
  store.updateTask(a.id, { remindAt: Date.now() + 60_000, remindThen: 'go on' } as never);
  check('reminder');
  store.updateTask(a.id, { remindAt: null } as never);
  check('reminder ended takes remindThen');
  store.updateTask(b.id, { status: 'archived' });
  check('archive (archivedAt)');
  store.updateTask(b.id, { status: 'input' });
  check('unarchive');
  // Events that change the task itself: syncNow, syncPrs, syncTodos, syncAsking.
  store.addEvent(a.id, { kind: 'tool', name: 'Bash', summary: 'run the tests', input: '{"command":"pnpm test"}' } as never);
  check('tool event (Now line)');
  store.addEvent(a.id, { kind: 'assistant', text: `Opened ${pr(7)}` } as never);
  check('PR link (prs)');
  const tool = store.addEvent(a.id, { kind: 'tool', name: 'Bash', summary: 'gh', input: '{}' } as never);
  store.patchEvent(a.id, tool.id, { result: pr(8) });
  check('PR link in a patch');
  const done = store.addEvent(a.id, { kind: 'done', summary: 'Done.', links: [], nextSteps: [], todos: [{ text: 'Check the deploy' }] } as never);
  check('done card to-dos (openTodos)');
  store.patchEvent(a.id, done.id, { todos: [{ text: 'Check the deploy', done: true }] });
  check('to-do ticked');
  const ask = store.addEvent(b.id, { kind: 'ask', question: 'Which?', options: [], links: [], commands: [] } as never);
  check('question card (asking)');
  store.patchEvent(b.id, ask.id, { answered: true });
  check('card answered');
  assert.equal(store.migrateTasks((t) => ((t as Task & { migrated?: boolean }).migrated = true)), 2);
  check('migrateTasks');
  const c = store.createTask({ prompt: 'third', cwd: dir, model: 'm' });
  check('another task');
  store.deleteTask(c.id);
  check('deleteTask');
  await store.indexPrs();
  check('indexPrs');
});

test('random changes: the file always equals a full write', () => {
  let seed = 7;
  const rnd = (n: number) => {
    seed = (seed * 1103515245 + 12345) % 2 ** 31;
    return seed % n;
  };
  for (let i = 0; i < 400; i++) {
    const list = store.listTasks();
    const pick = () => list[rnd(list.length)];
    switch (rnd(9)) {
      case 0:
        store.createTask({ prompt: `task ${i}`, cwd: dir, model: 'm' });
        break;
      case 1:
        if (list.length > 3) store.deleteTask(pick().id);
        break;
      case 2:
        store.updateTask(pick().id, { costUsd: rnd(1000) / 10, contextUsed: rnd(300000) });
        break;
      case 3:
        store.updateTask(pick().id, { commands: cmds(rnd(4)) as never });
        break;
      case 4:
        store.updateTask(pick().id, { status: rnd(2) ? 'archived' : 'input' });
        break;
      case 5:
        store.addEvent(pick().id, { kind: 'tool', name: 'Bash', summary: `step ${i}`, input: '{}' } as never);
        break;
      case 6:
        store.addEvent(pick().id, { kind: 'assistant', text: `see ${pr(rnd(50))}` } as never);
        break;
      case 7:
        store.addEvent(pick().id, { kind: 'done', summary: 'ok', links: [], nextSteps: [], todos: rnd(2) ? [{ text: `todo ${i}` }] : [] } as never);
        break;
      case 8:
        store.updateTask(pick().id, { title: `title ${i}`, busy: !!rnd(2) });
        break;
    }
    if (rnd(4) === 0) check(`step ${i}`);
  }
  check('end');
});
