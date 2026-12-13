// Rewinding a conversation hides later events with `{ hidden: 'rewound' }` without marking them answered/closed.
// Open question, passkey approval, and browser sign-in cards that were rewound must no longer keep Task.asking,
// Task.approval, approval polling, or sensitive-site cookie holds active — before or after a service restart.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-rewind-ask-'));
process.env.TASKDESK_DATA = dir;
process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));

const store = await import('./store.ts');
const { openApproval, watched, expiredByTime } = await import('./approval.ts');
const { viewOf } = await import('../web/view.ts');

test('hiding an open question card on rewind clears Task.asking, restores working view, and stays cleared on syncAsking', () => {
  const task = store.createTask({ prompt: 'p', cwd: dir, model: 'opus' });
  store.addEvent(task.id, { kind: 'user', text: 'first', by: 'person', mode: 'continue' });
  const ask = store.addEvent(task.id, { kind: 'ask', question: 'Deploy now?', options: [{ label: 'Yes' }], links: [], commands: [] });

  assert.equal(store.getTask(task.id)?.asking, true);
  assert.equal(store.hasOpenCard(task.id), true);

  // Rewind hides the card without setting answered/closed (runner.ts doRewind).
  store.patchEvent(task.id, ask.id, { hidden: 'rewound' });

  assert.equal(store.hasOpenCard(task.id), false, 'rewound ask card must not count as an open card');
  assert.equal(store.getTask(task.id)?.asking, false, 'Task.asking must clear when its only open card is rewound');

  // Task resumes working: viewOf() must classify it as working, not permanently stuck in Needs you (input).
  store.updateTask(task.id, { status: 'working', busy: true });
  assert.equal(viewOf(store.getTask(task.id)!), 'working');

  // Restart recovery runs syncAsking(task.id): must keep asking === false.
  store.syncAsking(task.id);
  assert.equal(store.getTask(task.id)?.asking, false);
});

test('hiding an open passkey approval card clears Task.approval and excludes it from openApproval/watched/expiredByTime', () => {
  const task = store.createTask({ prompt: 'p', cwd: dir, model: 'opus' });
  const ask = store.addEvent(task.id, {
    kind: 'ask',
    question: 'Approve transfer?',
    options: [],
    links: [],
    commands: [],
    approval: { url: 'https://approve.example/1', label: 'Wire transfer', check: 'https://approve.example/1/status', expires: Date.now() - 1000 },
  });

  assert.equal(store.getTask(task.id)?.asking, true);
  assert.equal(store.getTask(task.id)?.approval, 'Wire transfer');

  store.patchEvent(task.id, ask.id, { hidden: 'rewound' });

  assert.equal(store.getTask(task.id)?.asking, false);
  assert.equal(store.getTask(task.id)?.approval ?? null, null);
  const stored = [...store.askEvents(task.id)];
  assert.equal(stored.length, 1, 'hidden ask event remains in stored askEvents');
  assert.equal(openApproval(stored), null, 'openApproval must ignore hidden approval cards');
  assert.equal(watched(stored).length, 0, 'watched must ignore hidden approval cards');
  assert.equal(expiredByTime(stored).length, 0, 'expiredByTime must ignore hidden approval cards');
});

test('hiding an open browser sign-in card marks it closed in openSignInCards', () => {
  const task = store.createTask({ prompt: 'p', cwd: dir, model: 'opus' });
  const ask = store.addEvent(task.id, {
    kind: 'ask',
    question: 'Sign in to Bank',
    options: [],
    links: [],
    commands: [],
    browser: 'https://bank.example/login',
  });

  assert.equal(store.openSignInCards(null).find((c) => c.url === 'https://bank.example/login')?.open, true);

  store.patchEvent(task.id, ask.id, { hidden: 'rewound' });

  assert.equal(store.openSignInCards(null).find((c) => c.url === 'https://bank.example/login')?.open, false);
});
