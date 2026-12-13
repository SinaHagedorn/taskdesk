// How fast local speech to text runs on this machine: one short clip on first run (dictate.ts speechFirstRun) and every
// real request of the server's whisper.cpp. An engine that is far too slow here (a small server without a GPU: whisper.cpp
// large-v3-turbo took 118 s for a 1.8 s clip on 4 shared vCPUs, #1238) is marked slow, and Automatic no longer picks it:
// Settings › Voice then says so instead of every voice message running into a timeout. The marks are per machine
// (<data>/speech/bench.json) and count only for the number of cores they were measured with. Pure parts tested in
// speech.test.ts.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DATA_DIR } from '../store.ts';

/** `whisper.cpp` (the server's whisper-server) or a catalog model's id. */
export type BenchKey = string;
export type BenchResult = { ms: number; seconds: number; slow: boolean; cores: number; at: number; why?: string };

const FILE = () => path.join(DATA_DIR, 'speech', 'bench.json');
export const WHISPER_CPP: BenchKey = 'whisper.cpp';

/** Slower than this for a clip of up to `BENCH_CLIP_MAX_S` seconds: no use for voice messages or dictation. */
export const SLOW_MS = 20_000;
const BENCH_CLIP_MAX_S = 30;
/** The first-run test clip's length. */
export const BENCH_SECONDS = 3;

/** Whether a run is too slow: a short clip (whisper pads every clip to a 30 s window) that took longer than SLOW_MS. */
export function tooSlow(ms: number, seconds: number): boolean {
  return seconds <= BENCH_CLIP_MAX_S && ms > SLOW_MS;
}

let cache: Record<BenchKey, BenchResult> | null = null;
function readAll(): Record<BenchKey, BenchResult> {
  if (cache) return cache;
  try {
    cache = JSON.parse(fs.readFileSync(FILE(), 'utf8')) as Record<BenchKey, BenchResult>;
  } catch {
    cache = {};
  }
  return cache;
}
function writeAll(all: Record<BenchKey, BenchResult>) {
  cache = all;
  try {
    fs.mkdirSync(path.dirname(FILE()), { recursive: true });
    fs.writeFileSync(FILE(), JSON.stringify(all));
  } catch (e) {
    console.error(`[speech] bench: ${(e as Error).message}`);
  }
}

/** The last measurement of an engine on this machine; none when it was measured with another number of cores. */
export function benchOf(key: BenchKey, cores = os.availableParallelism()): BenchResult | null {
  const r = readAll()[key];
  return r && r.cores === cores ? r : null;
}

/** Whether Automatic should skip this engine here. */
export const isSlow = (key: BenchKey) => !!benchOf(key)?.slow;

/** Saves a measurement. Only a short clip says something: a long one may take long anyway. A fast run clears a mark. */
export function recordBench(key: BenchKey, ms: number, seconds: number, opts: { slow?: boolean; why?: string } = {}): BenchResult | null {
  const slow = opts.slow ?? tooSlow(ms, seconds);
  if (!slow && seconds > BENCH_CLIP_MAX_S) return null;
  const r: BenchResult = { ms: Math.round(ms), seconds, slow, cores: os.availableParallelism(), at: Date.now(), ...(opts.why ? { why: opts.why } : {}) };
  writeAll({ ...readAll(), [key]: r });
  if (slow) console.error(`[speech] ${key} is too slow here: ${Math.round(ms / 1000)} s for ${seconds} s of audio${opts.why ? ` (${opts.why})` : ''}`);
  return r;
}

/** Forgets a mark (the person picked that engine by hand, or an admin wants it measured again). */
export function clearBench(key: BenchKey) {
  const all = { ...readAll() };
  if (!(key in all)) return;
  delete all[key];
  writeAll(all);
}

/** A short test clip: `seconds` of a voiced, syllable-like tone (16 kHz mono 16-bit WAV). Without a voice detector a
 *  model does all its work on it, so its time is the time of a real message of this length. */
export function benchWav(seconds = BENCH_SECONDS): Buffer {
  const rate = 16_000;
  const n = Math.round(rate * seconds);
  const data = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const syllable = 0.5 - 0.5 * Math.cos(2 * Math.PI * 4 * t); // about four syllables a second
    const f0 = 140 + 20 * Math.sin(2 * Math.PI * 0.7 * t);
    let v = 0;
    for (let h = 1; h <= 6; h++) v += Math.sin(2 * Math.PI * f0 * h * t) / h;
    data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v * 0.25 * syllable)) * 32767), i * 2);
  }
  const head = Buffer.alloc(44);
  head.write('RIFF', 0, 'ascii');
  head.writeUInt32LE(36 + data.length, 4);
  head.write('WAVE', 8, 'ascii');
  head.write('fmt ', 12, 'ascii');
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24);
  head.writeUInt32LE(rate * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write('data', 36, 'ascii');
  head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}

/** Times `run` on the clip, at most `limitMs` (then `stop` ends the engine so it does not go on with it). */
export async function measure(run: (signal: AbortSignal) => Promise<unknown>, limitMs = 60_000): Promise<{ ms: number; timedOut: boolean }> {
  const started = Date.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(new Error('benchmark limit')), limitMs);
  try {
    await run(ctrl.signal);
    return { ms: Date.now() - started, timedOut: false };
  } catch (e) {
    if (ctrl.signal.aborted) return { ms: Date.now() - started, timedOut: true };
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/** Tests: forget what is cached in memory. */
export function _resetBench() {
  cache = null;
}
