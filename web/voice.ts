// Voice messages on the web and in the Mac app: record in the page, send at once, Taskdesk transcribes afterwards
// (server/voice.ts). The recording becomes a 16 kHz mono 16-bit WAV, the format the speech to text takes.

export type Recording = { wav: Blob; seconds: number; heard: boolean };

/** Float samples (any rate) to a 16 kHz mono 16-bit WAV. */
export function encodeWav(samples: Float32Array, rate: number): Blob {
  const out = Math.floor((samples.length * 16000) / rate);
  const pcm = new Int16Array(out);
  const step = rate / 16000;
  for (let i = 0; i < out; i++) {
    // The mean of the samples this one stands for: a simple low-pass against aliasing.
    const a = Math.floor(i * step);
    const b = Math.min(samples.length, Math.max(a + 1, Math.floor((i + 1) * step)));
    let sum = 0;
    for (let k = a; k < b; k++) sum += samples[k];
    const v = Math.max(-1, Math.min(1, sum / (b - a)));
    pcm[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
  }
  const buf = new ArrayBuffer(44 + pcm.byteLength);
  const d = new DataView(buf);
  const str = (o: number, s: string) => [...s].forEach((c, i) => d.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF');
  d.setUint32(4, 36 + pcm.byteLength, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  d.setUint32(16, 16, true);
  d.setUint16(20, 1, true);
  d.setUint16(22, 1, true);
  d.setUint32(24, 16000, true);
  d.setUint32(28, 32000, true);
  d.setUint16(32, 2, true);
  d.setUint16(34, 16, true);
  str(36, 'data');
  d.setUint32(40, pcm.byteLength, true);
  new Int16Array(buf, 44).set(pcm);
  return new Blob([buf], { type: 'audio/wav' });
}

/** Level of a block in dBFS. */
export function dbfs(block: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < block.length; i++) sum += block[i] * block[i];
  return 10 * Math.log10(sum / Math.max(1, block.length) + 1e-12);
}

/** Records from the microphone. `onLevel` gets 0…1 about 12 times a second. */
export class Recorder {
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private node: ScriptProcessorNode | null = null;
  private chunks: Float32Array[] = [];
  private loud = 0;
  private lastLevel = 0;
  started = 0;
  private onLevel: (l: number) => void;

  constructor(onLevel: (l: number) => void) {
    this.onLevel = onLevel;
  }

  static supported(): boolean {
    return typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof AudioContext !== 'undefined';
  }

  async start(): Promise<void> {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    this.ctx = new AudioContext();
    const src = this.ctx.createMediaStreamSource(this.stream);
    // ScriptProcessor: deprecated but everywhere, and no worklet file to serve.
    this.node = this.ctx.createScriptProcessor(4096, 1, 1);
    this.node.onaudioprocess = (e) => {
      const block = new Float32Array(e.inputBuffer.getChannelData(0));
      this.chunks.push(block);
      const db = dbfs(block);
      if (db > -42) this.loud += block.length / (this.ctx?.sampleRate ?? 48000);
      const now = performance.now();
      if (now - this.lastLevel > 80) {
        this.lastLevel = now;
        this.onLevel(Math.max(0, Math.min(1, (db + 50) / 50)));
      }
    };
    src.connect(this.node);
    // A ScriptProcessor runs only while connected to the output; it writes silence there.
    this.node.connect(this.ctx.destination);
    this.started = Date.now();
  }

  /** Stops and returns the recording (heard: at least 0.3 s louder than -42 dBFS, as the server checks). */
  async stop(): Promise<Recording> {
    const rate = this.ctx?.sampleRate ?? 48000;
    this.close();
    const n = this.chunks.reduce((s, c) => s + c.length, 0);
    const all = new Float32Array(n);
    let o = 0;
    for (const c of this.chunks) {
      all.set(c, o);
      o += c.length;
    }
    this.chunks = [];
    return { wav: encodeWav(all, rate), seconds: Math.round((n / rate) * 10) / 10, heard: this.loud >= 0.3 };
  }

  cancel() {
    this.close();
    this.chunks = [];
  }

  private close() {
    this.node?.disconnect();
    if (this.node) this.node.onaudioprocess = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    void this.ctx?.close().catch(() => {});
    this.node = null;
    this.stream = null;
    this.ctx = null;
  }
}

/** m:ss */
export const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

/** When the window comes back (focus, visible again): whether to ask the service again if speech to text is set up.
 *  Not available yet: every 15 s at most, so the mic shows soon after dictation was installed or turned on (no reload).
 *  Available: every 5 min at most (turned off on another device). */
export function askSpeechAgain(lastAsked: number, now: number, available: boolean): boolean {
  return now - lastAsked >= (available ? 5 * 60_000 : 15_000);
}

/** The voice message the chat's "Transcribe again" (⌃⌥T) means: the newest one whose transcription failed or heard
 *  nothing. Events are oldest first. */
export function retryableVoice<E extends { id: string; kind: string; voice?: { id: string; state: string } }>(events: readonly E[]): E | undefined {
  for (let i = events.length - 1; i >= 0; i--) {
    const v = events[i].kind === 'user' ? events[i].voice : undefined;
    if (v && v.id !== 'local' && (v.state === 'failed' || v.state === 'empty')) return events[i];
  }
  return undefined;
}
