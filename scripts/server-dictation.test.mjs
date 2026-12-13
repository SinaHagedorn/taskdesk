// The root side of "Install local dictation" (scripts/server/dictation.sh), without root: its functions sourced with
// TD_DICTATION_LIB=1 (the request word, the env file) and the units' text.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('./server/dictation.sh', import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'td-dict-sh-'));
// dictation.sh runs on the Linux server only and uses GNU mv and dd, which a Mac does not have.
const skip = process.platform === 'darwin' && 'needs the GNU tools of the Linux server';

/** Runs `fn args...` from dictation.sh in bash with extra env; returns its output. */
function runEnv(env, fn, ...args) {
  return execFileSync('bash', ['-c', `TD_DICTATION_LIB=1 . "$0"; ${fn} "$@"`, SCRIPT, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...env } });
}

/** Runs `fn args...` from dictation.sh in bash; returns its output. */
function run(fn, ...args) {
  return execFileSync('bash', ['-c', `TD_DICTATION_LIB=1 . "$0"; ${fn} "$@"`, SCRIPT, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

test('take_request: only the word install, read once and deleted', { skip }, () => {
  const data = path.join(tmp, 'd1');
  fs.mkdirSync(path.join(data, 'dictation'), { recursive: true });
  const req = path.join(data, 'dictation', 'request');
  fs.writeFileSync(req, 'install\n');
  assert.equal(run('take_request', data), 'install');
  assert.ok(!fs.existsSync(req), 'deleted');
  fs.writeFileSync(req, 'install; rm -rf /\n');
  assert.equal(run('take_request', data), '', 'anything else is not taken');
  assert.ok(!fs.existsSync(req));
  fs.writeFileSync(req, '$(touch /tmp/x)');
  assert.equal(run('take_request', data), '');
  assert.equal(run('take_request', data), '', 'no file: nothing');
});

test('take_request: never through a link', { skip }, () => {
  const data = path.join(tmp, 'd2');
  fs.mkdirSync(path.join(data, 'dictation'), { recursive: true });
  const target = path.join(tmp, 'target');
  fs.writeFileSync(target, 'install\n');
  fs.symlinkSync(target, path.join(data, 'dictation', 'request'));
  assert.equal(run('take_request', data), '');
  assert.equal(fs.readFileSync(target, 'utf8'), 'install\n', 'the target stays');
  assert.ok(!fs.existsSync(path.join(data, 'dictation', 'request')), 'the link itself is gone');
  // A link where the folder belongs: refused, moved aside (so the path unit does not start again), exit 0, failed.
  const linked = path.join(tmp, 'd3');
  const state = path.join(tmp, 'state3');
  fs.mkdirSync(linked);
  fs.mkdirSync(state);
  fs.writeFileSync(path.join(data, 'dictation', 'request'), 'install\n');
  fs.symlinkSync(path.join(data, 'dictation'), path.join(linked, 'dictation'));
  assert.equal(runEnv({ TASKDESK_DICTATION_STATE: state }, 'take_request', linked), '');
  assert.ok(!fs.existsSync(path.join(linked, 'dictation')), 'moved aside');
  assert.ok(fs.readdirSync(linked).some((n) => n.startsWith('dictation.refused.')));
  assert.equal(fs.readFileSync(path.join(data, 'dictation', 'request'), 'utf8'), 'install\n', 'the link target stays');
  assert.equal(JSON.parse(fs.readFileSync(path.join(state, 'status.json'), 'utf8')).state, 'failed');
  // No request folder: nothing, quietly.
  assert.equal(run('take_request', path.join(tmp, 'nothing-here')), '');
});

test('take_request: a folder named request is moved aside, so the path unit stops', { skip }, () => {
  const data = path.join(tmp, 'd4');
  fs.mkdirSync(path.join(data, 'dictation', 'request'), { recursive: true });
  fs.writeFileSync(path.join(data, 'dictation', 'request', 'x'), 'keep');
  assert.equal(run('take_request', data), '');
  assert.ok(!fs.existsSync(path.join(data, 'dictation', 'request')));
  const aside = fs.readdirSync(path.join(data, 'dictation')).find((n) => n.startsWith('.request.refused.'));
  assert.ok(aside);
  assert.equal(fs.readFileSync(path.join(data, 'dictation', aside, 'x'), 'utf8'), 'keep', 'nothing in it deleted');
});

test('fetch_model: every step in the user\'s folder runs as the service user', { skip }, () => {
  const src = fs.readFileSync(SCRIPT, 'utf8');
  const body = src.slice(src.indexOf('fetch_model() {'), src.indexOf('\n}\n', src.indexOf('fetch_model() {')));
  for (const line of body.split('\n').slice(1)) {
    for (const cmd of ['sha256sum', 'mv ', 'rm ', 'curl']) {
      if (line.includes(cmd)) assert.match(line, new RegExp(`as_user ${cmd.trim()}`), line);
    }
    assert.doesNotMatch(line, /\[ -[fe] /, `no test by root: ${line}`);
  }
  // It works (as_user replaced by a plain run for the test): good file in place, a bad one never stays.
  const home = path.join(tmp, 'home5');
  const models = path.join(home, '.taskdesk', 'models');
  fs.mkdirSync(models, { recursive: true });
  const src5 = path.join(tmp, 'model.bin');
  fs.writeFileSync(src5, 'model');
  const sha = execFileSync('sha256sum', [src5], { encoding: 'utf8' }).split(' ')[0];
  const fm = (s) => runEnv({ TASKDESK_HOME: home }, 'as_user() { "$@"; }; fetch_model', `file://${src5}`, 'm.bin', s);
  fm(sha);
  assert.equal(fs.readFileSync(path.join(models, 'm.bin'), 'utf8'), 'model');
  assert.throws(() => fm('0'.repeat(64)), 'a wrong checksum fails');
  assert.deepEqual(fs.readdirSync(models), ['m.bin'], 'no .part left');
});

test('env_on: TASKDESK_DICTATION=1 once; says was-off only when it was 0', () => {
  const env = path.join(tmp, 'env');
  fs.writeFileSync(env, 'TASKDESK_MODE=server\nTASKDESK_DICTATION=0\nFOO=bar\n');
  assert.equal(run('env_on', env).trim(), 'was-off');
  assert.equal(fs.readFileSync(env, 'utf8'), 'TASKDESK_MODE=server\nFOO=bar\nTASKDESK_DICTATION=1\n');
  assert.equal(fs.statSync(env).mode & 0o777, 0o600);
  assert.equal(run('env_on', env).trim(), '', 'already on: nothing');
  fs.writeFileSync(env, 'FOO=bar\n');
  assert.equal(run('env_on', env).trim(), '', 'on by default: no restart needed');
  assert.equal(fs.readFileSync(env, 'utf8'), 'FOO=bar\nTASKDESK_DICTATION=1\n');
  fs.writeFileSync(env, 'TASKDESK_DICTATION=1\nTASKDESK_DICTATION="0"\n');
  assert.equal(run('env_on', env).trim(), 'was-off', 'the last line wins, quotes too');
  assert.equal(fs.readFileSync(env, 'utf8'), 'TASKDESK_DICTATION=1\n');
});

test('units and install-server.sh: the request path, root, the deploy checkout', () => {
  const unit = fs.readFileSync(new URL('../deploy/taskdesk-dictation.service', import.meta.url), 'utf8');
  assert.match(unit, /^User=root$/m);
  assert.match(unit, /^ExecStart=@CHECKOUT@\/scripts\/server\/dictation\.sh --from-request @DATA@$/m);
  const pathUnit = fs.readFileSync(new URL('../deploy/taskdesk-dictation.path', import.meta.url), 'utf8');
  assert.match(pathUnit, /^PathExists=@DATA@\/dictation\/request$/m);
  const inst = fs.readFileSync(new URL('./install-server.sh', import.meta.url), 'utf8');
  assert.match(inst, /taskdesk-dictation\.path/);
  // Run from the root-owned checkout install-server.sh itself runs from, never the service user's copy ($APP).
  assert.match(inst, /"\$ROOT\/scripts\/server\/dictation\.sh" build/);
  // The pinned whisper.cpp lives in one place only.
  assert.doesNotMatch(inst, /WHISPER_COMMIT=/);
});
