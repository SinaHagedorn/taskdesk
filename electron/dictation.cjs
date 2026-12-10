// Dictation like Wispr Flow: hold fn and speak, release and the text is typed where the cursor is.
// Fast after the release: each piece up to a pause is transcribed while the person still speaks (dictsegments.cjs),
// so the release only waits for the short tail, or for nothing when the live text already heard it.
// A short tap on fn does nothing (hold to talk); the toggle key (⌃⌥D) starts hands-free mode and ends it. Esc cancels.
// fn comes from a small Swift helper (taskdesk-fn); speech is turned into text by the Taskdesk service
// (whisper.cpp on this Mac). In Taskdesk the live text streams straight into the text box at the cursor; for other
// apps a small overlay at the bottom of the screen shows it, and the text is pasted at the end.
const { BrowserWindow, clipboard, globalShortcut, ipcMain, screen, shell, systemPreferences } = require('electron');
const { execFile } = require('node:child_process');
const { PASTE_SCRIPT, powershellArgs } = require('./platform.cjs');
const { t: L } = require('./i18n.cjs');
const { quietLevel, peakIn, findCut, wantPartial, joinText } = require('./dictsegments.cjs');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const RATE = 16000;
const TAP_MS = 300; // a shorter fn press is a tap: nothing (hold to talk, like Wispr Flow; hands-free is the toggle key)
const PARTIAL_MS = 650; // how often the live text updates while the person speaks
const TICK_MS = 100; // how often a finished piece or a pause is looked for (dictsegments.cjs)
const SHOW_AFTER_MS = 200;
const END_WAIT_MS = 250; // after release: wait at most this long for the last audio chunk // the bar shows after this; a shortcut (⌥ + L, fn + ←) cancels before it appears
const CONFIG = path.join(os.homedir(), '.taskdesk', 'dictation.json');

// Keys that can start dictation. fn works on keyboards that report it (on by default, off in View › Dictation);
// the extra key is for keyboards whose fn never reaches macOS (Logitech MX Keys and most other non-Apple keyboards).
// `key: 'fn'` means no extra key.
const KEYS = [
  { spec: 'fn', label: 'None' },
  { spec: 'key:61', label: 'Right Option (⌥)' },
  { spec: 'key:54', label: 'Right Command (⌘)' },
  { spec: 'key:62', label: 'Right Control (⌃)' },
];
function keyLabel(spec) {
  const k = KEYS.find((x) => x.spec === spec);
  if (k) return k.label;
  const f = { 105: 'F13', 107: 'F14', 113: 'F15', 106: 'F16', 64: 'F17', 79: 'F18', 80: 'F19', 90: 'F20' }[spec.split(':')[1]];
  if (spec.startsWith('key:') && f) return f;
  if (spec === 'hidpp:259') return 'Dictation key 🎤 (Logitech)';
  return spec.startsWith('hid:') ? `Special key (${spec.slice(4)})` : spec;
}
function loadConfig() {
  try {
    return { key: 'fn', fn: true, cleanup: true, ...JSON.parse(fs.readFileSync(CONFIG, 'utf8')) };
  } catch {
    return { key: 'fn', fn: true, cleanup: true };
  }
}

function wav(samples) {
  const buf = Buffer.alloc(44 + samples.length * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + samples.length * 2, 4);
  buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(RATE, 24);
  buf.writeUInt32LE(RATE * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(samples.length * 2, 40);
  Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength).copy(buf, 44);
  return buf;
}

