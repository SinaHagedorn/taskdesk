// Which ask_user cards the orchestrator may answer in the person's place (orchestratorMayAnswer, issue #1218).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { orchestratorMayAnswer } from './tools.ts';
import { orchestratorSystem } from './prompts.ts';

const card = (o: Partial<Parameters<typeof orchestratorMayAnswer>[0]> = {}) => ({ options: [], commands: [], ...o });

test('a choice card always waits for the person', () => {
  assert.equal(orchestratorMayAnswer(card({ options: [{}, {}] })), false);
  assert.equal(orchestratorMayAnswer(card({ options: [{}, {}, {}] })), false);
});

test('an open question, or one option and a reminder, may go to the orchestrator', () => {
  assert.equal(orchestratorMayAnswer(card()), true);
  assert.equal(orchestratorMayAnswer(card({ options: [{}] })), true);
  assert.equal(orchestratorMayAnswer(card({ options: [{}, { kind: 'remind' }] })), true);
});

test('computer commands, approvals, several questions, next-step boxes and Inbox cards wait for the person', () => {
  assert.equal(orchestratorMayAnswer(card({ commands: [{ where: 'mac' }] })), false);
  assert.equal(orchestratorMayAnswer(card({ commands: [{}] })), true);
  assert.equal(orchestratorMayAnswer(card({ approval: { url: 'https://x' } })), false);
  assert.equal(orchestratorMayAnswer(card({ more: [{}] })), false);
  assert.equal(orchestratorMayAnswer(card({ offer: true })), false);
  assert.equal(orchestratorMayAnswer(card(), 'inbox'), false);
});

test('the orchestrator is told never to claim the person approved', () => {
  const s = orchestratorSystem('Alex');
  assert.match(s, /Never write that Alex approved/);
  assert.doesNotMatch(s, /as if from Alex's side/);
  assert.doesNotMatch(s, /confirm the agent's own recommended option/);
});
