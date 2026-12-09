import { createHash } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exchangeOpenRouterCode, OPENROUTER_CALLBACK, openRouterLogin, takeOpenRouterLogin } from './openrouterlogin.ts';

test('OpenRouter OAuth binds a one-use code to the person, host and PKCE verifier', () => {
  const origin = 'http://127.0.0.1:5270';
  const authorize = new URL(openRouterLogin('example', 'openrouter', origin, 100));
  const callback = new URL(authorize.searchParams.get('callback_url')!);
  const state = callback.searchParams.get('state');
  assert.equal(authorize.origin, 'https://openrouter.ai');
  assert.equal(callback.pathname, OPENROUTER_CALLBACK);
  assert.equal(callback.origin, origin);
  assert.equal(authorize.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(takeOpenRouterLogin('another', callback.host, state, 101), null);
  assert.equal(takeOpenRouterLogin('example', 'another.example.com', state, 101), null);
  assert.equal(takeOpenRouterLogin('example', callback.host, 'wrong-state', 101), null);
  const flow = takeOpenRouterLogin('example', callback.host, state, 101)!;
  assert.equal(authorize.searchParams.get('code_challenge'), createHash('sha256').update(flow.verifier).digest('base64url'));
  assert.equal(takeOpenRouterLogin('example', callback.host, state, 102), null);
});

test('OpenRouter OAuth expires and another sign-in supersedes an old one', () => {
  const origin = 'https://example.com';
  const first = new URL(openRouterLogin(null, 'openrouter', origin, 0));
  const second = new URL(openRouterLogin(null, 'openrouter', origin, 10));
  const state = (auth: URL) => new URL(auth.searchParams.get('callback_url')!).searchParams.get('state');
  assert.equal(takeOpenRouterLogin(null, 'example.com', state(first), 11), null);
  assert.equal(takeOpenRouterLogin(null, 'example.com', state(second), 600_010), null);
});

test('OpenRouter key exchange sends the code and verifier to OpenRouter alone', async () => {
  const fakeFetch: typeof fetch = async (target, options) => {
    assert.equal(target, 'https://openrouter.ai/api/v1/auth/keys');
    assert.equal(options?.redirect, 'error');
    assert.deepEqual(JSON.parse(String(options?.body)), { code: 'test-code', code_verifier: 'test-verifier', code_challenge_method: 'S256' });
    return Response.json({ key: 'example-key' });
  };
  assert.equal(await exchangeOpenRouterCode('test-code', 'test-verifier', fakeFetch), 'example-key');
  await assert.rejects(() => exchangeOpenRouterCode('bad', 'test-verifier', async () => Response.json({}, { status: 403 })), /did not authorize/);
});
