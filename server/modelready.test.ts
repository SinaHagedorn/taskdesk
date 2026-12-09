// Taskdesk without a Claude account: which providers count as ready, which one a new task starts on, and how a Claude
// Code provider runs on another place (endpoint in the settings, key as a session secret, a guard against the place's
// own Claude login). Each case runs in its own process (server mode, an empty HOME: no real Claude login is seen).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

function run(env: Record<string, string>, providers: unknown[], code: string): Record<string, any> {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'td-models-'));
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'td-models-home-'));
  fs.writeFileSync(path.join(data, 'providers.json'), JSON.stringify(providers));
  const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(TASKDESK_|CLAUDE_CODE_OAUTH_TOKEN|ANTHROPIC_)/.test(k)));
  const r = spawnSync(process.execPath, ['--no-warnings', '--input-type=module', '-e', code], {
    cwd: here,
    // BIN is the Claude Code binary of the case: the engine choice (ownLoop) sees the same one, not this machine's.
    env: { ...clean, HOME: home, TASKDESK_MODE: 'server', TASKDESK_DATA: data, TASKDESK_ACCOUNT_USAGE: 'off', TASKDESK_CLAUDE: env.BIN ?? '/nonexistent/claude', ...env } as NodeJS.ProcessEnv,
    encoding: 'utf8',
  });
  fs.rmSync(data, { recursive: true, force: true });
  fs.rmSync(home, { recursive: true, force: true });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout.trim().split('\n').pop()!);
}

