import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTO_PICK,
  createModelFields,
  creditBalance,
  creditFallbacks,
  formatModelName,
  isAutoPick,
  parseSavedDefault,
  resolveSessionModel,
  serializeSavedDefault,
} from './defaultModel.ts';

test('saved default round-trip and validation', () => {
  const neon = { provider: 'antigravity', model: 'gemini-4-neon' };
  const models = [{ provider: 'antigravity', id: 'gemini-4-neon', label: 'Gemini 4 Neon' }];
  const providers = [{ id: 'antigravity', name: 'Google Antigravity', kind: 'antigravity' as const }];

  const snap = serializeSavedDefault(neon, models, providers);
  assert.deepEqual(snap, {
    use: neon,
    modelLabel: 'Gemini 4 Neon',
    providerName: 'Google Antigravity',
    providerKind: 'antigravity',
  });
  assert.deepEqual(parseSavedDefault(JSON.stringify(snap)), snap);

  // Preserves prior label/provider metadata when re-serialized before lists have loaded.
  const kept = serializeSavedDefault(neon, [], [], snap);
  assert.deepEqual(kept, snap);

  // Drops stale modelLabel when switching to another model on the same provider.
  const otherModel = serializeSavedDefault({ provider: 'antigravity', model: 'gemini-3-pro' }, [], [], snap);
  assert.deepEqual(otherModel, {
    use: { provider: 'antigravity', model: 'gemini-3-pro' },
    providerName: 'Google Antigravity',
    providerKind: 'antigravity',
  });

  // Automatic saves cleanly without provider metadata.
  assert.deepEqual(serializeSavedDefault(AUTO_PICK, models, providers, snap), { use: AUTO_PICK });

  // Corrupt or empty storage returns null.
  assert.equal(parseSavedDefault(null), null);
  assert.equal(parseSavedDefault(''), null);
  assert.equal(parseSavedDefault('{bad'), null);
  assert.equal(parseSavedDefault(JSON.stringify({ use: { provider: '', model: 'x' } })), null);
});

test('formatModelName uses saved metadata before lists arrive', () => {
  const neon = { provider: 'antigravity', model: 'gemini-4-neon' };
  const saved = {
    use: neon,
    modelLabel: 'Gemini 4 Neon',
    providerName: 'Google Antigravity',
    providerKind: 'antigravity' as const,
  };
  assert.equal(formatModelName([], [], neon, saved), 'Gemini 4 Neon · Google Antigravity');
  assert.equal(formatModelName([], [], AUTO_PICK, saved), 'Automatic');
  // Live lists override saved metadata once loaded.
  assert.equal(
    formatModelName(
      [{ provider: 'antigravity', id: 'gemini-4-neon', label: 'Gemini 4 Neon (High)' }],
      [{ id: 'antigravity', name: 'Antigravity' }],
      neon,
      saved,
    ),
    'Gemini 4 Neon (High) · Antigravity',
  );
});

test('resolveSessionModel and createModelFields never fall back to Automatic while unknown', () => {
  const neon = { provider: 'antigravity', model: 'gemini-4-neon' };
  const sonnet = { provider: 'claude', model: 'sonnet' };

  // Still loading on cold start: null (never AUTO_PICK!), and POST omits provider so server applies getSettings().use.
  assert.equal(resolveSessionModel(null, null, false), null);
  assert.deepEqual(createModelFields(null, null, false), { model: '' });
  assert.deepEqual(createModelFields(null, null, true), { model: '' });

  // Default loaded: uses default immediately.
  assert.deepEqual(resolveSessionModel(null, neon, false), neon);
  assert.deepEqual(createModelFields(null, neon, false), { provider: 'antigravity', model: 'gemini-4-neon' });

  // Manual pick wins over default (and stays immune to background default updates).
  assert.deepEqual(resolveSessionModel(sonnet, neon, false), sonnet);
  assert.deepEqual(createModelFields(sonnet, neon, false), { provider: 'claude', model: 'sonnet' });

  // Incognito restricts non-Claude defaults to Claude Opus, keeps Automatic and Claude picks.
  assert.deepEqual(resolveSessionModel(null, neon, true), { provider: 'claude', model: 'opus' });
  assert.deepEqual(createModelFields(null, neon, true), { provider: 'claude', model: 'opus' });
  assert.deepEqual(createModelFields(null, AUTO_PICK, true), { provider: 'auto', model: 'auto' });
  assert.deepEqual(createModelFields(sonnet, neon, true), { provider: 'claude', model: 'sonnet' });
  assert.equal(isAutoPick(null), false);
});

test('creditFallbacks lists ready, non-limited credit-based providers, OpenRouter first', () => {
  const now = 1_000_000;
  const providers = [
    { id: 'claude', kind: 'claude' as const, name: 'Claude', ready: true, status: 'Claude account' },
    { id: 'codex-plan', kind: 'codex' as const, name: 'Codex Plan', ready: true, status: 'Logged in using ChatGPT' },
    { id: 'codex-key', kind: 'codex' as const, name: 'Codex API', ready: true, status: 'OpenAI API key (OPENAI_API_KEY)' },
    { id: 'antigravity', kind: 'antigravity' as const, name: 'Google Antigravity', ready: true, status: 'Signed in' },
    { id: 'custom', kind: 'anthropic' as const, name: 'Abliteration.ai', ready: true, status: 'https://api.abliteration.ai' },
    { id: 'openrouter', kind: 'openrouter' as const, name: 'OpenRouter', ready: true, status: 'Key works · $49.76 left' },
    { id: 'or-limited', kind: 'openrouter' as const, name: 'OpenRouter Limited', ready: true, status: 'Key works · $10.00 left', limitedUntil: now + 60_000 },
    { id: 'or-unready', kind: 'openrouter' as const, name: 'OpenRouter Off', ready: false, status: 'Key missing' },
  ];

  assert.deepEqual(
    creditFallbacks(providers, undefined, now).map((p) => p.id),
    ['openrouter', 'custom', 'codex-key'],
  );
  // Excludes the current provider.
  assert.deepEqual(
    creditFallbacks(providers, 'openrouter', now).map((p) => p.id),
    ['custom', 'codex-key'],
  );
  // Limited provider becomes available again once its reset passes.
  assert.deepEqual(
    creditFallbacks(providers, 'claude', now + 120_000).map((p) => p.id),
    ['openrouter', 'or-limited', 'custom', 'codex-key'],
  );
  assert.equal(creditBalance('Key works · $49.76 left'), '$49.76 left');
  assert.equal(creditBalance('https://api.abliteration.ai'), null);
});
