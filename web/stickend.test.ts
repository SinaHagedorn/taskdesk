import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stickToEnd } from './stickend.ts';

const frames = () => {
  const q: (() => void)[] = [];
  return { frame: (cb: () => void) => q.push(cb), run: () => q.splice(0).forEach((f) => f()), size: () => q.length };
};

test('asks in one frame scroll once, in the next frame', () => {
  const f = frames();
  let reads = 0;
  const el = { scrollTop: 0, get scrollHeight() { reads++; return 500; } };
  stickToEnd(el, () => true, f.frame);
  stickToEnd(el, () => true, f.frame);
  stickToEnd(el, () => true, f.frame);
  assert.equal(f.size(), 1);
  assert.equal(el.scrollTop, 0);
  f.run();
  assert.equal(el.scrollTop, 500);
  assert.equal(reads, 1);
});

test('the newest stuck check counts: scrolled up meanwhile, nothing moves', () => {
  const f = frames();
  const el = { scrollTop: 10, scrollHeight: 500 };
  stickToEnd(el, () => true, f.frame);
  stickToEnd(el, () => false, f.frame);
  f.run();
  assert.equal(el.scrollTop, 10);
});

test('a later frame asks again', () => {
  const f = frames();
  const el = { scrollTop: 0, scrollHeight: 100 };
  stickToEnd(el, () => true, f.frame);
  f.run();
  el.scrollHeight = 300;
  stickToEnd(el, () => true, f.frame);
  f.run();
  assert.equal(el.scrollTop, 300);
  stickToEnd(null, () => true, f.frame);
  assert.equal(f.size(), 0);
});
