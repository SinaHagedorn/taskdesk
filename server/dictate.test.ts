// Speech to text in the cloud: no text for silence, and a second try when a model skipped part of the speech.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.TASKDESK_MODE = 'server';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-dictate-'));
process.env.HOME = dir;
process.env.TASKDESK_DATA = path.join(dir, 'data');
delete process.env.TASKDESK_SECRET_OPENROUTER_KEY;
process.env.TASKDESK_SECRET_OPENAI_KEY = 'test-key';
const { speechSeconds, hasSpeech, looksCut, transcribe, guessLanguage, needsCleanup, whisperThreads } = await import('./dictate.ts');

/** A 16 kHz mono 16-bit WAV: `loud` seconds of a 220 Hz tone at about -10 dBFS, then `quiet` seconds of silence. */
function wav(loud: number, quiet = 0): Buffer {
  const n = Math.round((loud + quiet) * 16000);
  const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + n * 2, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(16000, 24);
  b.writeUInt32LE(32000, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < loud * 16000; i++) b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 220 * i) / 16000) * 10000), 44 + i * 2);
  return b;
}

const words = (n: number) => Array.from({ length: n }, (_, i) => `Wort${i}`).join(' ');

test('speechSeconds counts the loud part only', () => {
  const s = speechSeconds(wav(2, 3));
  assert.ok(s !== null && Math.abs(s - 2) < 0.1, String(s));
  assert.equal(hasSpeech(wav(0, 2)), false);
  assert.equal(hasSpeech(wav(1)), true);
  // Not a 16-bit WAV: unknown, counts as speech.
  assert.equal(speechSeconds(Buffer.from('RIFF....WAVE')), null);
});

test('looksCut: far too few words for the speech', () => {
  // The lost half of 2026-12-05: 8 words for about 8 s of speech is still normal; 6 words for 12 s is not.
  assert.equal(looksCut(words(30), 8), false);
  assert.equal(looksCut(words(6), 12.3), true);
  assert.equal(looksCut(words(2), 3), false); // short recordings are left alone
  assert.equal(looksCut('', null), false);
});

function fakeOpenAI(reply: Record<string, string>) {
  const calls: string[] = [];
  globalThis.fetch = (async (url: string, init: { body: FormData; headers: Record<string, string> }) => {
    if (url.endsWith('/chat/completions')) {
      calls.push('merge');
      if (reply.merge === undefined || reply.merge === 'FAIL') return new Response('busy', { status: 503 });
      return new Response(JSON.stringify({ choices: [{ message: { content: reply.merge } }] }), { status: 200 });
    }
    const model = String(init.body.get('model'));
    calls.push(model);
    // Each engine gets its own key.
    assert.equal(init.headers.authorization, url.includes('openrouter') ? 'Bearer or-key' : 'Bearer test-key');
    if (reply[model] === 'FAIL') return new Response('busy', { status: 503 });
    if (reply[model] === 'SLOW')
      return new Promise((_, no) => (init as unknown as { signal: AbortSignal }).signal.addEventListener('abort', () => no(new Error('timeout'))));
    return new Response(JSON.stringify({ text: reply[model] ?? '' }), { status: 200 });
  }) as typeof fetch;
  return calls;
}

test('a complete transcript: one call with gpt-transcribe', async () => {
  const calls = fakeOpenAI({ 'gpt-transcribe': words(40) });
  assert.equal(await transcribe(wav(12), 'auto'), words(40));
  assert.deepEqual(calls, ['gpt-transcribe']);
});

test('a cut transcript goes once more through the second model, the longer one wins', async () => {
  const calls = fakeOpenAI({ 'gpt-transcribe': 'Schick mir das bitte nochmal.', 'whisper-1': words(40) });
  assert.equal(await transcribe(wav(12), 'auto'), words(40));
  assert.deepEqual(calls, ['gpt-transcribe', 'whisper-1']);
});

test('the second model being no better keeps the first transcript', async () => {
  const calls = fakeOpenAI({ 'gpt-transcribe': 'Kurz.', 'whisper-1': '' });
  assert.equal(await transcribe(wav(12), 'auto'), 'Kurz.');
  assert.equal(calls.length, 2);
});

test('silence never goes to the cloud', async () => {
  const calls = fakeOpenAI({ 'gpt-transcribe': 'Dzień dobry.' });
  assert.equal(await transcribe(wav(0, 3), 'auto'), '');
  assert.equal(calls.length, 0);
});

const VOX = 'mistralai/voxtral-small-transcribe-3-0';

test('voice messages go to Voxtral on OpenRouter first; live dictation stays on gpt-transcribe', async () => {
  process.env.TASKDESK_SECRET_OPENROUTER_KEY = 'or-key';
  try {
    // gpt-transcribe starts at once as the backup; both transcripts are merged into one.
    let calls = fakeOpenAI({ [VOX]: words(40), 'gpt-transcribe': words(38), merge: `${words(39)} merged` });
    assert.equal(await transcribe(wav(12), 'auto', { person: null, voice: true }), `${words(39)} merged`);
    assert.deepEqual([...calls].sort(), ['gpt-transcribe', 'merge', VOX]);
    calls = fakeOpenAI({ 'gpt-transcribe': words(40) });
    assert.equal(await transcribe(wav(12), 'auto'), words(40));
    assert.deepEqual(calls, ['gpt-transcribe']);
  } finally {
    delete process.env.TASKDESK_SECRET_OPENROUTER_KEY;
  }
});