// `deliver` and `askMic` are for tests only.
function setup({ serviceUrl, serviceHeaders = () => ({}), getMainWindow, helperPath, log = () => {}, deliver, askMic = true, onChange = () => {} }) {
  let config = loadConfig();
  function saveConfig(patch) {
    config = { ...config, ...patch };
    try {
      fs.writeFileSync(CONFIG, JSON.stringify(config, null, 2));
    } catch (err) {
      log('config not saved', err.message);
    }
    sendKeys();
    onChange();
  }
  // The person's voice input switch (Settings › Behavior, `voice`): off, the keys are let go (another tool such as
  // Wispr Flow can have fn) and nothing starts. Read from GET /api/dictate (`off`); an unreachable service keeps the last.
  let voiceOff = false;
  async function readVoice() {
    try {
      const res = await fetch(`${serviceUrl}/api/dictate`, { headers: { 'x-taskdesk': '1', ...serviceHeaders() }, signal: AbortSignal.timeout(5000) });
      if (!res.ok) return;
      const off = (await res.json()).off === true;
      if (off === voiceOff) return;
      voiceOff = off;
      log(`voice input ${off ? 'off' : 'on'}`);
      if (off && rec) cancel();
      sendKeys();
      onChange();
    } catch {
      // keep the last state
    }
  }
  function sendKeys() {
    const keys = voiceOff ? [] : [config.fn ? 'fn' : '', config.key === 'fn' ? '' : config.key].filter(Boolean);
    helper?.stdin.write(`keys ${keys.join(',')}\n`);
  }
  let helper = null;
  let overlay = null;
  // The dictation key: held now, and when it last went down and up (start can wait for the microphone prompt).
  const key = { held: false, downAt: 0, upAt: 0 };
  let starting = false;
  let helperState = 'starting'; // starting | ready | noperm | missing
  // One dictation at a time.
  let rec = null; // { mode, downAt, chunks, peaks, samples, peak, target, busy, sentChunks, pieces, cutChunk, done, timer, text, ended }

  function send(ch, ...args) {
    if (overlay && !overlay.isDestroyed()) overlay.webContents.send(ch, ...args);
  }

  function place() {
    const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const w = 620;
    const h = 96;
    overlay.setBounds({ x: Math.round(d.workArea.x + (d.workArea.width - w) / 2), y: d.workArea.y + d.workArea.height - h - 24, width: w, height: h });
  }

  function makeOverlay() {
    overlay = new BrowserWindow({
      width: 620,
      height: 96,
      show: false,
      frame: false,
      transparent: true,
      resizable: false,
      movable: false,
      focusable: false,
      hasShadow: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      // macOS: a non-activating panel floats over full-screen apps and on every Space by itself.
      ...(process.platform === 'darwin' ? { type: 'panel' } : {}),
      webPreferences: { contextIsolation: true, sandbox: true, backgroundThrottling: false, preload: path.join(__dirname, 'overlay-preload.cjs') },
    });
    overlay.setAlwaysOnTop(true, 'screen-saver');
    // skipTransformProcessType: without it, visibleOnFullScreen makes Electron hide the Dock icon for good (the whole
    // app turns into a UIElement): Taskdesk's window stayed on screen, but it had no Dock dot, never owned the menu
    // bar and a click into it left the other app in front.
    overlay.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
    overlay.setIgnoreMouseEvents(true);
    overlay.loadFile(path.join(__dirname, 'overlay.html'));
    overlay.webContents.on('console-message', (e) => log('overlay:', e.message ?? e));
    overlay.on('closed', () => {
      overlay = null;
    });
  }

  // The popup for text no box took (nothing focused): near the mouse, the text, Copy (Enter) and Close (Esc).
  // The text is not put on the clipboard by itself: the person's clipboard stays theirs until they press Copy.
  let popup = null;
  function showPopup(text) {
    send('dict:state', { state: 'done' });
    setTimeout(() => !rec && overlay?.hide(), 400);
    const W = 420;
    const H = Math.min(260, 110 + Math.ceil(text.length / 52) * 19);
    const pt = screen.getCursorScreenPoint();
    const wa = screen.getDisplayNearestPoint(pt).workArea;
    const x = Math.min(Math.max(pt.x - W / 2, wa.x + 8), wa.x + wa.width - W - 8);
    const y = Math.min(Math.max(pt.y + 18, wa.y + 8), wa.y + wa.height - H - 8);
    if (!popup || popup.isDestroyed()) {
      popup = new BrowserWindow({
        width: W,
        height: H,
        x: Math.round(x),
        y: Math.round(y),
        show: false,
        frame: false,
        transparent: true,
        resizable: false,
        hasShadow: false,
        skipTaskbar: true,
        alwaysOnTop: true,
        webPreferences: { contextIsolation: true, sandbox: true, preload: path.join(__dirname, 'dictpopup-preload.cjs') },
      });
      popup.setAlwaysOnTop(true, 'screen-saver');
      popup.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
      popup.on('closed', () => (popup = null));
      popup.on('blur', () => setTimeout(() => popup && !popup.isDestroyed() && !popup.isFocused() && popup.close(), 20000));
      popup.loadFile(path.join(__dirname, 'dictpopup.html'));
    } else popup.setBounds({ x: Math.round(x), y: Math.round(y), width: W, height: H });
    const p = popup;
    const put = () => {
      p.webContents.send('dictpopup:text', text);
      p.show();
      p.focus();
    };
    if (p.webContents.isLoading()) p.webContents.once('did-finish-load', put);
    else put();
    log('dictation popup', text.length);
  }
  ipcMain.on('dictpopup:copy', (e, text) => {
    if (popup && e.sender === popup.webContents) clipboard.writeText(text);
  });
  ipcMain.on('dictpopup:close', (e) => {
    if (popup && e.sender === popup.webContents) popup.close();
  });

  // `r.lang`: the language the first live text was in (the service guesses it). Sent from then on, so whisper skips its
  // language detection, about 0.8 s of every request.
  async function post(samples, r) {
    const res = await fetch(`${serviceUrl}/api/dictate?lang=${r?.lang || 'auto'}`, {
      method: 'POST',
      headers: { 'x-taskdesk': '1', ...serviceHeaders(), 'content-type': 'audio/wav' },
      body: wav(samples),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
    if (r && !r.lang && (body.language === 'de' || body.language === 'en')) r.lang = body.language;
    return body.text || '';
  }

  // Audio sample where chunk `c` starts.
  function sampleAt(r, c) {
    let n = 0;
    for (let i = 0; i < c && i < r.chunks.length; i++) n += r.chunks[i].length;
    return n;
  }

  // The audio of chunks [from, to).
  function audio(r, from, to = r.chunks.length) {
    const parts = r.chunks.slice(from, to);
    const out = new Int16Array(parts.reduce((n, c) => n + c.length, 0));
    let at = 0;
    for (const c of parts) {
      out.set(c, at);
      at += c.length;
    }
    return out;
  }

  // The live text: the finished pieces and the newest text of the tail.
  function showLive(r, tail = '') {
    const text = joinText([...r.pieces, tail]);
    // Right after a piece ends the tail has no text yet: keep the longer live text until it has.
    if (r.ended || !text || (!tail && text.length < r.text.length)) return;
    r.text = text;
    send('dict:text', { text, cut: false });
    if (r.target === 'taskdesk') pageLive('text', text);
  }

  // Every TICK_MS while recording: one request at a time (whisper runs them one after the other anyway). A piece
  // that ended at a pause goes first (its text is final), else the tail is transcribed for the live text.
  async function tick(r) {
    if (r.busy || r.ended) return;
    const level = quietLevel(r.peak);
    const cut = findCut(r.peaks, r.cutChunk, r.chunks.length, level);
    if (cut < 0) return wantPartial(r.peaks, r.sentChunks, level, Date.now() - r.sentAt, PARTIAL_MS) && partial(r);
    r.busy = true;
    try {
      await commit(r, cut, level);
      showLive(r);
    } catch (err) {
      if (!r.ended) send('dict:state', { state: 'error', message: String(err.message || err) });
    } finally {
      r.busy = false;
    }
  }

  // Ends the piece [cutChunk, cut): its text is final. The last live text stands in when it heard exactly this piece
  // plus only quiet after the cut (the pause): no request at all.
  async function commit(r, cut, level) {
    const d = r.done;
    let text;
    if (peakIn(r.peaks, r.cutChunk, cut) < level) text = '';
    else if (d && d.from === r.cutChunk && d.upTo >= cut && peakIn(r.peaks, cut, d.upTo) < level) text = d.text;
    else text = await post(audio(r, r.cutChunk, cut), r);
    r.pieces.push(text);
    r.cutChunk = cut;
    r.done = null;
  }

  async function partial(r) {
    const n = r.chunks.length;
    if (r.busy || r.ended || n === r.sentChunks || sampleAt(r, n) - sampleAt(r, r.cutChunk) < RATE * 0.4) return;
    r.busy = true;
    r.sentChunks = n;
    r.sentAt = Date.now();
    const from = r.cutChunk;
    try {
      const text = await post(audio(r, from, n), r);
      // The release and the next piece can use it instead of asking again.
      r.done = { from, upTo: n, text };
      showLive(r, text);
    } catch (err) {
      if (!r.ended) send('dict:state', { state: 'error', message: String(err.message || err) });
    } finally {
      r.busy = false;
    }
  }

  async function start(mode, forceTarget) {
    if (rec || starting || voiceOff) return;
    if (!overlay) makeOverlay();
    if (askMic && process.platform === 'darwin' && systemPreferences.getMediaAccessStatus('microphone') !== 'granted') {
      starting = true;
      const ok = await systemPreferences.askForMediaAccess('microphone').finally(() => (starting = false));
      if (!ok) return void log('dictation: no microphone access');
    }
    const main = getMainWindow();
    // Where the text goes: the Taskdesk page when it has focus, else the app in front (paste).
    const target = forceTarget || (main && !main.isDestroyed() && main.isFocused() ? 'taskdesk' : 'front');
    rec = { mode, downAt: mode === 'hold' && key.held ? key.downAt : Date.now(), chunks: [], peaks: [], samples: 0, peak: 0, target, busy: false, sentChunks: 0, sentAt: 0, pieces: [], cutChunk: 0, text: '', ended: false };
    rec.timer = setInterval(() => rec && tick(rec), TICK_MS);
    place();
    send('dict:start', { mode });
    const r = rec;
    // In Taskdesk the text box itself shows the live text; the bar is for other apps.
    if (target === 'taskdesk')
      pageLive('start').then((res) => {
        log('page start', res);
        // Where the box comes a moment later, ask again.
        if (res === 'opening') setTimeout(() => readPage().then((s) => log('page attach', s)), 600);
      });
    else
      setTimeout(() => {
        if (rec === r) overlay?.showInactive();
      }, SHOW_AFTER_MS);
    pageState('rec');
    log('dictation start', mode, target, `focused=${main ? main.isFocused() : 'none'}`, `visible=${main ? main.isVisible() : 'none'}`);
    // The key went up while this started (the microphone prompt): a tap listens on, a hold ends now.
    if (mode === 'hold' && !key.held && key.upAt >= key.downAt) {
      if (key.upAt - key.downAt < TAP_MS) cancel();
      else void stop();
    }
  }

  // Tell the Taskdesk page the state, so its mic button shows it: rec | busy | idle.
  function pageState(state) {
    const main = getMainWindow();
    if (!main || main.isDestroyed()) return;
    main.webContents
      .executeJavaScript(`window.dispatchEvent(new CustomEvent('taskdesk:dictation-state',{detail:${JSON.stringify(state)}}))`)
      .catch(() => {});
  }

  // Live text in the Taskdesk text box: start | text | polish | final | cancel.
  // Returns what the page did (window.__dictation), or null when the page could not be reached.
  function pageLive(phase, text = '') {
    const main = getMainWindow();
    if (!main || main.isDestroyed()) return Promise.resolve(null);
    return main.webContents
      .executeJavaScript(
        `window.__dictation=null;window.dispatchEvent(new CustomEvent('taskdesk:dictation-live',{detail:${JSON.stringify({ phase, text })}}));window.__dictation`,
      )
      .catch(() => null);
  }

  function readPage() {
    const main = getMainWindow();
    if (!main || main.isDestroyed()) return Promise.resolve(null);
    return main.webContents
      .executeJavaScript(`JSON.stringify({res:window.__dictation,focus:document.hasFocus(),active:document.activeElement&&document.activeElement.tagName})`)
      .catch((e) => String(e));
  }

  function finish(r) {
    clearInterval(r.timer);
    r.ended = true;
    if (rec === r) rec = null;
  }

  function cancel() {
    if (!rec) return;
    const r = rec;
    finish(r);
    pageState('idle');
    if (r.target === 'taskdesk') pageLive('cancel');
    send('dict:stop');
    // Cancelled before the bar showed (a shortcut like ⌥ + L): nothing to say.
    if (Date.now() - r.downAt < SHOW_AFTER_MS) return void overlay?.hide();
    send('dict:state', { state: 'cancelled' });
    setTimeout(() => !rec && overlay?.hide(), 500);
  }

  async function stop() {
    // Once: a press while it already finishes (the last audio, the request) must not deliver it again.
    if (!rec || rec.stopping) return;
    rec.stopping = true;
    pageState('busy');
    try {
      await deliverText(rec);
    } finally {
      pageState('idle');
    }
  }

  async function deliverText(r) {
    clearInterval(r.timer);
    send('dict:stop');
    send('dict:state', { state: 'finishing' });
    // The overlay sends its last audio, then 'dict:ended'.
    const t0 = Date.now();
    await new Promise((resolve) => {
      r.onEnded = resolve;
      setTimeout(resolve, END_WAIT_MS);
    });
    while (r.busy) await new Promise((res) => setTimeout(res, 15));
    finish(r);
    // A new recording may start while this one is still on its way (request, clean-up): the bar is then that one's.
    const say = (...a) => !rec && send(...a);
    const inTaskdesk = r.target === 'taskdesk' && !deliver;
    let text = '';
    let reused = false;
    // Nothing above a whisper: no request, so a stray fn tap types nothing.
    if (r.samples > RATE * 0.25 && r.peak > 0.015) {
      // The pieces up to the last pause are done; only the tail after it is left.
      const level = quietLevel(r.peak);
      const d = r.done;
      let tail = '';
      // Only quiet after the last piece: nothing left to transcribe.
      if (r.cutChunk > 0 && peakIn(r.peaks, r.cutChunk, r.chunks.length) < level) reused = true;
      // The last live text heard the whole tail but a quiet end (the pause before release): use it, no second pass.
      else if (d && d.from === r.cutChunk && d.text && peakIn(r.peaks, d.upTo, r.chunks.length) < level) {
        tail = d.text;
        reused = true;
      } else {
        try {
          tail = await post(audio(r, r.cutChunk), r);
        } catch (err) {
          log('dictation error', String(err.message || err));
          if (inTaskdesk) pageLive('cancel');
          say('dict:state', { state: 'error', message: String(err.message || err) });
          if (!rec) overlay?.showInactive();
          setTimeout(() => !rec && overlay?.hide(), 2500);
          return;
        }
      }
      text = joinText([...r.pieces, tail]);
    }
    const tText = Date.now();
    log('dictation heard', `audio ${(r.samples / RATE).toFixed(1)} s`, `peak ${r.peak.toFixed(3)}`, text ? `${text.length} chars` : 'nothing');
    if (!text) {
      if (inTaskdesk) pageLive('cancel');
      say('dict:state', { state: 'empty' });
      setTimeout(() => !rec && overlay?.hide(), 700);
      return;
    }
    if (config.cleanup) {
      say('dict:text', { text });
      say('dict:state', { state: 'polishing' });
      if (inTaskdesk) pageLive('polish', text);
      text = await polish(text);
    }
    say('dict:text', { text, final: true });
    (deliver || insert)(text, r.target);
    log(`dictation timing: text ${tText - t0} ms${reused ? ' (partial reused)' : ''}, ${r.pieces.length} pieces before, tail ${((r.samples - sampleAt(r, r.cutChunk)) / RATE).toFixed(1)} s, total ${Date.now() - t0} ms, audio ${(r.samples / RATE).toFixed(1)} s`);
    say('dict:state', { state: 'done' });
    setTimeout(() => {
      if (!rec) overlay?.hide();
    }, 900);
    log('dictation done', r.target, text.length);
  }

  // AI clean-up on this Mac (filler words, self-corrections, punctuation). The raw text wins when it fails.
  async function polish(text) {
    try {
      const res = await fetch(`${serviceUrl}/api/dictate/cleanup`, {
        method: 'POST',
        headers: { 'x-taskdesk': '1', ...serviceHeaders(), 'content-type': 'application/json' },
        body: JSON.stringify({ text }),
        signal: AbortSignal.timeout(6000),
      });
      const body = await res.json().catch(() => ({}));
      return (res.ok && body.text) || text;
    } catch {
      return text;
    }
  }

  // "Set key…": the next special key the person presses becomes the dictation key.
  function learn() {
    if (!helper) return;
    if (!overlay) makeOverlay();
    place();
    overlay.showInactive();
    send('dict:state', { state: 'learn' });
    helper.stdin.write('learn\n');
  }
  function learned(spec) {
    if (spec) {
      saveConfig(spec === 'fn' ? { fn: true } : { key: spec });
      send('dict:state', { state: 'learned', message: spec === 'fn' ? 'fn / 🌐' : keyLabel(spec) });
    } else send('dict:state', { state: 'learn-failed' });
    setTimeout(() => {
      if (!rec) overlay?.hide();
    }, spec ? 1800 : 4000);
  }

  function insert(text, target) {
    const main = getMainWindow();
    if (target === 'taskdesk' && main && !main.isDestroyed()) {
      pageLive('final', text).then((res) => {
        log('page final', res);
        // No box took the text (no task open, box gone): keep it on the clipboard so nothing is lost.
        if (res !== 'inserted' && res !== 'edited') showPopup(text);
      });
      return;
    }
    // Another app without the Mac's helper: Windows presses Ctrl+V through PowerShell; Linux has nothing that can press
    // paste, so the text stays on the clipboard.
    const winPaste = !helper && process.platform === 'win32';
    if (!helper && !winPaste) return void showPopup(text);
    // No text box in the front app (the helper says so): the popup, not a paste into nothing.
    if (helper) {
      frontFocus().then((f) => (f === 'none' ? showPopup(text) : pasteNow(text, winPaste)));
      return;
    }
    pasteNow(text, winPaste);
  }

  function pasteNow(text, winPaste) {
    // Another app: put the text on the clipboard, press ⌘V, then give the old clipboard back.
    const saved = { text: clipboard.readText(), html: clipboard.readHTML(), image: clipboard.readImage(), rtf: clipboard.readRTF() };
    clipboard.writeText(text);
    if (winPaste) {
      // The old clipboard comes back only after the paste ran (PowerShell needs a moment to start).
      execFile('powershell.exe', powershellArgs(PASTE_SCRIPT), { windowsHide: true, timeout: 10_000 }, (err) => {
        if (!err) return void setTimeout(() => restore(), 400);
        // Not pasted: the text stays on the clipboard, so nothing is lost.
        log('paste failed:', err.message.split('\n')[0]);
        showPopup(text);
      });
      return;
    }
    helper?.stdin.write('paste\n');
    setTimeout(() => restore(), 600);
    function restore() {
      const data = {};
      if (saved.text) data.text = saved.text;
      if (saved.html) data.html = saved.html;
      if (saved.rtf) data.rtf = saved.rtf;
      if (!saved.image.isEmpty()) data.image = saved.image;
      if (Object.keys(data).length) clipboard.write(data);
      else clipboard.clear();
    }
  }

  // Audio from the overlay: 16 kHz mono Int16 chunks with their peak level.
  ipcMain.on('dict:audio', (e, { pcm, peak }) => {
    if (!overlay || e.sender !== overlay.webContents || !rec) return;
    const chunk = new Int16Array(pcm);
    rec.chunks.push(chunk);
    rec.peaks.push(peak);
    rec.samples += chunk.length;
    rec.peak = Math.max(rec.peak, peak);
  });
  ipcMain.on('dict:ended', (e) => {
    if (overlay && e.sender === overlay.webContents) {
      for (const r of [rec]) r?.onEnded?.();
    }
  });
  ipcMain.on('dict:mic-error', (e, message) => {
    if (overlay && e.sender === overlay.webContents) {
      log('mic error', message);
      cancel();
    }
  });

  // Ask the helper whether a text box is focused in the front app: 'text' | 'none' | 'unknown' (also when it does not answer).
  let focusWait = null;
  function frontFocus() {
    if (!helper) return Promise.resolve('unknown');
    return new Promise((resolve) => {
      const t = setTimeout(() => {
        focusWait = null;
        resolve('unknown');
      }, 500);
      focusWait = (v) => {
        clearTimeout(t);
        resolve(v);
      };
      helper.stdin.write('focus\n');
    });
  }

  function onKey(word) {
    if (word === 'down') Object.assign(key, { held: true, downAt: Date.now() });
    else if (word === 'up') Object.assign(key, { held: false, upAt: Date.now() });
    if (word === 'down' || word === 'up' || word === 'other' || word.startsWith('perm ') || word.startsWith('hidpp ')) log('key', word);
    if (word === 'down') {
      if (rec && rec.mode === 'free') return void stop();
      if (!rec) void start('hold');
    } else if (word === 'up') {
      if (!rec || rec.mode !== 'hold') return;
      // A tap (or fn pressed by accident): drop it, nothing typed.
      if (Date.now() - rec.downAt < TAP_MS) cancel();
      else void stop();
    } else if (word === 'other') {
      // fn was a modifier (fn + arrow, fn + F-key): not dictation.
      if (rec && rec.mode === 'hold') cancel();
    } else if (word === 'esc') {
      if (rec) cancel();
    } else if (word.startsWith('learned ')) {
      learned(word.slice(8));
    } else if (word === 'learn-timeout') {
      learned(null);
    } else if (word === 'ready' || word === 'noperm') {
      helperState = word;
      log('fn helper', word);
      onChange();
    } else if (word.startsWith('focus ')) {
      const w = focusWait;
      focusWait = null;
      w?.(word.slice(6));
    } else if (word === 'noaccess') {
      log('fn helper: no Accessibility permission, cannot paste');
    }
  }

  function startHelper() {
    if (!fs.existsSync(helperPath)) {
      helperState = 'missing';
      log('fn helper missing', helperPath);
      return;
    }
    helper = spawn(helperPath, [], { stdio: ['pipe', 'pipe', 'ignore'] });
    sendKeys();
    let buf = '';
    helper.stdout.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        onKey(buf.slice(0, i).trim());
        buf = buf.slice(i + 1);
      }
    });
    helper.on('exit', () => {
      helper = null;
      setTimeout(startHelper, 3000);
    });
  }

  /** View › Dictation on the Mac: fn, the extra key and AI clean-up. */
  const macKeys = () => [
    { type: 'separator' },
    { label: L('Hold fn / 🌐 to Dictate'), type: 'checkbox', checked: !!config.fn, click: (item) => saveConfig({ fn: item.checked }) },
    { type: 'separator' },
    { label: L('Extra Dictation Key'), enabled: false },
    ...KEYS.map((k) => ({
      label: L(k.label),
      type: 'radio',
      checked: config.key === k.spec,
      click: () => saveConfig({ key: k.spec }),
    })),
    ...(KEYS.some((k) => k.spec === config.key) ? [] : [{ label: L(keyLabel(config.key)), type: 'radio', checked: true }]),
    { label: L('Set Key… (press it)'), click: learn },
    { type: 'separator' },
    { label: L('AI Clean-up'), type: 'checkbox', checked: !!config.cleanup, click: (item) => saveConfig({ cleanup: item.checked }) },
  ];

  if (process.platform === 'darwin') startHelper();
  else helperState = 'missing';
  // Windows and Linux have no fn helper: Ctrl+Alt+D starts and stops dictation everywhere, also in another app (the
  // text goes into the app in front), not only while Taskdesk has the focus.
  if (process.platform !== 'darwin') {
    try {
      if (!globalShortcut.register('Control+Alt+D', () => (rec ? stop() : start('free')))) log('Ctrl+Alt+D is taken by another app');
    } catch (err) {
      log('global shortcut:', err.message);
    }
  }
  makeOverlay();
  void readVoice();
  setInterval(() => void readVoice(), 15_000).unref?.();
  return {
    status: () => ({ helper: helperState }),
    /** The Input Monitoring prompt, only on the person's request (the helper never asks by itself). */
    askListen: () => helper?.stdin.write('ask\n'),
    toggle: (target) => (rec ? stop() : start('free', target)),
    /** Menu items for View › Dictation. */
    menu: () => [
      ...(voiceOff ? [{ label: L('Voice input is off (Settings › Behavior)'), enabled: false }, { type: 'separator' }] : []),
      ...(helperState === 'noperm'
        ? [
            {
              label: L('Hold fn to dictate: allow Input Monitoring…'),
              click: () => {
                helper?.stdin.write('ask\n');
                shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_ListenEvent');
              },
            },
            { type: 'separator' },
          ]
        : []),
      { label: L('Start / Stop Dictation'), accelerator: 'Ctrl+Alt+D', click: () => (rec ? stop() : start('free')) },
      // fn and the extra key come from the Mac's helper (taskdesk-fn); elsewhere the shortcut above works in every app
      // (Windows pastes the text there, Linux leaves it on the clipboard).
      ...(process.platform !== 'darwin' ? [{ type: 'separator' }, { label: L('AI Clean-up'), type: 'checkbox', checked: !!config.cleanup, click: (item) => saveConfig({ cleanup: item.checked }) }] : macKeys()),
    ],
    quit: () => {
      helper?.kill();
      if (process.platform !== 'darwin') globalShortcut.unregister('Control+Alt+D');
    },
    capture: () => overlay?.webContents.capturePage(), // tests and screenshots
    popup: (text) => showPopup(text), // tests and screenshots
  };
}

module.exports = { setup };
