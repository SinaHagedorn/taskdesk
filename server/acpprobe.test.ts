// ACP agents with several people on the machine: every start goes through the run-as wrapper (also when the mode says
// computer, fail closed), each person's learned models and options stay in their own file, and a status check starts
// an agent as a person only once they use it (acpprobe.ts).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-acpprobe-'));
const data = path.join(dir, 'data');
const homes = path.join(dir, 'home');
fs.mkdirSync(data, { recursive: true });
for (const u of ['td-sam', 'td-kim']) fs.mkdirSync(path.join(homes, u), { recursive: true });
process.env.TASKDESK_DATA = data;
process.env.HOME = dir;
process.env.TASKDESK_MOBILE = '0';
process.env.TASKDESK_PEOPLE_HOME = homes;
delete process.env.TASKDESK_MODE;
// sudo runs the command; the fake wrapper prints what it was asked to run.
fs.writeFileSync(path.join(dir, 'sudo'), '#!/bin/bash\n[ "$1" = -n ] || exit 1\nshift\nexec "$@"\n', { mode: 0o755 });
fs.writeFileSync(path.join(dir, 'taskdesk-as'), '#!/bin/bash\necho "wrapper $*"\n', { mode: 0o755 });
process.env.TASKDESK_RUNAS_SUDO = path.join(dir, 'sudo');
process.env.TASKDESK_RUNAS_WRAPPER = path.join(dir, 'taskdesk-as');
const person = (id: string) => ({ id, name: id, logins: [`${id}@example.com`], linuxUser: `td-${id}`, admin: false, git: { name: id, email: `${id}@example.com` }, gateway: { port: 1 }, accountOrder: [], allowAgentWake: 'notify' });
fs.writeFileSync(path.join(data, 'people.json'), JSON.stringify({ people: [person('sam'), person('kim')] }));

const { acpRun, learnedAll, mayProbe, openAgent, remember } = await import('./acpprobe.ts');
const { agentSpec } = await import('./acpagents.ts');
after(() => fs.rmSync(dir, { recursive: true, force: true }));

const spec = agentSpec('opencode')!;
const session = { configOptions: [{ id: 'model', category: 'model', type: 'select', currentValue: 'big', options: [{ value: 'big', name: 'Sam plan model' }] }] };

test('several people: the agent starts only through the wrapper, in its own mode, as the person', async () => {
  const r = await acpRun(spec, 'sam', ['--version']);
  assert.match(r.out, /^wrapper /);
  assert.match(r.out, /\bacp-opencode\b/);
  assert.match(r.out, /\btd-sam\b/);
  // Nobody to run as: refused, never started as the service's user.
  const none = await acpRun(spec, null, ['--version']);
  assert.equal(none.ok, false);
});

test('learned models and options are per person: Kim never sees what Sam\'s sign-in offers', () => {
  remember(spec, session, '', 'sam');
  assert.deepEqual(learnedAll('sam').opencode.models, [{ id: 'big', label: 'Sam plan model' }]);
  assert.equal(learnedAll('kim').opencode, undefined);
  assert.ok(fs.existsSync(path.join(data, 'acp-options', 'sam.json')));
  assert.ok(!fs.existsSync(path.join(data, 'acp-options', 'kim.json')));
  assert.equal(fs.statSync(path.join(data, 'acp-options', 'sam.json')).mode & 0o077, 0);
  // A name that is no plain id never becomes a path.
  remember(spec, session, '', '../x');
  assert.ok(!fs.existsSync(path.join(data, 'x.json')));
});

test('a status check starts the agent only for people who use it', () => {
  // Sam ran it before (learned); Kim never: no process as Kim until Kim signs in or adds it.
  assert.equal(mayProbe(spec, 'sam'), true);
  assert.equal(mayProbe(spec, 'kim'), false);
  openAgent('opencode', 'kim');
  assert.equal(mayProbe(spec, 'kim'), true);
  assert.equal(mayProbe(agentSpec('gemini')!, 'kim'), false);
});
