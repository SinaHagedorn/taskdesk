import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CONFIG_DIR, chainParent, placeConfigDir, sessionGrepScript, uuidNeedle } from './sessionfile.ts';

const SID = 'dbd9c994-bbff-48ea-bf5e-ad78928ce74a';
const TOOL_RESULT = '7968ff6c-0000-4000-8000-000000000001';
const SYNTHETIC = 'a7f796d3-0000-4000-8000-000000000002';
const MSG = '8a33472e-0000-4000-8000-000000000003';
const ATTACH = '4cab6e9b-0000-4000-8000-000000000004';

// A session after a stopped turn: Claude Code chained the next message to its own "No response requested." entry.
const lines = [
  { type: 'user', uuid: TOOL_RESULT, parentUuid: 'aaaaaaaa-0000-4000-8000-000000000000', message: { content: [{ type: 'tool_result' }] } },
  { type: 'queue-operation', operation: 'enqueue', sessionId: SID },
  { type: 'assistant', uuid: SYNTHETIC, parentUuid: TOOL_RESULT, message: { content: [{ type: 'text', text: 'No response requested.' }] } },
  { type: 'user', uuid: MSG, parentUuid: SYNTHETIC, message: { content: 'Please change it' } },
  { type: 'attachment', uuid: ATTACH, parentUuid: MSG },
].map((l) => JSON.stringify(l));

test('chainParent: the parent Claude Code wrote, not an entry that only names the uuid as its parent', () => {
  assert.equal(chainParent(lines.join('\n'), MSG), SYNTHETIC);
  // grep for the uuid also finds the child (its parentUuid): skipped.
  assert.equal(chainParent([lines[4], lines[3]].join('\n'), MSG), SYNTHETIC);
});

test('chainParent: profile noise and cut lines are skipped; missing entry is undefined; chain start is null', () => {
  assert.equal(chainParent(`Welcome to bash\n{"uuid":"${MSG}",\n${lines[3]}\n`, MSG), SYNTHETIC);
  assert.equal(chainParent(lines[0], MSG), undefined);
  assert.equal(chainParent('', MSG), undefined);
  assert.equal(chainParent(JSON.stringify({ type: 'user', uuid: MSG, parentUuid: null }), MSG), null);
});

test('sessionGrepScript: refuses ids and needles that are not plain', () => {
  assert.equal(sessionGrepScript('x; rm -rf ~', '"uuid":"a"'), null);
  assert.equal(sessionGrepScript(SID, `"uuid":"a'b"`), null);
  assert.equal(uuidNeedle('$(id)'), null);
  assert.equal(uuidNeedle(MSG), `"uuid":"${MSG}"`);
});

test('sessionGrepScript + chainParent find the entry in a real session file', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'td-sessfile-'));
  try {
    const dir = path.join(home, '.claude', 'projects', '-tmp-proj');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${SID}.jsonl`), lines.join('\n') + '\n');
    const script = sessionGrepScript(SID, uuidNeedle(MSG)!)!;
    const out = execFileSync('bash', ['-c', script], { encoding: 'utf8', env: { ...process.env, HOME: home } });
    assert.equal(out.trim().split('\n').length, 1, 'only the entry itself, not its child');
    assert.equal(chainParent(out, MSG), SYNTHETIC);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('sessionGrepScript reads where Claude Code keeps sessions: CLAUDE_CONFIG_DIR, ~/.claude, or the mirror of another place', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'td-sessfile-'));
  const put = (dir: string) => {
    fs.mkdirSync(path.join(dir, 'projects', '-tmp-proj'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'projects', '-tmp-proj', `${SID}.jsonl`), lines.join('\n') + '\n');
  };
  const run = (configDir: string, env: Record<string, string>) =>
    execFileSync('bash', ['-c', sessionGrepScript(SID, uuidNeedle(MSG)!, configDir)! + '; true'], { encoding: 'utf8', env: { PATH: process.env.PATH ?? '', HOME: home, ...env } });
  try {
    // A place: Claude Code there runs with the mirror as its config folder.
    put(path.join(home, '.taskdesk-mirror', 'claude'));
    assert.equal(chainParent(run(placeConfigDir('.taskdesk-mirror/claude'), {}), MSG), SYNTHETIC);
    assert.equal(run(CONFIG_DIR, {}), '', 'not in ~/.claude');
    // The person's computer with its own CLAUDE_CONFIG_DIR.
    const own = path.join(home, 'cfg');
    put(own);
    assert.equal(chainParent(run(CONFIG_DIR, { CLAUDE_CONFIG_DIR: own }), MSG), SYNTHETIC);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});
