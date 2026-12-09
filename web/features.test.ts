import { test } from 'node:test';
import assert from 'node:assert/strict';
import { featureOfSection, featureOn, featuresOf } from './features.ts';

test('a side product is off until it is in use, and the own switch wins', () => {
  assert.equal(featureOn('inbox', {}, {}), false);
  assert.equal(featureOn('inbox', undefined, { inbox: true }), true);
  assert.equal(featureOn('inbox', { inbox: false }, { inbox: true }), false);
  assert.equal(featureOn('passwords', { passwords: true }, {}), true);
  assert.equal(featureOn('assistant', { inbox: true }, {}), false);
});

test('featuresOf keeps only known features with a boolean', () => {
  assert.deepEqual(featuresOf({ inbox: true, assistant: 'yes', x: true, passwords: false }), { inbox: true, passwords: false });
  assert.deepEqual(featuresOf(null), {});
});

test('Developer is off by default, on once a task ran in a git folder, and the own switch wins', () => {
  assert.equal(featureOn('developer', {}, {}), false);
  assert.equal(featureOn('developer', {}, { developer: true }), true);
  assert.equal(featureOn('developer', { developer: false }, { developer: true }), false);
  assert.equal(featureOn('developer', { developer: true }, {}), true);
  assert.deepEqual(featuresOf({ developer: true, inbox: 1 }), { developer: true });
});

test('a section or page of a module names that module, so opening it turns the module on', () => {
  assert.equal(featureOfSection('passwords'), 'passwords');
  assert.equal(featureOfSection('inbox'), 'inbox');
  for (const m of ['whatsapp', 'telegram', 'slack', 'discord', 'email']) assert.equal(featureOfSection(m), 'assistant');
  assert.equal(featureOfSection('general'), null);
  assert.equal(featureOfSection('logins'), null);
});
