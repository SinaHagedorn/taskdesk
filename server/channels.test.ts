// The chat core (channels.ts) with a fake messenger: which of the chat task's events go out, once, and how a button
// press of an old card is refused.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-ch-'));
const data = path.join(dir, 'data');
fs.mkdirSync(path.join(data, 'events'), { recursive: true });
process.env.TASKDESK_DATA = data;
process.env.HOME = dir;
process.env.TASKDESK_MOBILE = '0';

const store = await import('./store.ts');
const ch = await import('./channels.ts');

// A messenger with buttons that records what it sends.
const sent: { parts: string[]; choices?: { label: string }[]; card?: string }[] = [];
ch.registerChannel({
  id: 'email',
  label: 'Fake',
  available: () => true,
  live: () => true,
  linked: () => true,
  format: (md) => md,
  maxLen: 4000,
  buttons: true,
  async send(_p, msg) {
    sent.push(msg);
  },
});
ch.startChannels();

const task = store.createTask({ prompt: 'hi', cwd: dir, model: 'x', channel: 'whatsapp', title: 'Personal Assistant' });
fs.mkdirSync(path.join(data, 'assistant'), { recursive: true });
fs.writeFileSync(path.join(data, 'assistant', 'local.json'), JSON.stringify({ taskId: task.id, via: 'email' }));
const settle = () => new Promise((r) => setTimeout(r, 30));

test('a question card goes out when it opens (ask_user opens it with an update), once, and not when answered', async () => {
  sent.length = 0;
  const ask = store.addEvent(task.id, { kind: 'ask', question: 'Apples or pears?', options: [{ label: 'Apples' }, { label: 'Pears' }], deciding: true } as never);
  await settle();
  assert.equal(sent.length, 0, 'still deciding: the orchestrator may answer it');
  store.patchEvent(task.id, ask.id, { deciding: false });
  await settle();
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].choices, [{ label: 'Apples' }, { label: 'Pears' }]);
  assert.equal(sent[0].card, ask.id, 'the buttons carry the card');
  store.patchEvent(task.id, ask.id, { deciding: false });
  store.patchEvent(task.id, ask.id, { answered: 'Pears' });
  await settle();
  assert.equal(sent.length, 1, 'neither again nor once answered');
});

test('a card answered or replaced takes no pick from its old button', async () => {
  const open = store.addEvent(task.id, { kind: 'ask', question: 'Now?', options: [{ label: 'Yes' }] } as never);
  assert.equal(ch.cardOpen(null, open.id), true);
  store.patchEvent(task.id, open.id, { answered: 'Yes' });
  assert.equal(ch.cardOpen(null, open.id), false);
  assert.equal(ch.cardOpen(null, 'no-such-card'), false);
});

test('the agent text goes out; the person typing in the app is mirrored; nothing for another task', async () => {
  sent.length = 0;
  store.addEvent(task.id, { kind: 'assistant', text: 'Done **now**.' } as never);
  store.addEvent(task.id, { kind: 'user', text: 'from the app', by: 'person' } as never);
  const other = store.createTask({ prompt: 'x', cwd: dir, model: 'x' });
  store.addEvent(other.id, { kind: 'assistant', text: 'not for the chat' } as never);
  await settle();
  assert.deepEqual(
    sent.map((m) => m.parts.join('')),
    ['Done **now**.', '💻 In Taskdesk: from the app'],
  );
});

test('a short line right after an open question does not go out; a real text does', async () => {
  sent.length = 0;
  const ask = store.addEvent(task.id, { kind: 'ask', question: 'Dinner?', options: [{ label: 'Pasta' }] } as never);
  store.addEvent(task.id, { kind: 'orchestrator', action: 'escalate', text: '' } as never);
  store.addEvent(task.id, { kind: 'assistant', text: 'Waiting for your pick.' } as never);
  await settle();
  assert.equal(sent.length, 1);
  assert.ok(sent[0].parts[0].startsWith('❓ **Dinner?**'));
  store.patchEvent(task.id, ask.id, { answered: 'Pasta' });
  store.addEvent(task.id, { kind: 'assistant', text: 'Pasta it is.' } as never);
  await settle();
  assert.equal(sent.at(-1)!.parts[0], 'Pasta it is.');
});

