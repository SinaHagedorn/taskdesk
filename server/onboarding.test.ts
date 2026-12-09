// The welcome tour on the server (server/onboarding.ts, the route in routes/setup.ts): every step can be done and
// skipped through the API, by the person or an outside agent, and the effects go through the existing settings.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-onboarding-'));
fs.mkdirSync(path.join(dir, 'data', 'events'), { recursive: true });
process.env.TASKDESK_DATA = path.join(dir, 'data');
process.env.HOME = dir;
process.env.TASKDESK_MOBILE = '0';
process.env.TASKDESK_CLAUDE = path.join(dir, 'no-claude');
// No real GitHub login can leak in: gh reads its config from here.
process.env.GH_CONFIG_DIR = path.join(dir, 'gh');

const ob = await import('./onboarding.ts');
const { callApi } = await import('./tools.ts');
const { LOCAL_CTX } = await import('./ctx.ts');
const { getSettings } = await import('./settings.ts');
const { loadStored } = await import('./setupitems.ts');

type View = { steps: { id: string; state: string; by?: string; value?: unknown; how: string }[]; current: string | null; finished: boolean; note?: string; then?: string };
const agent: import('./ctx.ts').Ctx = { ...LOCAL_CTX, via: 'task-1' };
const post = async (body: Record<string, unknown>, ctx = agent) => callApi(ctx, 'POST', '/api/onboarding', body);
const get = async () => (await callApi(LOCAL_CTX, 'GET', '/api/onboarding')).body as View;

test('the step list: computer use only on a Mac, an app list cleaned', () => {
  assert.deepEqual(ob.defaultSteps(false), ['hello', 'use', 'model', 'github', 'practice']);
  assert.deepEqual(ob.defaultSteps(true), ob.ALL_STEPS);
  assert.deepEqual(ob.cleanSteps(['practice', 'hello', 'nope'], true), ['hello', 'practice']);
  // The permissions screen only together with its question, and never off a Mac.
  assert.deepEqual(ob.cleanSteps(['hello', 'access'], true), ['hello']);
  assert.deepEqual(ob.cleanSteps(['hello', 'computer', 'access'], false), ['hello']);
  assert.equal(ob.cleanSteps('x', true), null);
});

test('marks: the current step is the first open one; computer off skips the permissions', () => {
  let t: import('./onboarding.ts').Tour = { marks: {} };
  const steps = ob.defaultSteps(true);
  assert.equal(ob.currentStep(t, steps), 'hello');
  t = ob.mark(t, 'hello', 'done', 'person', 'Alex', 1);
  t = ob.mark(t, 'use', 'skip', 'agent', undefined, 2);
  assert.equal(ob.currentStep(t, steps), 'model');
  t = ob.mark(t, 'computer', 'done', 'agent', 'off', 3);
  assert.equal(ob.stepState(t, 'access'), 'skipped');
  t = ob.mark(t, 'computer', 'reopen', 'agent');
  assert.equal(ob.stepState(t, 'access'), 'open');
  t = ob.mark(t, 'computer', 'done', 'agent', 'on');
  assert.equal(ob.stepState(t, 'access'), 'open');
  assert.equal(ob.computerOn('maybe'), null);
  assert.deepEqual(ob.usesOf({ dev: true }), { everyday: false, dev: true });
  assert.equal(ob.usesOf({ dev: false, everyday: false }), null);
  const v = ob.view(t, steps, false);
  assert.equal(v.steps.find((s) => s.id === 'hello')?.by, 'person');
  assert.ok(v.steps.every((s) => s.how.length > 20));
});

test('an agent skips every step and finishes the tour through the API alone', async () => {
  const first = await get();
  assert.equal(first.current, 'hello');
  assert.equal(first.finished, false);
  for (const s of first.steps) {
    const r = await post({ step: s.id, action: 'skip' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
  }
  const all = await get();
  assert.ok(all.steps.every((s) => s.state === 'skipped' && s.by === 'agent'));
  assert.equal(all.current, null);
  // Skips of model and GitHub put those checklist items on Later, as the tour's own buttons do.
  const stored = loadStored(null);
  assert.ok(stored.skipped.model && stored.skipped.github);
  const fin = await post({ action: 'finish', then: 'agent' });
  assert.equal(fin.status, 200);
  const done = fin.body as View;
  assert.equal(done.finished, true);
  assert.match(done.note ?? '', /No model is ready/);
  assert.ok(getSettings(null).onboardedAt);
});

test('done runs the effect, and is refused while it is not true', async () => {
  // Start over: reopen every step and the tour.
  await callApi(LOCAL_CTX, 'POST', '/api/settings', { onboarded: false });
  for (const s of (await get()).steps) await post({ step: s.id, action: 'reopen' });
  assert.equal((await get()).current, 'hello');

  assert.equal((await post({ step: 'hello', action: 'done', value: 'Alex' })).status, 200);
  assert.equal(getSettings(null).name, 'Alex');
  assert.equal((await post({ step: 'use', action: 'done', value: {} })).status, 400);
  assert.equal((await post({ step: 'use', action: 'done', value: { everyday: true, dev: false } })).status, 200);
  assert.equal(getSettings(null).features.developer, false);

  const model = await post({ step: 'model', action: 'done' });
  assert.equal(model.status, 409);
  assert.match((model.body as { error: string }).error, /No model is ready/);
  const gh = await post({ step: 'github', action: 'done' });
  assert.equal(gh.status, 409);
  assert.match((gh.body as { error: string }).error, /GitHub is not signed in/);

  // A step this install does not have, an unknown action.
  assert.equal((await post({ step: 'nope', action: 'done' })).status, 400);
  assert.equal((await post({ step: 'hello', action: 'maybe' })).status, 400);

  // The person's own clicks are marked as the person's.
  const p = (await post({ step: 'practice', action: 'done' }, LOCAL_CTX)).body as View;
  assert.equal(p.steps.find((s) => s.id === 'practice')?.by, 'person');
  assert.equal(p.current, 'model');
  // An outside agent over plain HTTP says who it is.
  const o = (await post({ step: 'practice', action: 'skip', by: 'agent' }, LOCAL_CTX)).body as View;
  assert.equal(o.steps.find((s) => s.id === 'practice')?.by, 'agent');

  // The app registers its screens; then they are the list.
  const reg = (await post({ action: 'steps', steps: ['hello', 'use', 'practice'] }, LOCAL_CTX)).body as View;
  assert.deepEqual(reg.steps.map((s) => s.id), ['hello', 'use', 'practice']);
  assert.equal(reg.current, null);
  assert.equal((await post({ step: 'model', action: 'skip' })).status, 404);
});

test('the Passwords setup step: an agent turns the Passwords feature on before sending the person there', async () => {
  const logins = (await import('./setupitems.ts')).SETUP_ITEMS.find((i) => i.id === 'logins')!;
  assert.match(logins.agent.how, /POST \/api\/settings` with `\{features: \{passwords: true\}\}/);
  assert.ok(logins.manual?.steps.some((s) => s.includes('Settings › Features › Passwords')));
  const r = await callApi(agent, 'POST', '/api/settings', { features: { passwords: true } });
  assert.equal(r.status, 200);
  assert.equal(getSettings(null).features.passwords, true);
});
