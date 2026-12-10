// Voice messages in the reply box and the new-task box: record, send at once, Taskdesk transcribes afterwards. The
// chat shows the message as a voice bubble ("Transcribing…", then the text). See web/voice.ts and server/voice.ts.
import { useCallback, useEffect, useRef, useState } from "react";
import { api, type VoiceMeta } from "./api.ts";
import { I } from "./icons.tsx";
import { Button } from "./ui/parts.tsx";
import { askSpeechAgain, clock, Recorder, type Recording } from "./voice.ts";
import { getLang, translate, useT } from "./i18n.ts";

let speech: Promise<boolean> | null = null;
/** The last answer, so a box that opens again shows the mic at once (no pop-in). */
let speechOk = false;
/** When the service was last asked (askSpeechAgain). */
let speechAt = 0;
/** Sent when the person turns voice input on or off. */
export const VOICE_SETTING = "taskdesk:voice-setting";
/** Whether voice messages can work here: a microphone in this browser and speech to text on the service.
 *  Asked once per page load, and again when it may have changed: the voice switch, a reconnect to the service (an
 *  install restarts it) and the window coming back (focus, visible again; askSpeechAgain), so the mic shows up after
 *  dictation was set up without a reload. */
function useVoiceAvailable(): boolean {
  const [ok, setOk] = useState(() => speechOk && Recorder.supported());
  useEffect(() => {
    if (!Recorder.supported()) return;
    let live = true;
    const check = () => {
      if (!speech) {
        speechAt = Date.now();
        speech = api.speech().then((s) => (speechOk = !!s.installed), () => speechOk);
      }
      void speech.then((v) => live && setOk(v));
    };
    const again = () => {
      // Several boxes hear the same event: one request for all of them.
      if (Date.now() - speechAt > 1000) speech = null;
      check();
    };
    // The window came back: ask again unless it was asked a moment ago (several boxes share one answer).
    const back = () => {
      if (document.visibilityState === "hidden" || !askSpeechAgain(speechAt, Date.now(), speechOk)) return;
      again();
    };
    check();
    window.addEventListener(VOICE_SETTING, again);
    window.addEventListener("taskdesk:connected", again);
    window.addEventListener("focus", back);
    document.addEventListener("visibilitychange", back);
    return () => {
      live = false;
      window.removeEventListener(VOICE_SETTING, again);
      window.removeEventListener("taskdesk:connected", again);
      window.removeEventListener("focus", back);
      document.removeEventListener("visibilitychange", back);
    };
  }, []);
  return ok;
}

export type Voice = {
  available: boolean;
  recording: boolean;
  started: number;
  levels: number[];
  error: string | null;
  start: () => Promise<void>;
  /** Stops and gives the recording; null when nothing was said (nothing to send). */
  stop: () => Promise<Recording | null>;
  cancel: () => void;
  toggle: () => void;
};

/** The recorder of one box. `onToggleStop`: what the key or the mic does when it stops a recording (send it). */
export function useVoice(onToggleStop: (r: Recording | null) => void): Voice {
  const available = useVoiceAvailable();
  const rec = useRef<Recorder | null>(null);
  const [recording, setRecording] = useState(false);
  const [levels, setLevels] = useState<number[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [started, setStarted] = useState(0);
  const stopRef = useRef(onToggleStop);
  stopRef.current = onToggleStop;

  const start = useCallback(async () => {
    if (rec.current) return;
    setError(null);
    setLevels([]);
    const r = new Recorder((l) => setLevels((all) => [...all.slice(-119), l]));
    rec.current = r;
    try {
      await r.start();
      setStarted(r.started);
      setRecording(true);
    } catch (e) {
      rec.current = null;
      r.cancel();
      setError((e as Error).name === "NotAllowedError" ? translate(getLang(), "Allow the microphone for Taskdesk.") : (e as Error).message);
    }
  }, []);
  const stop = useCallback(async () => {
    const r = rec.current;
    rec.current = null;
    setRecording(false);
    if (!r) return null;
    const out = await r.stop();
    return out.heard && out.seconds >= 0.5 ? out : null;
  }, []);
  const cancel = useCallback(() => {
    rec.current?.cancel();
    rec.current = null;
    setRecording(false);
  }, []);
  const toggle = useCallback(() => {
    if (rec.current) void stop().then((r) => stopRef.current(r));
    else void start();
  }, [start, stop]);
  // A recording never outlives its box.
  useEffect(() => () => rec.current?.cancel(), []);
  return { available, recording, started, levels, error, start, stop, cancel, toggle };
}

/** ⌃⌥R in a box: start a voice message, again: send it. */
export const isVoiceKey = (e: { ctrlKey: boolean; altKey: boolean; metaKey: boolean; code: string }) => e.ctrlKey && e.altKey && !e.metaKey && e.code === "KeyR";

/** ⌃⌥T in a task: transcribe its newest failed voice message again (Chat.tsx). */
export const isVoiceRetryKey = (e: { ctrlKey: boolean; altKey: boolean; metaKey: boolean; code: string }) => e.ctrlKey && e.altKey && !e.metaKey && e.code === "KeyT";
/** ⌘K "Transcribe the voice message again". */
export const VOICE_RETRY = "taskdesk:voice-retry";

/** The mic in the box's bar: starts a voice message. */
export function VoiceMic({ voice }: { voice: Voice }) {
  const tr = useT();
  if (!voice.available || voice.recording) return null;
  return (
    <button
      type="button"
      className="icon-btn sm voice-mic"
      data-hint="voice"
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => void voice.start()}
      data-tip={voice.error ?? tr("Voice message: talk, then send at once; Taskdesk writes it down · ⌃⌥R")}
      aria-label={tr("Record a voice message")}
    >
      <I.mic />
    </button>
  );
}

