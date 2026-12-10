const test = require('node:test');
const assert = require('node:assert/strict');
const { quietLevel, peakIn, findCut, wantPartial, joinText } = require('./dictsegments.cjs');

const loud = (n) => Array(n).fill(0.5);
const quiet = (n) => Array(n).fill(0.005);
const level = quietLevel(0.5);

test('no cut before the piece has 4 s of speech', () => {
  const peaks = [...loud(20), ...quiet(6), ...loud(10)];
  assert.equal(findCut(peaks, 0, peaks.length, level), -1);
});

test('cuts in the middle of the first pause after 4 s', () => {
  const peaks = [...loud(45), ...quiet(6), ...loud(10)];
  assert.equal(findCut(peaks, 0, peaks.length, level), 47);
});

test('a pause still going on is cut once it is 400 ms long', () => {
  const peaks = [...loud(45), ...quiet(3)];
  assert.equal(findCut(peaks, 0, peaks.length, level), -1);
  peaks.push(0.005);
  assert.equal(findCut(peaks, 0, peaks.length, level), 47);
});

test('a short breath is not a pause', () => {
  const peaks = [...loud(45), ...quiet(2), ...loud(20)];
  assert.equal(findCut(peaks, 0, peaks.length, level), -1);
});

test('starts counting at the piece', () => {
  const peaks = [...loud(45), ...quiet(6), ...loud(30), ...quiet(5), ...loud(20), ...quiet(5)];
  // The pause 3.5 s into this piece is too early; the next one is 6 s in.
  assert.equal(findCut(peaks, 48, peaks.length, level), 108);
});

test('silence alone is never a piece', () => {
  const peaks = [...quiet(60)];
  assert.equal(findCut(peaks, 0, peaks.length, level), -1);
});

test('15 s without a pause: cut at the quietest moment', () => {
  const peaks = loud(160);
  peaks[90] = 0.1;
  assert.equal(findCut(peaks, 0, peaks.length, level), 91);
});

test('peakIn and joinText', () => {
  assert.equal(peakIn([0.1, 0.3, 0.2], 1, 3), 0.3);
  assert.equal(peakIn([0.1], 2, 5), 0);
  assert.equal(joinText(['Hallo.', '', ' Wie geht es? ', 'Gut.']), 'Hallo. Wie geht es? Gut.');
});

test('live text: on the clock, and at once when the person goes quiet', () => {
  const talking = [...loud(10)];
  assert.equal(wantPartial(talking, 8, level, 300), false);
  assert.equal(wantPartial(talking, 8, level, 700), true);
  assert.equal(wantPartial(talking, 10, level, 5000), false); // nothing new
  const paused = [...loud(10), ...quiet(2)];
  assert.equal(wantPartial(paused, 8, level, 100), true);
  // Already asked after the speech: the pause alone asks nothing.
  assert.equal(wantPartial([...paused, 0.005], 11, level, 100), false);
});
