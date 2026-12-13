// The test helper that keeps tests out of the system Keychain (#1883): the file key store is pinned, and macOS's
// `security` tool never runs. Only harmless reads are tried here, in case the guard ever stopped working.
import { keychainRuns } from './testkeychain.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, execSync, spawnSync } from 'node:child_process';

const NONE = 'taskdesk-test-never-there';

test('the file key store is pinned', () => {
  assert.equal(process.env.TASKDESK_KIT_SECRETS, 'file');
});

test("macOS's security tool never runs in a test: each try fails and is noted", () => {
  assert.throws(() => execFileSync('/usr/bin/security', ['find-generic-password', '-s', NONE], { stdio: 'ignore' }));
  assert.equal(spawnSync('security', ['find-internet-password', '-s', NONE]).status, 1);
  assert.equal(spawnSync('/bin/sh', ['-c', `security find-generic-password -s ${NONE}`]).status, 1);
  assert.throws(() => execSync(`security find-generic-password -s ${NONE}`, { stdio: 'ignore' }));
  // Emptied here, so this file does not fail at exit for the tries above.
  assert.deepEqual(keychainRuns.splice(0), ['find-generic-password', 'find-internet-password', 'a shell command', 'a shell command']);
});

test('other commands still run', () => {
  assert.equal(execFileSync(process.execPath, ['-e', 'process.stdout.write("ok")'], { encoding: 'utf8' }), 'ok');
  assert.equal(execSync('echo security-scan', { encoding: 'utf8' }).trim(), 'security-scan');
  assert.deepEqual(keychainRuns, []);
});