test('merge: same text, a failed or far too short merge keep Voxtral\'s transcript', async () => {
  process.env.TASKDESK_SECRET_OPENROUTER_KEY = 'or-key';
  try {
    let calls = fakeOpenAI({ [VOX]: words(40), 'gpt-transcribe': words(40).toUpperCase() + '.' });
    assert.equal(await transcribe(wav(12), 'auto', { voice: true }), words(40));
    assert.ok(!calls.includes('merge'));
    calls = fakeOpenAI({ [VOX]: words(40), 'gpt-transcribe': words(38), merge: 'FAIL' });
    assert.equal(await transcribe(wav(12), 'auto', { voice: true }), words(40));
    assert.ok(calls.includes('merge'));
    fakeOpenAI({ [VOX]: words(40), 'gpt-transcribe': words(38), merge: 'Kurz.' });
    assert.equal(await transcribe(wav(12), 'auto', { voice: true }), words(40));
  } finally {
    delete process.env.TASKDESK_SECRET_OPENROUTER_KEY;
  }
});

test('OpenRouter down: the voice message goes to OpenAI; a cut Voxtral transcript gets a second try there', async () => {
  process.env.TASKDESK_SECRET_OPENROUTER_KEY = 'or-key';
  try {
    let calls = fakeOpenAI({ [VOX]: 'FAIL', 'gpt-transcribe': words(40) });
    assert.equal(await transcribe(wav(12), 'auto', { voice: true }), words(40));
    assert.deepEqual([...calls].sort(), ['gpt-transcribe', VOX]);
    calls = fakeOpenAI({ [VOX]: 'Kurz.', 'gpt-transcribe': words(40) });
    assert.equal(await transcribe(wav(12), 'auto', { voice: true }), words(40));
    assert.deepEqual([...calls].sort(), ['gpt-transcribe', VOX]);
  } finally {
    delete process.env.TASKDESK_SECRET_OPENROUTER_KEY;
  }
});

test('without an OpenRouter key a voice message goes to OpenAI', async () => {
  const calls = fakeOpenAI({ 'gpt-transcribe': words(40) });
  assert.equal(await transcribe(wav(12), 'auto', { person: null, voice: true }), words(40));
  assert.deepEqual(calls, ['gpt-transcribe']);
});

test('Voxtral too slow: the backup that started with it answers', async () => {
  process.env.TASKDESK_SECRET_OPENROUTER_KEY = 'or-key';
  process.env.TASKDESK_VOICE_STT_WAIT_MS = '200';
  try {
    const calls = fakeOpenAI({ [VOX]: 'SLOW', 'gpt-transcribe': words(40) });
    const t0 = Date.now();
    const alive = setInterval(() => {}, 50); // AbortSignal.timeout does not hold the process open
    after(() => clearInterval(alive));
    assert.equal(await transcribe(wav(12), 'auto', { voice: true }), words(40));
    assert.ok(Date.now() - t0 < 2000);
    assert.equal(calls.length, 2);
  } finally {
    delete process.env.TASKDESK_SECRET_OPENROUTER_KEY;
    delete process.env.TASKDESK_VOICE_STT_WAIT_MS;
  }
});

test('a server with only an OpenRouter key dictates through it too', async () => {
  const oa = process.env.TASKDESK_SECRET_OPENAI_KEY;
  delete process.env.TASKDESK_SECRET_OPENAI_KEY;
  process.env.TASKDESK_SECRET_OPENROUTER_KEY = 'or-key';
  try {
    const calls = fakeOpenAI({ [VOX]: words(40) });
    assert.equal(await transcribe(wav(12), 'auto'), words(40));
    assert.deepEqual(calls, [VOX]);
  } finally {
    process.env.TASKDESK_SECRET_OPENAI_KEY = oa;
    delete process.env.TASKDESK_SECRET_OPENROUTER_KEY;
  }
});

test('guessLanguage: German, English, or unsure', () => {
  assert.equal(guessLanguage('Kannst du das bitte morgen erledigen und mir Bescheid geben?'), 'de');
  assert.equal(guessLanguage('Ich will den Pull Request heute mergen, also deploy auf Staging.'), 'de');
  assert.equal(guessLanguage('Can you please ship the fix today and tell the team?'), 'en');
  assert.equal(guessLanguage('Okay, Taskdesk.'), null);
  assert.equal(guessLanguage('Merge Staging Deploy Sentry Slack Linear'), null);
});

test('needsCleanup: only text with something to fix goes to the model', () => {
  // whisper's usual output: punctuated, no fillers
  assert.equal(needsCleanup('Kannst du das bitte morgen erledigen und mir Bescheid geben, ob das geklappt hat?'), false);
  assert.equal(needsCleanup('Wir treffen uns um 10 Uhr, um die neue Version zu besprechen.'), false);
  assert.equal(needsCleanup('Okay, dann mach bitte als nächstes einen PR.'), false);
  assert.equal(needsCleanup('Can you please ship the fix today and tell the team?'), false);
  // fillers, self-corrections, spoken lists, repeated words
  assert.equal(needsCleanup('Ähm, kannst du das bitte morgen erledigen?'), true);
  assert.equal(needsCleanup('So um, I think we should ship it.'), true);
  assert.equal(needsCleanup('Am Montag, nein, ich meine am Dienstag.'), true);
  assert.equal(needsCleanup('Erstens die Rechnung, zweitens der Termin.'), true);
  assert.equal(needsCleanup('We should ship the the fix today.'), true);
  assert.equal(needsCleanup('Also ich wollte fragen, ob das geht.'), true);
});

test('whisper-server gets no more threads than the machine has cores, and 8 at most', () => {
  assert.equal(whisperThreads(4), 4);
  assert.equal(whisperThreads(2), 2);
  assert.equal(whisperThreads(8), 8);
  assert.equal(whisperThreads(16), 8);
  assert.equal(whisperThreads(0), 1);
  assert.ok(whisperThreads() >= 1 && whisperThreads() <= 8);
});
