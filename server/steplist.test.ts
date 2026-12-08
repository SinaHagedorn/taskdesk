import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_STEPS, openStepsNote, STEP_LIST_NOTE } from './prompts.ts';

const step = (id: number, status = 'pending') => ({ id: String(id), content: `Step ${id}`, status });

test('the rule caps the step list and asks to pool tasks', () => {
  assert.match(STEP_LIST_NOTE, new RegExp(`At most ${MAX_STEPS} steps`));
  assert.match(STEP_LIST_NOTE, /pool related or small tasks into one bigger step/);
});

test('a short list only asks to keep it true', () => {
  const note = openStepsNote([step(1), step(2, 'in_progress')], 4);
  assert.match(note, /#2 Step 2 \(in progress\)/);
  assert.doesNotMatch(note, /more than/);
});

test('a list past the cap is pooled before other work', () => {
  const open = Array.from({ length: 9 }, (_, i) => step(i + 6));
  const note = openStepsNote(open, 14);
  assert.match(note, new RegExp(`The list has 14 steps, more than ${MAX_STEPS}: before other work, pool the open ones`));
});
