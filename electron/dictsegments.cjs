// Cutting a dictation into pieces while the person still speaks, so the release has little left to do.
// Wispr Flow shows nothing but level bars while you talk and pastes the text about half a second after the release;
// it gets there by working on the audio during the speech. Here each finished piece (up to a pause) goes to whisper
// once while recording, and the release only transcribes the short tail after the last pause.
// Pure (tested in dictsegments.test.cjs): `peaks` is the loudest level of each audio chunk (100 ms each).

const PAUSE_CHUNKS = 4; // 400 ms of quiet is a pause
const MIN_PIECE = 40; // a piece is at least 4 s (whisper needs some context; fewer requests)
const MAX_PIECE = 150; // no pause in 15 s: cut at the quietest moment, so the tail stays short

/** Below this level a chunk counts as quiet: relative to the loudest the person spoke so far. */
function quietLevel(peak) {
  return Math.max(0.02, peak * 0.12);
}

/** Loudest chunk in [from, to). */
function peakIn(peaks, from, to) {
  let p = 0;
  for (let i = Math.max(0, from); i < Math.min(to, peaks.length); i++) p = Math.max(p, peaks[i] ?? 1);
  return p;
}

/** Where to end the piece that starts at chunk `start`, given the chunks heard so far (`end`): the middle of the first
 *  pause after MIN_PIECE, or the quietest chunk once the piece is MAX_PIECE long. -1: not yet. */
function findCut(peaks, start, end, level, opts = {}) {
  const min = opts.min ?? MIN_PIECE;
  const max = opts.max ?? MAX_PIECE;
  const pause = opts.pause ?? PAUSE_CHUNKS;
  let run = 0;
  for (let i = start; i < end; i++) {
    if ((peaks[i] ?? 1) < level) run++;
    else run = 0;
    const mid = i + 1 - Math.ceil(run / 2);
    // The pause must have speech before it in this piece: a piece of only silence waits for more.
    if (run >= pause && mid - start >= min && peakIn(peaks, start, i + 1 - run) >= level) return mid;
  }
  if (end - start < max) return -1;
  let best = -1;
  for (let i = start + min; i < end - 1; i++) if (best < 0 || (peaks[i] ?? 1) < peaks[best]) best = i;
  return best < 0 ? -1 : best + 1;
}

/** Whether to ask whisper for the live text now. On a clock (`every` ms), and at once when the person just went quiet
 *  after new speech: that request has heard everything said so far, so a release in the pause can use it as it is
 *  instead of waiting for another pass. `sent`: the chunk count the last request had. */
function wantPartial(peaks, sent, level, sinceMs, every = 650) {
  const n = peaks.length;
  if (n <= sent) return false;
  if (sinceMs >= every) return true;
  return n - sent >= 2 && peakIn(peaks, n - 2, n) < level && peakIn(peaks, sent, n - 2) >= level;
}

/** The pieces' texts as one. */
function joinText(parts) {
  return parts
    .map((t) => (t || '').trim())
    .filter(Boolean)
    .join(' ');
}

module.exports = { quietLevel, peakIn, findCut, wantPartial, joinText, MIN_PIECE, MAX_PIECE, PAUSE_CHUNKS };