const OR = { id: 'openrouter', kind: 'openrouter', name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api', key: 'OPENROUTER_API_KEY', models: ['z-ai/glm-5.4'] };
const OLLAMA = { id: 'ollama', kind: 'ollama', name: 'Ollama', baseUrl: 'http://127.0.0.1:11434', models: ['qwen3-coder:30b'] };
const CUSTOM = { id: 'custom', kind: 'anthropic', name: 'Gateway', baseUrl: 'https://llm.example.com', models: ['big-model'] };
const LOCALPROXY = { id: 'custom-2', kind: 'anthropic', name: 'Local proxy', baseUrl: 'http://127.0.0.1:4000', models: ['m'] };
const CODEX = { id: 'codex', kind: 'codex', name: 'OpenAI Codex', key: 'OPENAI_API_KEY', models: [''] };

const probe = `
const p = await import('./providers.ts');
const m = await import('./modelready.ts');
const a = await import('./accounts.ts');
const get = (id) => p.getProvider(id);
let portable = {};
try { portable = p.portableSession(get('openrouter'), 'z-ai/glm-5.4', null); } catch (e) { portable = { error: e.message }; }
console.log(JSON.stringify({
  claude: a.claudeConfigured(null),
  claudeStatus: (await p.providerStatus(get('claude'), null)).ready,
  def: m.defaultProvider(null),
  small: m.smallAskProvider(null),
  // No network in tests: only providers whose status needs none (Claude, a custom endpoint).
  ready: process.env.READY === '0' ? null : await m.modelsReady(null, process.env.BIN),
  portable: { ...(portable.error ? { error: portable.error } : {}), helper: portable.settings?.apiKeyHelper, url: portable.settings?.env.ANTHROPIC_BASE_URL, model: portable.settings?.env.ANTHROPIC_MODEL, keyInSettings: String(JSON.stringify(portable.settings)).includes('or-secret'), secrets: portable.secrets },
  ollama: get('ollama').id === 'ollama' ? p.portableSession(get('ollama'), 'qwen3-coder:30b', null) : null,
  claudePortable: p.portableSession(get('claude'), 'opus', null),
  elsewhere: Object.fromEntries(['claude', 'openrouter', 'ollama', 'custom', 'custom-2', 'codex'].map((id) => [id, p.elsewhereProblem(get(id), 'Box', 'This server')])),
}));
`;

test('no Claude account, a custom endpoint: it is ready and the default; Claude is not', () => {
  const r = run({ BIN: process.execPath }, [CUSTOM], probe);
  assert.equal(r.claude, false);
  assert.equal(r.claudeStatus, false);
  assert.deepEqual(r.def, { provider: 'custom' });
  // A question without a task (To-dos tidy, Auto) goes there too.
  assert.deepEqual(r.small, { provider: 'custom' });
  assert.equal(r.ready.ready, true);
  assert.deepEqual(r.ready.which.sort(), ['Gateway']);
});

test('a Claude Code provider on another place: endpoint in the settings, the key only as a secret, a guard helper', () => {
  const r = run({ TASKDESK_SECRET_OPENROUTER_API_KEY: 'or-secret', BIN: process.execPath, READY: '0' }, [OR, OLLAMA, CUSTOM, LOCALPROXY, CODEX], probe);
  assert.deepEqual(r.portable, { helper: 'printf %s "$ANTHROPIC_API_KEY"', url: 'https://openrouter.ai/api', model: 'z-ai/glm-5.4', keyInSettings: false, secrets: { ANTHROPIC_API_KEY: 'or-secret' } });
  // Keyless (a local server): a dummy key, so Claude Code never falls back to the machine's own Claude login.
  assert.equal(r.ollama.settings.apiKeyHelper, 'echo ollama');
  assert.deepEqual(r.ollama.secrets, {});
  assert.deepEqual(r.claudePortable, { secrets: {} });
  assert.equal(r.elsewhere.claude, null);
  assert.equal(r.elsewhere.openrouter, null);
  assert.equal(r.elsewhere.custom, null);
  assert.match(r.elsewhere.ollama, /127\.0\.0\.1:11434 on This server, which Box cannot reach/);
  assert.match(r.elsewhere['custom-2'], /which Box cannot reach/);
  assert.match(r.elsewhere.codex, /runs only on This server/);
  // No Claude, an OpenRouter key and Codex (its CLI comes with the SDK): the subscription (Codex on a ChatGPT plan) is
  // the default before a pay-per-use key.
  assert.deepEqual(r.def, { provider: 'codex' });
  assert.deepEqual(r.small, { provider: 'codex' });
});

test('with a Claude account nothing changes: Claude is ready and the default', () => {
  const r = run({ TASKDESK_ACCOUNT_MAIN_TOKEN: `sk-ant-oat01-${'x'.repeat(40)}`, BIN: process.execPath }, [CUSTOM], probe);
  assert.equal(r.claude, true);
  assert.equal(r.claudeStatus, true);
  assert.deepEqual(r.def, { provider: 'claude' });
  // askSmall asks Claude here; the other provider is only the answer for an install without a Claude login.
  assert.deepEqual(r.small, { provider: 'custom' });
  assert.ok(r.ready.which.includes('Claude'));
});

test('nothing set up: not ready, and new tasks stay on Claude (the task then says what is missing)', () => {
  // OpenRouter without its key: not ready (no network call without a key).
  const r = run({ BIN: process.execPath }, [OR], probe);
  assert.deepEqual(r.ready, { ready: false, which: [] });
  assert.match(r.portable.error, /OPENROUTER_API_KEY .* is not set/);
  assert.deepEqual(r.def, { provider: 'claude' });
  // A question without a task has nobody to ask: no answer, as before.
  assert.equal(r.small, null);
});

test('without the Claude Code binary a custom endpoint counts only when it runs on the own agent loop by its setting', () => {
  // It may speak only Anthropic's API: never on the loop by itself, so without Claude Code it cannot run.
  const r = run({ BIN: '/nonexistent/claude' }, [CUSTOM], probe);
  assert.deepEqual(r.ready, { ready: false, which: [] });
  const on = run({ BIN: '/nonexistent/claude' }, [{ ...CUSTOM, loop: true }], probe);
  assert.deepEqual(on.ready, { ready: true, which: ['Gateway'] });
});

test('Linux desktop reads a provider key through the kit file store', { skip: process.platform !== 'linux' }, () => {
  const result = run({ TASKDESK_MODE: 'mac' }, [OR], `
    const { execSync } = await import('node:child_process');
    const p = await import('./providers.ts');
    p.setLocalKey('OPENROUTER_API_KEY', 'provider-test-value');
    const helper = p.claudeSettings(p.getProvider('openrouter')).apiKeyHelper;
    const value = execSync(helper, { encoding: 'utf8' }).trim();
    console.log(JSON.stringify({ matches: value === 'provider-test-value', keyInCommand: helper.includes(value) }));
  `);
  assert.deepEqual(result, { matches: true, keyInCommand: false });
});
