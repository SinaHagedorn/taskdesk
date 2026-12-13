import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accessShown } from './tourcua.ts';

test('the permissions screen: only after a yes, and only where Cua Driver can be set up from here', () => {
  const off = { installed: false, accessibility: false, screenRecording: false };
  const on = { installed: true, accessibility: true, screenRecording: false };
  assert.equal(accessShown(true, on), true);
  assert.equal(accessShown(true, off), true); // a Mac: the yes installs it, the screen has Install too
  assert.equal(accessShown(true, null), true); // still loading: as before
  assert.equal(accessShown(null, on), true);
  assert.equal(accessShown(false, on), false); // a no skips it
  assert.equal(accessShown(true, 'none'), false); // the desktop app on a server: nothing to allow here
  assert.equal(accessShown(null, 'none'), false);
});
