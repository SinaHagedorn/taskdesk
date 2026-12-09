// `claude auth status` decides whether a Claude login counts as ready (Mac mode): a name left in ~/.claude.json after
// the token expired must not let the first-start tour end.
import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { claudeLoginWorks, invalidateClaudeLogin, parseAuthStatus } from './modelready.ts';

test('auth status: logged in or out as the CLI says', () => {
  assert.equal(parseAuthStatus('{"loggedIn":true,"authMethod":"oauth_token"}'), true);
  assert.equal(parseAuthStatus('{\n  "loggedIn": false,\n  "authMethod": "none"\n}'), false);
});

test('auth status: no usable answer is null (the caller then goes by "configured")', () => {
  assert.equal(parseAuthStatus(''), null);
  assert.equal(parseAuthStatus('error: unknown command auth'), null);
  assert.equal(parseAuthStatus('{"loggedIn":"yes"}'), null);
  assert.equal(parseAuthStatus('{}'), null);
});

test('a completed browser sign-in clears the cached signed-out status', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'taskdesk-auth-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const cli = path.join(dir, 'claude');
  const status = path.join(dir, 'status');
  await fs.writeFile(cli, '#!/bin/sh\ncat "$(dirname "$0")/status"\n', { mode: 0o700 });
  await fs.writeFile(status, '{"loggedIn":false}');
  assert.equal(await claudeLoginWorks(cli), false);
  await fs.writeFile(status, '{"loggedIn":true}');
  assert.equal(await claudeLoginWorks(cli), false);
  invalidateClaudeLogin();
  assert.equal(await claudeLoginWorks(cli), true);
});
