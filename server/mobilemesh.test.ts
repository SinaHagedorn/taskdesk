// The phone apps' Settings › Environments: which mesh and place calls the phone listener lets through.
import test from 'node:test';
import assert from 'node:assert/strict';
import { allowed } from './mobile.ts';

test('the phone may list, add, rename and remove its person\'s network devices', () => {
  assert.equal(allowed('GET', ['api', 'mesh']), true);
  assert.equal(allowed('POST', ['api', 'mesh', 'join']), true);
  assert.equal(allowed('DELETE', ['api', 'mesh', 'devices', '7']), true);
  assert.equal(allowed('GET', ['api', 'mesh', 'join']), false);
  assert.equal(allowed('POST', ['api', 'mesh', 'devices', '7']), true); // Rename
  assert.equal(allowed('POST', ['api', 'mesh', 'devices']), false);
  assert.equal(allowed('DELETE', ['api', 'mesh', 'devices']), false);
});

