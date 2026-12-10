// runas.ts against a fake sudo and a fake wrapper (no root, no systemd): argv, env, secrets on stdin, exit codes,
// stop through the wrapper on kill and abort, and that the result fits the Agent SDK's spawnClaudeCodeProcess.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { type ChildProcess, spawnSync } from 'node:child_process';
import type { Options } from '@anthropic-ai/claude-agent-sdk';
import { attachCommand, claudeSpawnerFor, freeUnit, runAs, runAsCommand, stopRunAs, unitForTask, withRefusal, wrapperHasAgentKeys, wrapperHasEngineRelay, wrapperHasRelay, wrapperRefusal } from './runas.ts';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-runas-'));
const log = path.join(dir, 'log');
const person = { linuxUser: 'td-alice' };

before(() => {
  fs.mkdirSync(log);
  // sudo: records its own environment, then runs the command (sudo resets the env anyway; we check what we hand it).
  fs.writeFileSync(path.join(dir, 'sudo'), `#!/bin/bash\nenv > '${log}/sudo.env'\n[ "$1" = -n ] || { echo "no -n" >&2; exit 1; }\nshift\nexec "$@"\n`, { mode: 0o755 });
  // The wrapper: start reads the secrets, records everything and runs a few test behaviours by argv[0]; stop kills.
  fs.writeFileSync(
    path.join(dir, 'taskdesk-as'),
    `#!/bin/bash
L='${log}'
cmd=$1; shift
if [ "$cmd" = stop ]; then
  echo "$*" >> "$L/stop"
  [ -f "$L/$1.pid" ] && kill -TERM "$(cat "$L/$1.pid")" 2>/dev/null
  exit 0
fi
[ "$cmd" = start ] || { echo "unknown command" >&2; exit 2; }
user=$1 mode=$2 unit=$3; shift 3
n=0
printf '%s\\n' "$user" "$mode" "$unit" > "$L/$unit.args"
while [ $# -gt 0 ] && [ "$1" != -- ]; do
  case "$1" in --secrets) n=$2; shift 2 ;; *) printf '%s\\n' "$1" "$2" >> "$L/$unit.args"; shift 2 ;; esac
done
shift
printf '%s\\n' "$@" > "$L/$unit.argv"
: > "$L/$unit.secrets"
for ((i = 0; i < n; i++)); do IFS= read -r line; echo "$line" >> "$L/$unit.secrets"; done
case "$1" in
  echo) shift; echo "$*"; echo "to stderr" >&2 ;;
  cat) exec cat ;;
  exit) exit "$2" ;;
  refuse) echo "taskdesk-as: $2" >&2; exit 2 ;;
  sleep) sleep 30 & echo $! > "$L/$unit.pid"; wait ;;
esac
`,
    { mode: 0o755 },
  );
  process.env.TASKDESK_RUNAS_SUDO = path.join(dir, 'sudo');
  process.env.TASKDESK_RUNAS_WRAPPER = path.join(dir, 'taskdesk-as');
  process.env.TASKDESK_SECRET_TEST_KEY = 'service-secret';
});
after(() => fs.rmSync(dir, { recursive: true, force: true }));

function done(child: ChildProcess): Promise<{ code: number | null; out: string; err: string }> {
  let out = '';
  let err = '';
  child.stdout!.on('data', (d) => (out += d));
  child.stderr!.on('data', (d) => (err += d));
  return new Promise((resolve) => child.on('close', (code) => resolve({ code, out, err })));
}
const read = (f: string) => fs.readFileSync(path.join(log, f), 'utf8');
const waitFor = async (f: string) => {
  for (let i = 0; i < 100 && !fs.existsSync(path.join(log, f)); i++) await new Promise((r) => setTimeout(r, 30));
};

test('unitForTask: plain ids stay readable, odd or long ones get a hash and still match the wrapper rule', () => {
  assert.equal(unitForTask('a1b2c3d4'), 'td-task-a1b2c3d4');
  const odd = unitForTask('Foo_Bar/1');
  assert.match(odd, /^td-task-foo-bar-1-[0-9a-f]{10}$/);
  assert.notEqual(unitForTask('Foo_Bar/1'), unitForTask('foo-bar-1'));
  for (const id of ['x'.repeat(200), '___', 'ÄÖÜ', '-a-']) assert.match(unitForTask(id), /^td-[a-z0-9-]{1,60}$/);
});

