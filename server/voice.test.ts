// Voice messages: sent at once, transcribed afterwards; the agent reads them in the order they were sent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-voice-'));
fs.mkdirSync(path.join(dir, 'data', 'events'), { recursive: true });
process.env.TASKDESK_DATA = path.join(dir, 'data');
process.env.HOME = dir;
process.env.TASKDESK_MOBILE = '0';
process.env.TASKDESK_CLAUDE = path.join(dir, 'no-claude');

const store = await import('./store.ts');
const voice = await import('./voice.ts');
const { send, retryVoiceMessage } = await import('./runner.ts');

/** A 16 kHz mono 16-bit WAV of `seconds` silence. */
function wav(seconds: number): Buffer {
  const data = Math.round(seconds * 16000) * 2;
  const b = Buffer.alloc(44 + data);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + data, 4);
  b.write('WAVE', 8);
  b.write('fmt ', 12);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(16000, 24);
  b.writeUInt32LE(32000, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(data, 40);
  return b;
}

const until = async (ok: () => boolean) => {
  for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 10));
};

test('the length of a recording comes from its header', () => {
  assert.equal(voice.wavSeconds(wav(2.5)), 2.5);
  assert.throws(() => voice.saveVoice(Buffer.from('not a wav'), null));
});

test('a recording is transcribed once, belongs to its person and is sent once', async () => {
  let calls = 0;
  voice._resetVoice(async () => {
    calls++;
    return 'Bitte den Deploy prüfen.';
  });
  const v = voice.saveVoice(wav(1), 'bob');
  assert.equal(v.seconds, 1);
  assert.equal(voice.voiceOf(v.id, 'alice'), null);
  assert.deepEqual(voice.voiceOf(v.id, 'bob'), v);
  assert.deepEqual(await voice.voiceResult(v.id), { state: 'done', text: 'Bitte den Deploy prüfen.' });
  await voice.voiceResult(v.id);
  assert.equal(calls, 1);
  assert.equal(voice.claimVoice(v.id, 't1'), true);
  assert.equal(voice.claimVoice(v.id, 't1'), false);
  assert.equal(voice.voiceTask(v.id), 't1');
  // After a restart (memory gone) the saved result is read, not transcribed again.
  voice._resetVoice(async () => {
    calls++;
    return 'other';
  });
  assert.equal((await voice.voiceResult(v.id)).text, 'Bitte den Deploy prüfen.');
  assert.equal(calls, 1);
});

