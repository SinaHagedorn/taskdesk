import { test } from 'node:test';
import assert from 'node:assert/strict';
import { here, hubLabel, isServerMode, linkTarget, setMode, theHub } from './mode.ts';

test('texts name the Mac by default and the server in server mode', () => {
  assert.deepEqual([isServerMode(), here(), theHub(), hubLabel(), linkTarget()], [false, 'this computer', 'the computer', 'This computer', 'your browser']);
  setMode('server', 'myserver');
  assert.deepEqual([isServerMode(), here(), theHub(), hubLabel(), linkTarget()], [true, 'this server', 'the server', 'myserver', 'the server browser']);
  setMode('mac');
  assert.equal(here(), 'this computer');
});