test('a question the agent text just asked goes out once: the card adds only its hint and buttons', async () => {
  sent.length = 0;
  store.addEvent(task.id, { kind: 'assistant', text: 'Hi! Which routines should I set up? You can pick several:\n1. Morning briefing\n2. Evening check' } as never);
  const ask = store.addEvent(task.id, { kind: 'ask', question: 'Which routines should I set up?', multi: true, options: [{ label: 'Morning briefing' }, { label: 'Evening check' }] } as never);
  await settle();
  assert.equal(sent.length, 2);
  assert.doesNotMatch(sent[1].parts.join(''), /Which routines|Morning briefing/);
  assert.match(sent[1].parts.join(''), /Tap one, or write several numbers/);
  assert.deepEqual(sent[1].choices, [{ label: 'Morning briefing' }, { label: 'Evening check' }], 'the buttons still pick');
  store.patchEvent(task.id, ask.id, { answered: 'Evening check' });
});

test('card hints follow the app language', async () => {
  const settings = await import('./settings.ts');
  settings.saveSettings({ language: 'de' }, null);
  sent.length = 0;
  const ask = store.addEvent(task.id, { kind: 'ask', question: 'Welche?', multi: true, options: [{ label: 'A' }, { label: 'B' }] } as never);
  await settle();
  assert.match(sent[0].parts.join(''), /Tippe auf eine, oder schreib mehrere Nummern/);
  assert.doesNotMatch(sent[0].parts.join(''), /Tap|Answer/);
  store.patchEvent(task.id, ask.id, { answered: 'A' });
  settings.saveSettings({ language: 'en' }, null);
});

test('a question the agent text asked without its choices keeps the numbered list on the card', async () => {
  sent.length = 0;
  store.addEvent(task.id, { kind: 'assistant', text: 'Hi! Which routines should I set up?' } as never);
  const ask = store.addEvent(task.id, { kind: 'ask', question: 'Which routines should I set up?', multi: true, options: [{ label: 'Morning briefing' }, { label: 'Evening check' }] } as never);
  await settle();
  assert.equal(sent.length, 2);
  assert.match(sent[1].parts.join(''), /1\. Morning briefing\n2\. Evening check/);
  store.patchEvent(task.id, ask.id, { answered: 'Evening check' });
});

test('repeatsAsk: every choice in the text, in the card\'s order; card texts in German', () => {
  const ev = { id: 'q', at: 1, kind: 'ask', question: 'Which routines should I set up?', options: [{ label: 'Morning briefing' }, { label: 'Mail follow-ups' }] } as Parameters<typeof ch.repeatsAsk>[0];
  assert.equal(ch.repeatsAsk(ev, '**Which routines should I set up?** Pick several.'), false, 'the choices are only on the card');
  assert.equal(ch.repeatsAsk(ev, '1. Mail follow-ups\n2. Morning briefing'), false, 'another order: the numbers would pick the wrong choice');
  assert.equal(ch.repeatsAsk({ ...ev, options: [] }, '**Which routines should I set up?**'), true, 'no choices to lose');
  assert.equal(ch.repeatsAsk(ev, 'I can do:\n1. *Morning briefing* (7:30)\n2. Mail follow-ups'), true);
  assert.equal(ch.repeatsAsk(ev, 'Booked your train for Friday.'), false);
  assert.equal(ch.repeatsAsk(ev, 'Morning briefing is set.'), false, 'one choice alone is no copy');
  assert.match(ch.cardAsk({ ...ev, multi: true }, false, 'de'), /Antworte mit einer oder mehreren Nummern \(z\. B\. 1, 3\), oder schreib/);
  assert.match(ch.cardAsk({ ...ev, multi: true }, false), /Answer with one or more numbers/);
  const repeat = ch.cardAsk(ev, false, 'en', true);
  assert.doesNotMatch(repeat, /Which routines|Morning/);
  assert.match(repeat, /^_Answer with a number, or write\._$/);
  const done = { id: 'd', at: 1, kind: 'done', summary: 'Fertig.', nextSteps: [{ label: 'X', kind: 'here' }] } as Parameters<typeof ch.cardDone>[0];
  assert.match(ch.cardDone(done, false, 'de'), /\*\*Weiter:\*\*[\s\S]*Antworte mit einer Nummer/);
});
