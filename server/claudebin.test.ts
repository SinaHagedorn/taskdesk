import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fixedPlaces, isExecutable, resolveClaudeIn } from './claudebin.ts';

const has = (set: string[]) => (p: string) => set.includes(p);

test('TASKDESK_CLAUDE wins, then the fixed places, then the PATH', () => {
  const base = { env: {}, home: '/home/alex', server: false, pathVar: '/usr/bin:/home/alex/.nvm/versions/node/v22/bin' };
  assert.equal(resolveClaudeIn({ ...base, env: { TASKDESK_CLAUDE: '/opt/x/claude' }, exec: has([]) }), '/opt/x/claude');
  assert.equal(resolveClaudeIn({ ...base, exec: has(['/home/alex/.local/bin/claude', '/home/alex/.nvm/versions/node/v22/bin/claude']) }), '/home/alex/.local/bin/claude');
  // nvm, volta, bun, mise or npm: only on the PATH.
  assert.equal(resolveClaudeIn({ ...base, exec: has(['/home/alex/.nvm/versions/node/v22/bin/claude']) }), '/home/alex/.nvm/versions/node/v22/bin/claude');
  assert.equal(resolveClaudeIn({ ...base, pathVar: '/home/alex/.volta/bin:/home/alex/.bun/bin', exec: has(['/home/alex/.bun/bin/claude']) }), '/home/alex/.bun/bin/claude');
  assert.equal(resolveClaudeIn({ ...base, exec: has([]) }), null);
});

test('relative PATH entries are never used', () => {
  assert.equal(resolveClaudeIn({ env: {}, home: '/h', server: true, pathVar: '.:bin::/usr/bin', exec: has(['bin/claude', 'claude']) }), null);
});

test('the server has no Homebrew place; the computer has', () => {
  assert.ok(!fixedPlaces('/h', true).includes('/opt/homebrew/bin/claude'));
  assert.ok(fixedPlaces('/h', false).includes('/opt/homebrew/bin/claude'));
  assert.equal(fixedPlaces('/h', false)[0], '/h/.local/bin/claude');
});

test('isExecutable: a file with x, not a folder or a plain file', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-claudebin-'));
  try {
    const x = path.join(dir, 'claude');
    fs.writeFileSync(x, '#!/bin/sh\n', { mode: 0o755 });
    const plain = path.join(dir, 'plain');
    fs.writeFileSync(plain, '', { mode: 0o644 });
    assert.equal(isExecutable(x), true);
    assert.equal(isExecutable(plain), false);
    assert.equal(isExecutable(dir), false);
    assert.equal(isExecutable(path.join(dir, 'none')), false);
    // The real resolver with the PATH lookup finds it there.
    assert.equal(resolveClaudeIn({ env: {}, home: '/nowhere', server: true, pathVar: dir, exec: isExecutable }), x);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
