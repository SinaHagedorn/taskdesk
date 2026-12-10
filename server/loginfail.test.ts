import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loginFailure } from './loginfail.ts';

test('no Claude login at all: no model connected, never "expired"', () => {
  for (const server of [false, true]) {
    const f = loginFailure(server, false);
    assert.equal(f.noModel, true);
    assert.equal(f.login, false);
    assert.doesNotMatch(f.text, /expired|rejected/i);
    assert.match(f.text, /No AI model is connected yet/);
  }
});

test('a login that was there and broke', () => {
  assert.deepEqual(
    [loginFailure(false, true).login, loginFailure(false, true).noModel, /expired/.test(loginFailure(false, true).text)],
    [true, false, true],
  );
  const s = loginFailure(true, true);
  assert.equal(s.login, true);
  assert.equal(s.noModel, false);
  assert.match(s.text, /rejected the token/);
});