/** In place of the text box while recording: delete, the time, the live waveform. The box's send button sends it. */
export function VoiceBar({ voice }: { voice: Voice }) {
  const tr = useT();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);
  const s = Math.max(0, (now - voice.started) / 1000);
  return (
    <div className="voice-bar" role="status" aria-label={tr("Recording a voice message")}>
      <button type="button" className="icon-btn sm voice-bin" onClick={voice.cancel} data-tip={tr("Delete the recording · esc")} aria-label={tr("Delete the recording")}>
        <I.trash />
      </button>
      <span className="voice-dot" />
      <span className="voice-clock">{clock(s)}</span>
      <Bars levels={voice.levels} />
      <span className="voice-tip">{tr("↵ send")}</span>
    </div>
  );
}

function Bars({ levels }: { levels: number[] }) {
  const shown = levels.slice(-72);
  return (
    <span className="voice-wave" aria-hidden="true">
      {shown.map((l, i) => (
        <i key={levels.length - shown.length + i} style={{ height: `${Math.max(12, Math.min(100, l * 100))}%` }} />
      ))}
    </span>
  );
}

// One voice message plays at a time, like in WhatsApp.
let playing: HTMLAudioElement | null = null;

/** Plays a sent voice message from the service (`/media?voice=<id>`): play/pause, progress over the waveform. */
function usePlayer(id: string) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [on, setOn] = useState(false);
  const [at, setAt] = useState(0);
  useEffect(
    () => () => {
      audio.current?.pause();
      if (playing === audio.current) playing = null;
    },
    [],
  );
  const toggle = () => {
    let a = audio.current;
    if (!a) {
      a = new Audio(`/media?voice=${encodeURIComponent(id)}`);
      a.ontimeupdate = () => setAt(a!.currentTime);
      a.onplay = () => setOn(true);
      a.onpause = () => setOn(false);
      a.onended = () => {
        setOn(false);
        setAt(0);
      };
      audio.current = a;
    }
    if (on) return a.pause();
    if (playing && playing !== a) playing.pause();
    playing = a;
    void a.play().catch(() => setOn(false));
  };
  return { on, at, toggle };
}

/** A still waveform for a sent voice message, from its id; `done` (0…1) of it shows as played. */
function StillWave({ id, seconds, done = 0 }: { id: string; seconds: number; done?: number }) {
  const n = Math.max(14, Math.min(34, Math.round(seconds * 2.2)));
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const bars = Array.from({ length: n }, (_, i) => {
    h = (h * 1103515245 + 12345) >>> 0;
    const r = (h >>> 16) / 65536;
    const shape = Math.sin((i / (n - 1)) * Math.PI) * 0.5 + 0.5;
    return 0.22 + r * 0.55 * shape + 0.2 * shape;
  });
  return (
    <span className="voice-still" aria-hidden="true">
      {bars.map((b, i) => (
        <i key={i} className={done > 0 && i / bars.length < done ? "played" : undefined} style={{ height: `${Math.round(b * 100)}%` }} />
      ))}
    </span>
  );
}

/** The head of a voice message in the chat: mic, waveform, length, and where the text is. `onRetry`: "Transcribe
 *  again" on a message whose transcription failed or heard nothing (the service transcribes the saved recording). */
export function VoiceHead({ voice, onRetry }: { voice: VoiceMeta; onRetry?: () => Promise<unknown> }) {
  const tr = useT();
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);
  const retry = () => {
    if (!onRetry || retrying) return;
    setRetrying(true);
    setRetryError(null);
    onRetry()
      .catch((e) => setRetryError((e as Error).message))
      .finally(() => setRetrying(false));
  };
  const canRetry = !!onRetry && (voice.state === "failed" || voice.state === "empty") && voice.id !== "local";
  const state =
    voice.state === "pending" ? (
      <span className="voice-state pending">
        {tr("Transcribing")}<span className="voice-dots" />
      </span>
    ) : voice.state === "empty" ? (
      <span className="voice-state">{tr("Nothing heard")}</span>
    ) : voice.state === "failed" ? (
      <span className="voice-state bad" data-tip={voice.error}>
        {tr("Could not transcribe · the agent has the audio")}
      </span>
    ) : (
      <span className="voice-state">{tr("Transcribed")}</span>
    );
  // Shown at once while it still uploads (no id yet): nothing to play then.
  const canPlay = voice.id !== "local";
  const player = usePlayer(voice.id);
  return (
    <div className={`voice-head ${voice.state}`}>
      {canPlay ? (
        <button
          type="button"
          className={`voice-icon voice-play${player.on ? " on" : ""}`}
          onClick={player.toggle}
          data-tip={player.on ? tr("Pause") : tr("Play the voice message")}
          aria-label={player.on ? tr("Pause") : tr("Play the voice message")}
        >
          {player.on ? <I.pause /> : <I.play />}
        </button>
      ) : (
        <span className="voice-icon">
          <I.mic />
        </span>
      )}
      <StillWave id={voice.id} seconds={voice.seconds} done={player.at / Math.max(0.1, voice.seconds)} />
      <span className="voice-len">{clock(player.on || player.at ? player.at : voice.seconds)}</span>
      {state}
      {canRetry && (
        <Button
          size="sm"
          variant="ghost"
          className="voice-retry"
          icon={<I.refresh />}
          disabled={retrying}
          onClick={retry}
          tip={retryError ?? tr("Transcribe the recording again; the agent gets the text · ⌃⌥T")}
        >
          {tr("Transcribe again")}
        </Button>
      )}
    </div>
  );
}