test('runAs: argv, env, secrets on stdin (not argv, not sudo env), stdout/stderr and exit code pass through', async () => {
  const child = runAs(person, 'git', ['echo', 'hello', 'world'], {
    cwd: '/home/td-alice/Source',
    env: { ANTHROPIC_MODEL: 'opus', TASKDESK_SESSION: '1' },
    secrets: { GH_TOKEN: 'gh-secret', CLAUDE_CODE_OAUTH_TOKEN: 'claude-secret' },
    unit: 'td-task-t1',
  });
  assert.equal(child.unit, 'td-task-t1');
  const r = await done(child);
  assert.equal(r.code, 0);
  assert.equal(r.out, 'hello world\n');
  assert.equal(r.err, 'to stderr\n');
  assert.deepEqual(read('td-task-t1.args').trim().split('\n'), [
    'td-alice', 'git', 'td-task-t1', '--cwd', '/home/td-alice/Source', '--env', 'ANTHROPIC_MODEL=opus', '--env', 'TASKDESK_SESSION=1',
  ]);
  assert.equal(read('td-task-t1.argv'), 'echo\nhello\nworld\n');
  assert.equal(read('td-task-t1.secrets'), 'GH_TOKEN=gh-secret\nCLAUDE_CODE_OAUTH_TOKEN=claude-secret\n');
  const cmd = runAsCommand(person, 'git', ['x'], { cwd: '/', secrets: { GH_TOKEN: 'gh-secret' }, unit: 'td-x' });
  assert.ok(!cmd.args.join(' ').includes('gh-secret'));
  assert.deepEqual(cmd.args.slice(-4), ['--secrets', '1', '--', 'x']);
  const sudoEnv = read('sudo.env');
  assert.ok(!sudoEnv.includes('secret'), sudoEnv);
});

test('runAs: the rest of stdin reaches the command after the secrets; no --secrets without secrets', async () => {
  const child = runAs(person, 'claude', ['cat'], { cwd: '/tmp', secrets: { ANTHROPIC_API_KEY: 'k' }, unit: 'td-task-cat' });
  child.stdin!.end('line1\nline2\n');
  const r = await done(child);
  assert.equal(r.out, 'line1\nline2\n');
  assert.equal(read('td-task-cat.secrets'), 'ANTHROPIC_API_KEY=k\n');
  assert.ok(!runAsCommand(person, 'git', [], { cwd: '/' }).args.includes('--secrets'));
});

test('runAs: exit code of the command; generated unit names', async () => {
  const child = runAs(person, 'git', ['exit', '7'], { cwd: '/tmp' });
  assert.match(child.unit, /^td-run-[0-9a-f-]{12}$/);
  assert.equal((await done(child)).code, 7);
});

test('runAs: mode agy goes to the wrapper (the pinned Antigravity CLI there)', async () => {
  const child = runAs(person, 'agy', ['exit', '0'], { cwd: '/tmp', unit: 'td-task-agy1' });
  assert.equal((await done(child)).code, 0);
  assert.deepEqual(fs.readFileSync(path.join(log, 'td-task-agy1.args'), 'utf8').split('\n').slice(0, 3), ['td-alice', 'agy', 'td-task-agy1']);
});

test('runAs refuses bad input before anything runs', () => {
  const ok = { cwd: '/tmp' };
  assert.throws(() => runAs({ linuxUser: 'root' }, 'git', [], ok), /agent user/);
  assert.throws(() => runAs(person, 'shell' as never, [], ok), /mode/);
  assert.throws(() => runAs(person, 'git', [], { cwd: 'relative' }), /absolute/);
  assert.throws(() => runAs(person, 'git', [], { ...ok, unit: 'Task 1' }), /unit/);
  assert.throws(() => runAs(person, 'git', [], { ...ok, env: { CLAUDE_CODE_OAUTH_TOKEN: 'x' } }), /secret/);
  assert.throws(() => runAs(person, 'git', [], { ...ok, env: { TASKDESK_SECRET_X: 'x' } }), /secret/);
  assert.throws(() => runAs(person, 'git', [], { ...ok, env: { LD_PRELOAD: 'x' } }), /not allowed/);
  assert.throws(() => runAs(person, 'git', [], { ...ok, secrets: { AWS_SECRET: 'x' } }), /not allowed/);
  assert.throws(() => runAs(person, 'git', [], { ...ok, secrets: { GH_TOKEN: 'a\nB=c' } }), /newline/);
  assert.throws(() => runAs(person, 'git', [], { ...ok, secrets: { GH_TOKEN: '' } }), /empty/);
});