test('a failed transcription is tried again, then the agent gets the audio path', async () => {
  let calls = 0;
  voice._resetVoice(async () => {
    calls++;
    if (calls < 2) throw new Error('503');
    return 'ok';
  });
  const v = voice.saveVoice(wav(1), null);
  assert.equal((await voice.voiceResult(v.id)).text, 'ok');
  assert.match(voice.voiceForAgent('', { state: 'failed', text: '', error: 'down' }, v.id), /transcription failed \(down\).*\.wav/);
  assert.match(voice.voiceForAgent('Hi', { state: 'done', text: 'there' }, v.id), /^Hi\n\nthere\n\n\[Taskdesk: this came as a voice message/);
  assert.equal(voice.voiceForAgent('', { state: 'empty', text: '' }, v.id), '');
});

test('a message after a voice message waits for its transcript', async () => {
  let release!: () => void;
  const slow = new Promise<void>((r) => (release = r));
  voice._resetVoice(async () => {
    await slow;
    return 'first';
  });
  const v = voice.saveVoice(wav(1), null);
  const order: string[] = [];
  const a = voice.voiceGate('task-a', v.id);
  void Promise.all([a.before, a.result]).then(() => order.push('voice'));
  const b = voice.voiceGate('task-a');
  void Promise.resolve(b.before).then(() => order.push('text'));
  await new Promise((r) => setTimeout(r, 30));
  assert.deepEqual(order, []);
  release();
  await until(() => order.length === 2);
  assert.deepEqual(order, ['voice', 'text']);
  // Another task does not wait.
  assert.equal(voice.voiceGate('task-b').before, undefined);
});

test('the chat shows a voice message at once and its transcript when it is ready', async () => {
  let release!: () => void;
  const slow = new Promise<void>((r) => (release = r));
  voice._resetVoice(async () => {
    await slow;
    return 'Mach den Header grün.';
  });
  const task = store.createTask({ prompt: 'x', cwd: dir, model: 'sonnet' });
  store.updateTask(task.id, { status: 'input', pending: 'done' });
  const v = voice.saveVoice(wav(3), null);
  void send(task.id, '', 'continue', 'person', undefined, { voice: v });
  await until(() => store.getEvents(task.id).some((e) => e.kind === 'user'));
  const ev = store.getEvents(task.id).find((e) => e.kind === 'user')!;
  assert.equal(ev.kind === 'user' && ev.voice?.state, 'pending');
  assert.equal(ev.kind === 'user' && ev.text, '');
  // Sent: the task shows as working while the text is made.
  assert.equal(store.getTask(task.id)?.status, 'working');
  release();
  await until(() => {
    const e = store.getEvents(task.id).find((x) => x.id === ev.id);
    return e?.kind === 'user' && e.voice?.state === 'done';
  });
  const done = store.getEvents(task.id).find((x) => x.id === ev.id)!;
  assert.equal(done.kind === 'user' && done.text, 'Mach den Header grün.');
  assert.deepEqual(done.kind === 'user' && done.voice, { id: v.id, seconds: 3, state: 'done', text: 'Mach den Header grün.' });
});

test('silence sends nothing to the agent and puts the task back', async () => {
  voice._resetVoice(async () => '');
  const task = store.createTask({ prompt: 'x', cwd: dir, model: 'sonnet' });
  store.updateTask(task.id, { status: 'input', pending: 'done' });
  const v = voice.saveVoice(wav(1), null);
  await send(task.id, '', 'continue', 'person', undefined, { voice: v });
  const ev = store.getEvents(task.id).find((e) => e.kind === 'user')!;
  assert.equal(ev.kind === 'user' && ev.voice?.state, 'empty');
  assert.equal(store.getTask(task.id)?.status, 'input');
  assert.equal(store.getTask(task.id)?.pending, 'done');
});

test('a recording can be played back by its id, nothing else', () => {
  voice._resetVoice(async () => 'x');
  const v = voice.saveVoice(wav(1), null);
  assert.ok(voice.voiceAudio(v.id)?.endsWith(`${v.id}.wav`));
  assert.equal(voice.voiceAudio('../../etc/passwd'), null);
  assert.equal(voice.voiceAudio('00000000-0000-0000-0000-000000000000'), null);
});

test('a held first message and every message after it wait; the chat keeps the order they were sent', async () => {
  voice._resetVoice(async () => 'x');
  const order: string[] = [];
  let choose!: () => void;
  const chosen = new Promise<void>((r) => (choose = r));
  const first = voice.voiceGate('task-h', undefined, chosen);
  void Promise.resolve(first.before).then(() => order.push('first'));
  const second = voice.voiceGate('task-h');
  void Promise.resolve(second.before).then(() => order.push('second'));
  await new Promise((r) => setTimeout(r, 30));
  assert.deepEqual(order, []);
  choose();
  await until(() => order.length === 2);
  assert.deepEqual(order, ['first', 'second']);
});

test('a new task with a voice message: a text sent while it is held shows below it', async () => {
  let release!: () => void;
  const slow = new Promise<void>((r) => (release = r));
  voice._resetVoice(async () => {
    await slow;
    return 'Bitte den Header grün machen.';
  });
  const task = store.createTask({ prompt: '', cwd: dir, model: 'sonnet' });
  const v = voice.saveVoice(wav(2), null);
  let choose!: () => void;
  const chosen = new Promise<void>((r) => (choose = r));
  void send(task.id, '', 'continue', 'person', undefined, { voice: v, hold: chosen });
  await until(() => store.getEvents(task.id).some((e) => e.kind === 'user'));
  void send(task.id, 'Für Taskdesk', 'continue', 'person');
  await until(() => store.getEvents(task.id).filter((e) => e.kind === 'user').length === 2);
  const users = () => store.getEvents(task.id).filter((e) => e.kind === 'user');
  assert.equal(users()[0].kind === 'user' && !!users()[0].voice, true);
  assert.equal(users()[1].kind === 'user' && users()[1].text, 'Für Taskdesk');
  release();
  choose();
  await until(() => {
    const e = users()[0];
    return e.kind === 'user' && e.voice?.state === 'done';
  });
  assert.equal(users()[0].kind === 'user' && users()[0].text, 'Bitte den Header grün machen.');
  assert.equal(users()[1].kind === 'user' && users()[1].text, 'Für Taskdesk');
});

test('a failed transcription names a recording the agent gets a copy of: only one sent to its own task', () => {
  voice._resetVoice(async () => 'x');
  const v = voice.saveVoice(wav(1), 'bob');
  assert.equal(voice.claimVoice(v.id, 'task-a'), true);
  const msg = voice.voiceForAgent('', { state: 'failed', text: '', error: 'down' }, v.id);
  assert.deepEqual(voice.taskVoiceFiles(msg, 'task-a'), [voice.voiceFile(v.id)]);
  assert.deepEqual(voice.taskVoiceFiles(msg, 'task-b'), [], 'another task does not get it');
  const other = voice.saveVoice(wav(1), 'bob');
  assert.deepEqual(voice.taskVoiceFiles(`see ${voice.voiceFile(other.id)}`, 'task-a'), [], 'a recording not sent anywhere');
  assert.deepEqual(voice.taskVoiceFiles(`see ${voice.voiceFile(v.id).replace('.wav', '.json')}`, 'task-a'), [], 'only the audio');
});

test('"Transcribe again": a voice message that failed or heard nothing is transcribed again, once at a time', async () => {
  voice._resetVoice(async () => '');
  const task = store.createTask({ prompt: 'x', cwd: dir, model: 'sonnet' });
  store.updateTask(task.id, { status: 'input', pending: 'done' });
  const v = voice.saveVoice(wav(2), null);
  await send(task.id, '', 'continue', 'person', undefined, { voice: v });
  const ev = () => store.getEvents(task.id).find((e) => e.kind === 'user')!;
  assert.equal(ev().kind === 'user' && ev().voice?.state, 'empty');
  let release!: () => void;
  const slow = new Promise<void>((r) => (release = r));
  voice._resetVoice(async () => {
    await slow;
    return 'Jetzt mit Ton.';
  });
  assert.equal(retryVoiceMessage(task.id, ev().id), null);
  // The bubble shows "Transcribing…" again; a second click while it runs does nothing.
  assert.equal(ev().kind === 'user' && ev().voice?.state, 'pending');
  assert.match(retryVoiceMessage(task.id, ev().id) ?? '', /already/);
  // A message sent meanwhile waits for the transcript, as after a new voice message.
  assert.notEqual(voice.voiceGate(task.id).before, undefined);
  release();
  await until(() => {
    const e = ev();
    return e.kind === 'user' && e.voice?.state === 'done';
  });
  assert.equal(ev().kind === 'user' && ev().text, 'Jetzt mit Ton.');
  assert.match(retryVoiceMessage(task.id, ev().id) ?? '', /transcribed already/);
  assert.match(retryVoiceMessage(task.id, 'nope') ?? '', /No such voice message/);
});

test('the recording itself decides whether it can be transcribed again', async () => {
  voice._resetVoice(async () => 'fine');
  const v = voice.saveVoice(wav(1), null);
  await voice.voiceResult(v.id);
  assert.equal(voice.retryVoice(v.id), false); // done
  assert.equal(voice.retryVoice('../../etc/passwd'), false);
  assert.equal(voice.retryVoice('00000000-0000-0000-0000-000000000000'), false);
});

test('what the agent reads after "Transcribe again"', () => {
  const done = { state: 'done' as const, text: 'Bitte deployen.' };
  // It read the failure note before: the transcript comes as a follow-up.
  assert.match(voice.retriedForAgent('', done, 'x', true), /^\[Taskdesk: the voice message whose transcription failed was transcribed again\. It says:\]\n\nBitte deployen\./);
  // It read nothing of it (silence, no typed text): the message as if it had worked the first time.
  assert.match(voice.retriedForAgent('', done, 'x', false), /^Bitte deployen\.\n\n\[Taskdesk: this came as a voice message/);
  assert.equal(voice.retriedForAgent('Hi', { state: 'failed', text: '', error: 'down' }, 'x', true), '');
});
