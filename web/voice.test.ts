// Voice messages on the web: when the mic asks the service again, and which message "Transcribe again" means.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { askSpeechAgain, retryableVoice } from './voice.ts';

test('the mic asks again soon while speech to text is missing, rarely once it works', () => {
  assert.equal(askSpeechAgain(0, 10_000, false), false);
  assert.equal(askSpeechAgain(0, 15_000, false), true);
  assert.equal(askSpeechAgain(0, 60_000, true), false);
  assert.equal(askSpeechAgain(0, 5 * 60_000, true), true);
});

test('"Transcribe again" means the newest failed or empty voice message', () => {
  const ev = (id: string, kind: string, state?: string, vid = id) => ({ id, kind, ...(state ? { voice: { id: vid, state } } : {}) });
  assert.equal(retryableVoice([ev('a', 'user')]), undefined);
  assert.equal(retryableVoice([ev('a', 'user', 'failed'), ev('b', 'user', 'done'), ev('c', 'agent')])?.id, 'a');
  assert.equal(retryableVoice([ev('a', 'user', 'failed'), ev('b', 'user', 'empty')])?.id, 'b');
  // Still uploading (no id yet) or still transcribing: nothing to do.
  assert.equal(retryableVoice([ev('a', 'user', 'failed', 'local'), ev('b', 'user', 'pending')]), undefined);
});