test('stopRunAs calls the wrapper; kill() on a runAs process stops its unit', async () => {
  fs.rmSync(path.join(log, 'stop'), { force: true });
  await stopRunAs('td-task-x');
  await stopRunAs('td-task-y', 'KILL');
  await assert.rejects(stopRunAs('bad unit'), /bad unit/);
  const child = runAs(person, 'git', ['sleep'], { cwd: '/tmp', unit: 'td-task-sleep' });
  const exit = done(child);
  await waitFor('td-task-sleep.pid');
  child.kill('SIGKILL');
  await exit;
  for (let i = 0; i < 100 && !read('stop').includes('td-task-sleep'); i++) await new Promise((r) => setTimeout(r, 30));
  assert.equal(read('stop'), 'td-task-x\ntd-task-y --signal KILL\ntd-task-sleep --signal KILL\n');
});

test('claudeSpawnerFor: fits the SDK, only allowed env goes along, tokens move to stdin, abort stops the unit', async () => {
  fs.rmSync(path.join(log, 'stop'), { force: true });
  const stderr: string[] = [];
  const spawner = claudeSpawnerFor(person, { cwd: '/home/td-alice/w', unit: 'td-task-abc', secrets: { GH_TOKEN: 'gh' }, onStderr: (d) => stderr.push(d) });
  const sdk: Options['spawnClaudeCodeProcess'] = spawner;
  assert.ok(sdk);
  const ac = new AbortController();
  const child = spawner({
    command: '/usr/local/bin/claude',
    args: ['sleep'],
    env: { CLAUDE_CODE_OAUTH_TOKEN: 'tok', CLAUDE_CODE_ENTRYPOINT: 'sdk-ts', TASKDESK_SECRET_X: 'no', TASKDESK_DATA: '/srv', HOME: '/home/taskdesk', MAX_THINKING_TOKENS: '9', NOPE: undefined },
    signal: ac.signal,
  });
  const exit = done(child);
  await waitFor('td-task-abc.pid');
  assert.deepEqual(read('td-task-abc.args').trim().split('\n'), ['td-alice', 'claude', 'td-task-abc', '--cwd', '/home/td-alice/w', '--env', 'CLAUDE_CODE_ENTRYPOINT=sdk-ts']);
  assert.equal(read('td-task-abc.secrets'), 'CLAUDE_CODE_OAUTH_TOKEN=tok\nGH_TOKEN=gh\n');
  assert.equal(read('td-task-abc.argv'), 'sleep\n');
  ac.abort();
  await exit;
  assert.equal(read('stop'), 'td-task-abc\n');
  const echo = claudeSpawnerFor(person, { cwd: '/tmp', unit: 'td-task-echo', secrets: {}, onStderr: (d) => stderr.push(d) });
  const e = echo({ command: 'claude', args: ['echo', 'hi'], env: {}, signal: new AbortController().signal });
  let out = '';
  e.stdout!.on('data', (d) => (out += d));
  await new Promise((r) => e.on('close', r));
  assert.equal(out, 'hi\n');
  assert.match(stderr.join(''), /to stderr\n$/);
  assert.ok(!read('td-task-echo.args').includes('--secrets'));
});

test('incognito: the box goes to the wrapper; a box only with the incognito modes; no GitHub token and no Taskdesk env in it', async () => {
  const cmd = runAsCommand(person, 'incognito', ['--version'], { cwd: '/home/user', unit: 'td-task-box1', box: 'task-box1' });
  assert.deepEqual(cmd.args.slice(2), ['start', 'td-alice', 'incognito', 'td-task-box1', '--cwd', '/home/user', '--box', 'task-box1', '--', '--version']);
  assert.throws(() => runAs(person, 'incognito', [], { cwd: '/home/user' }), /needs a box/);
  assert.throws(() => runAs(person, 'incognito-put', ['f'], { cwd: '/home/user' }), /needs a box/);
  assert.throws(() => runAs(person, 'claude', [], { cwd: '/tmp', box: 'task-box1' }), /only for the incognito/);
  assert.throws(() => runAs(person, 'incognito', [], { cwd: '/home/user', box: '../x' }), /bad box/);
  assert.throws(() => runAs(person, 'incognito', [], { cwd: '/home/user', box: 'Box' }), /bad box/);
  const spawner = claudeSpawnerFor(person, { cwd: '/home/user', unit: 'td-task-box2', secrets: { CLAUDE_CODE_OAUTH_TOKEN: 'tok', GH_TOKEN: 'gh' }, box: 'task-box2' });
  const e = spawner({ command: 'claude', args: ['echo', 'hi'], env: { TASKDESK_SESSION: '1', CLAUDE_CODE_ENTRYPOINT: 'sdk-ts', GH_TOKEN: 'gh2' }, signal: new AbortController().signal });
  e.stdout!.resume();
  await new Promise((r) => e.on('close', r));
  assert.deepEqual(read('td-task-box2.args').trim().split('\n'), ['td-alice', 'incognito', 'td-task-box2', '--cwd', '/home/user', '--box', 'task-box2', '--env', 'CLAUDE_CODE_ENTRYPOINT=sdk-ts']);
  assert.equal(read('td-task-box2.secrets'), 'CLAUDE_CODE_OAUTH_TOKEN=tok\n');
});

