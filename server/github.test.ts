// The setup checklist's GitHub step (github.ts): the login from `gh api user`, and the sign-in command.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GH_LOGIN_CARD, ghLoginCommand, parseLogin, refreshArgs } from './github.ts';

test('the login is a GitHub user name, nothing else', () => {
  assert.equal(parseLogin('octocat\n'), 'octocat');
  assert.equal(parseLogin('warning: something\nmy-name\n'), 'my-name');
  assert.equal(parseLogin(''), null);
  assert.equal(parseLogin('gh: To get started with GitHub CLI, please run:  gh auth login'), null);
  assert.equal(parseLogin('-bad'), null);
  assert.equal(parseLogin('a'.repeat(40)), null);
});

test('the sign-in goes through Taskdesk\'s GitHub App, never the GitHub CLI\'s own login with its broad scopes', () => {
  const cmd = ghLoginCommand();
  assert.match(cmd, /\/kit\/bin\/taskdesk' github login$/);
  assert.doesNotMatch(cmd, /gh auth login|--scopes/);
  assert.equal(GH_LOGIN_CARD, 'taskdesk github login');
});

test('refresh signs out non-app GitHub logins only on a server, never on the person\'s own computer', () => {
  assert.deepEqual(refreshArgs(true), ['github', 'refresh', '--quiet', '--only-app']);
  assert.deepEqual(refreshArgs(false), ['github', 'refresh', '--quiet']);
});
