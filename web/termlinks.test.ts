import { test } from 'node:test';
import assert from 'node:assert/strict';
import { linksIn, plainText, signInFrom } from './termlinks.ts';

// The output of `codex login --device-auth` (0.174), colors included.
const CODEX =
  'Welcome to Codex [v\x1b[90m0.174.0\x1b[0m]\r\n\r\nFollow these steps to sign in with ChatGPT using device code authorization:\r\n\r\n' +
  '1. Open this link in your browser and sign in to your account\r\n   \x1b[94mhttps://auth.openai.com/codex/device\x1b[0m\r\n\r\n' +
  '2. Enter this one-time code \x1b[90m(expires in 15 minutes)\x1b[0m\r\n   \x1b[94mAB12-CD34E\x1b[0m\r\n\r\n' +
  '\x1b[90mContinue only if you started this login in Codex. If a website or another person gave you this code, cancel.\x1b[0m\r\n';

test('device code sign-in: the link and the one-time code, colors removed', () => {
  assert.deepEqual(signInFrom(CODEX), { url: 'https://auth.openai.com/codex/device', code: 'AB12-CD34E' });
  assert.doesNotMatch(plainText(CODEX), /\x1b/);
});

test('a link without a code; localhost callbacks and plain output are no sign-in', () => {
  assert.deepEqual(signInFrom('Browser did not open? Visit https://claude.ai/oauth/authorize?x=1&y=2.\r\nPaste code here if prompted >'), { url: 'https://claude.ai/oauth/authorize?x=1&y=2' });
  assert.equal(signInFrom('Listening on http://localhost:1455/auth/callback'), null);
  assert.equal(signInFrom('$ ls\r\nREADME.md\r\n'), null);
});

test('the newest link counts; trailing punctuation is not part of a link', () => {
  assert.deepEqual(linksIn('see https://a.example/x, then https://b.example/y.'), ['https://a.example/x', 'https://b.example/y']);
  assert.equal(signInFrom('old https://a.example/1\nnew https://b.example/2')?.url, 'https://b.example/2');
});

test('GitHub CLI device sign-in: the code comes before the link', () => {
  const gh = '! First copy your one-time code: 1A2B-3C4D\r\nPress Enter to open https://github.com/login/device in your browser... ';
  assert.deepEqual(signInFrom(gh), { url: 'https://github.com/login/device', code: '1A2B-3C4D' });
});

test('an installer is never the sign-in page: the echoed command and script links are left out', () => {
  // The app's terminal echoes the command first (server/terminal.ts); an old build offered this link as "Open sign-in page".
  const install = '\x1b[2m$ curl -fsSL https://claude.ai/install.sh | bash\x1b[0m\r\nSetting up Claude Code...\r\n';
  assert.equal(signInFrom(install), null);
  assert.equal(signInFrom('Get it with https://example.com/install.sh now\n'), null);
  // The sign-in link that follows still counts.
  assert.equal(signInFrom(`${install}Visit https://claude.ai/oauth/authorize?code=true\n`)?.url, 'https://claude.ai/oauth/authorize?code=true');
});
