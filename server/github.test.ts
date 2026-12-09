// The setup checklist's GitHub step (github.ts): the login from `gh api user`, and the sign-in command.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GH_LOGIN_COMMAND, parseLogin } from './github.ts';

test('the login is a GitHub user name, nothing else', () => {
  assert.equal(parseLogin('octocat\n'), 'octocat');
  assert.equal(parseLogin('warning: something\nmy-name\n'), 'my-name');
  assert.equal(parseLogin(''), null);
  assert.equal(parseLogin('gh: To get started with GitHub CLI, please run:  gh auth login'), null);
  assert.equal(parseLogin('-bad'), null);
  assert.equal(parseLogin('a'.repeat(40)), null);
});

test('the sign-in is the web one (a one-time code), with git set up to use it', () => {
  assert.match(GH_LOGIN_COMMAND, /gh auth login .*--web/);
  assert.match(GH_LOGIN_COMMAND, /--scopes workflow/);
  assert.match(GH_LOGIN_COMMAND, /&& gh auth setup-git$/);
  assert.doesNotMatch(GH_LOGIN_COMMAND, /--with-token/);
  // No interactive questions: a fresh home would otherwise ask "Authenticate Git …? (Y/n)" and the tour hangs.
  assert.match(GH_LOGIN_COMMAND, /^GH_PROMPT_DISABLED=1 /);
});