test('a refusal of the wrapper (exit 2) keeps its reason, and the turn error names it', async () => {
  let err = '';
  const spawn = claudeSpawnerFor(person, { cwd: '/home/td-alice', unit: 'td-task-refused', secrets: {}, onStderr: (d) => (err += d) });
  const child = spawn({ command: 'claude', args: ['refuse', '--cwd does not exist: /home/td-alice/gone'], env: {}, signal: new AbortController().signal });
  const code = await new Promise<number | null>((r) => child.once('close', (c) => r(c)));
  assert.equal(code, 2);
  assert.equal(wrapperRefusal(err), '--cwd does not exist: /home/td-alice/gone');
  const error = withRefusal('Claude Code process exited with code 2', wrapperRefusal(err));
  assert.equal(error, "Claude Code process exited with code 2: the server's run-as wrapper refused to start it (--cwd does not exist: /home/td-alice/gone).");
  // Not a bare crash any more: Taskdesk does not try the same refusal again.
  const { crashRetryDelay } = await import('./runner.ts');
  assert.equal(crashRetryDelay('Claude Code process exited with code 2', 1, 2), 30);
  assert.equal(crashRetryDelay(error, 1, 2), null);
});

test('wrapperRefusal / withRefusal: only the line of the wrapper, only for exit code 2', () => {
  assert.equal(wrapperRefusal(''), null);
  assert.equal(wrapperRefusal('some Claude Code output\n'), null);
  assert.equal(wrapperRefusal('x\ntaskdesk-as: first\ntaskdesk-as: --env key not allowed: FOO\n'), '--env key not allowed: FOO');
  assert.equal(withRefusal('Claude Code process exited with code 1', 'x'), 'Claude Code process exited with code 1');
  assert.equal(withRefusal('Claude Code process exited with code 2', null), 'Claude Code process exited with code 2');
  assert.match(withRefusal('Claude Code process exited with code 2.', 'person not allowed: td-bob'), /refused to start it \(person not allowed: td-bob\)\.$/);
});

test('freeUnit: waits for the session before; one that keeps running is stopped, so the name is free for the next', async () => {
  const keep = setInterval(() => {}, 1000); // freeUnit's timers are unref'd: keep the test's event loop alive
  let stops = 0;
  const stop = async () => void stops++;
  assert.equal(await freeUnit(undefined, stop, 20), false, 'no session before: nothing to wait for');
  assert.equal(await freeUnit(Promise.resolve(), stop, 20), false, 'ended in time: no stop');
  assert.equal(stops, 0);
  // Claude Code keeps its session alive after its run ended (a background shell): the stop ends it.
  let end!: () => void;
  const before = new Promise<void>((r) => (end = r));
  const stopping = async () => {
    stops++;
    end();
  };
  assert.equal(await freeUnit(before, stopping, 20), true);
  assert.equal(stops, 1);
  // A stop that fails does not hang the next turn.
  assert.equal(await freeUnit(new Promise<void>(() => {}), () => Promise.reject(new Error('no')), 20), true);
  clearInterval(keep);
});

