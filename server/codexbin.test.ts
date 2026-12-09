// codexBin (providers.ts): the Codex CLI is looked for once, not on every call.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { codexBin, resetCodexBin } from './providers.ts';

test('a found Codex CLI is kept: the next calls do not scan the disk again', () => {
  resetCodexBin();
  const scan = mock.method(fs, 'readdirSync');
  try {
    const first = codexBin();
    const scans = scan.mock.callCount();
    assert.equal(codexBin(), first);
    assert.equal(codexBin(), first);
    assert.equal(scan.mock.callCount(), scans);
  } finally {
    scan.mock.restore();
    resetCodexBin();
  }
});

test('a miss is kept too, for a while', () => {
  resetCodexBin();
  const scan = mock.method(fs, 'readdirSync', () => { throw new Error('ENOENT'); });
  const exists = mock.method(fs, 'existsSync', () => false);
  try {
    assert.equal(codexBin(), null);
    const scans = scan.mock.callCount();
    assert.equal(codexBin(), null);
    assert.equal(scan.mock.callCount(), scans);
  } finally {
    scan.mock.restore();
    exists.mock.restore();
    resetCodexBin();
  }
});

test('a removed Codex CLI makes the next call look again', () => {
  resetCodexBin();
  const first = codexBin();
  if (!first) return; // no Codex here to remove
  const exists = mock.method(fs, 'existsSync', (p: fs.PathLike) => String(p) !== first && fs.statSync(p, { throwIfNoEntry: false }) !== undefined);
  const scan = mock.method(fs, 'readdirSync');
  try {
    assert.notEqual(codexBin(), first);
    assert.ok(scan.mock.callCount() > 0);
  } finally {
    scan.mock.restore();
    exists.mock.restore();
    resetCodexBin();
  }
});