test('relay: --relay for the modes claude, codex and agy, right before argv; attach takes a unit and an offset; the wrapper check', () => {
  const cmd = runAsCommand(person, 'claude', ['-p'], { cwd: '/home/td-alice', unit: 'td-task-r1', secrets: { CLAUDE_CODE_OAUTH_TOKEN: 'tok' }, relay: true });
  assert.deepEqual(cmd.args.slice(-4), ['1', '--relay', '--', '-p']);
  assert.ok(!cmd.args.includes('tok'));
  assert.throws(() => runAsCommand(person, 'pty', [], { cwd: '/home/td-alice', relay: true }), /no relay for mode pty/);
  assert.deepEqual(runAsCommand(person, 'codex', ['exec'], { cwd: '/home/td-alice', unit: 'td-task-r1', relay: true }).args.slice(-3), ['--relay', '--', 'exec']);
  assert.deepEqual(runAsCommand(person, 'agy', ['acp'], { cwd: '/home/td-alice', unit: 'td-task-r1', relay: true }).args.slice(-3), ['--relay', '--', 'acp']);
  assert.deepEqual(attachCommand('td-task-r1', 1234).args.slice(-3), ['attach', 'td-task-r1', '1234']);
  assert.throws(() => attachCommand('../x', 0), /bad unit/);
  assert.throws(() => attachCommand('td-task-r1', -1), /bad offset/);
  assert.throws(() => attachCommand('td-task-r1', 1.5), /bad offset/);
  const w = path.join(dir, 'wrapper-relay');
  const r = path.join(dir, 'relay.mjs');
  fs.writeFileSync(w, 'case "$1" in\n    --relay)\n');
  assert.equal(wrapperHasRelay(w, r), false, 'no relay file');
  fs.writeFileSync(r, '');
  assert.equal(wrapperHasRelay(w, r), true);
  assert.equal(wrapperHasRelay(path.join(dir, 'taskdesk-as'), r), false, 'an older wrapper');
  assert.equal(wrapperHasEngineRelay(w, r), false, 'a wrapper with --relay only for claude');
  // The real wrapper of this checkout has it for Codex and agy.
  assert.equal(wrapperHasEngineRelay(path.join(import.meta.dirname, '..', 'deploy', 'taskdesk-as'), r), true);
});

test('agent keys: an agent mode (agy, acp-*) may get its own API key as a secret, no other mode, never a reserved name', () => {
  const key = (mode: Parameters<typeof runAsCommand>[1], k: string) => () => runAsCommand(person, mode, [], { cwd: '/', secrets: { [k]: 'v' }, unit: 'td-x' });
  assert.doesNotThrow(key('acp-kiro', 'KIRO_API_KEY'));
  assert.doesNotThrow(key('agy', 'GEMINI_API_KEY'));
  assert.equal(key('acp-kiro', 'KIRO_API_KEY')().stdinPrefix, 'KIRO_API_KEY=v\n');
  for (const k of ['KIRO_API_KEY', 'GEMINI_API_KEY']) assert.throws(key('claude', k), /not allowed/);
  for (const k of ['OPENROUTER_API_KEY', 'AWS_SESSION_TOKEN', 'TASKDESK_SECRET_X_KEY', 'LD_PRELOAD', 'PATH', 'NODE_AUTH_TOKEN']) assert.throws(key('acp-kiro', k), /not allowed/, k);
  assert.ok(!key('acp-kiro', 'KIRO_API_KEY')().args.join(' ').includes('=v'));
});

test('the wrapper\'s secret shim: the same rule as runas.ts, in bash (deploy/taskdesk-as SECRET_SHIM)', () => {
  const src = fs.readFileSync(new URL('../deploy/taskdesk-as', import.meta.url), 'utf8');
  const shim = /^SECRET_SHIM='([\s\S]*?)'$/m.exec(src)?.[1];
  assert.ok(shim, 'SECRET_SHIM not found');
  const shimRun = (agent: 0 | 1, line: string) =>
    spawnSync('/bin/bash', ['-c', shim, 'shim', '1', String(agent), '/bin/sh', '-c', 'echo "$KIRO_API_KEY$GH_TOKEN$OPENROUTER_API_KEY"'], { input: `${line}\n`, encoding: 'utf8', env: { PATH: '/usr/bin:/bin' } });
  assert.equal(shimRun(1, 'KIRO_API_KEY=k1').stdout, 'k1\n');
  assert.equal(shimRun(0, 'GH_TOKEN=g').stdout, 'g\n');
  assert.equal(shimRun(0, 'KIRO_API_KEY=k1').status, 2);
  assert.equal(shimRun(1, 'OPENROUTER_API_KEY=o').status, 2);
  assert.equal(shimRun(1, 'LD_PRELOAD=/x').status, 2);
  assert.equal(shimRun(1, 'KIRO_API_KEY=').status, 2);
});

test('wrapperHasAgentKeys: the deployed wrapper has the agent-key shim; an older one does not', () => {
  assert.equal(wrapperHasAgentKeys(new URL('../deploy/taskdesk-as', import.meta.url).pathname), true);
  const old = path.join(os.tmpdir(), `td-old-wrapper-${process.pid}`);
  fs.writeFileSync(old, "SECRET_SHIM='n=$1; shift; i=0'\n");
  assert.equal(wrapperHasAgentKeys(old), false);
  assert.equal(wrapperHasAgentKeys('/nonexistent/taskdesk-as'), false);
  fs.rmSync(old);
});
