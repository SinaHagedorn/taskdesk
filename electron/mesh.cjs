// The Taskdesk network in the desktop app (Mac, Windows, Linux; docs/mesh.md, "The client contract"): a computer joins
// a Taskdesk server's own network with a join code from Settings › Taskdesk network, without Tailscale.
//
// The app carries the helper `taskdesk-net` (mesh/cmd/taskdesk-net, Go, built per platform next to these files). On
// every start with a mesh server it runs the helper, which starts this computer's node (its keys in a state folder
// under the app's user data, one per server) and a proxy on 127.0.0.1. The window loads the proxy; every request
// carries the helper's per-start secret (a cookie the proxy sets on the first page, and the X-Taskdesk-Net header on
// the app's own calls), so another program on this computer cannot use the person's identity. The proxy's port is
// fixed per server (saved in server.json): the page's own storage (drafts, settings of this device) belongs to its
// address and so stays across starts. The helper ends with the app (its stdin closes).
//
// Pure parts are tested in mesh.test.cjs; scripts/mesh-desktop-check.sh runs the real helper against a real Headscale (CI).
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

/** The header (and cookie) that carries the per-start secret (meshclient.SecretName). */
const HEADER = 'X-Taskdesk-Net';
/** Ports the proxy may take: high, below the usual ephemeral range, never Taskdesk's own 5270–5272. */
const PORT_MIN = 20000;
const PORT_MAX = 39999;

/** The helper's file name for this platform. */
const binName = (platform = process.platform) => (platform === 'win32' ? 'taskdesk-net.exe' : 'taskdesk-net');

/** The helper next to the app's files, or null when this build has none (a build without Go). */
function helperPath(dir, { platform = process.platform, exists = fs.existsSync } = {}) {
  const p = path.join(dir, binName(platform));
  return exists(p) ? p : null;
}

/** A join code is the link taskdesk://join?control=…&target=…&key=… (server/mesh.ts joinCode). */
const looksLikeJoin = (text) => /^\s*taskdesk:\/\/join\?/i.test(String(text || ''));

/**
 * The parts of a join code, checked: the control URL (https, an origin), the server's name on the network (host:port)
 * and the one-time key. Throws with a sentence for the person when the code is not one.
 */
function parseJoin(text) {
  const raw = String(text || '').trim();
  if (!looksLikeJoin(raw)) throw new Error('This is not a join code. It starts with taskdesk://join.');
  let q;
  try {
    q = new URL(raw).searchParams;
  } catch {
    throw new Error('The join code is cut off. Copy it again from Settings › Taskdesk network.');
  }
  const control = q.get('control') || '';
  const target = q.get('target') || '';
  const key = q.get('key') || '';
  let c;
  try {
    c = new URL(control);
  } catch {
    c = null;
  }
  // http only for a control on this computer (tests); a real server's network always has https.
  const loop = c && c.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(c.hostname);
  if (!c || !(c.protocol === 'https:' || loop) || c.username || c.password || c.pathname !== '/' || c.search || c.hash) {
    throw new Error('The join code has no valid server address. Copy it again from Settings › Taskdesk network.');
  }
  const m = /^([a-z0-9][a-z0-9.-]*):(\d{1,5})$/i.exec(target);
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 65535) throw new Error('The join code names no server. Copy it again from Settings › Taskdesk network.');
  if (!/^[\w-]{8,200}$/.test(key)) throw new Error('The join code has no valid key. Copy it again from Settings › Taskdesk network.');
  return { control: c.origin, target: target.toLowerCase(), key };
}

/** The server's name as the person reads it (the target without the port 80). */
const serverName = (target) => String(target || '').replace(/:80$/, '');

/** One state folder per server (its control host): the node's keys stay when the person switches servers and back. */
function stateDir(userData, control) {
  const host = new URL(control).host.toLowerCase().replace(/[^a-z0-9.-]/g, '_');
  return path.join(userData, 'mesh', host);
}

/** This computer's name on the network: its host name, lower case, letters, digits and dashes. */
function deviceName(host = os.hostname()) {
  const n = String(host || '')
    .toLowerCase()
    .replace(/\.(local|lan|home)$/, '')
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 63);
  return n || 'computer';
}

/** A port for the proxy, picked once per server. */
const randomPort = (random = Math.random) => PORT_MIN + Math.floor(random() * (PORT_MAX - PORT_MIN + 1));

/** Whether a port on 127.0.0.1 is free right now. */
function portFree(port) {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once('error', () => resolve(false));
    s.listen(port, '127.0.0.1', () => s.close(() => resolve(true)));
  });
}

/**
 * Wait until `port` is free, up to `ms`: true when it is. A helper of the app's last run can still hold it for a few
 * seconds while it ends; taking another port at once would start the app again for nothing (its page's storage
 * belongs to its address).
 */
async function waitPortFree(port, ms = 10_000, { isFree = portFree, sleep = (t) => new Promise((r) => setTimeout(r, t)), now = Date.now } = {}) {
  const until = now() + ms;
  for (;;) {
    if (await isFree(port)) return true;
    if (now() >= until) return false;
    await sleep(250);
  }
}

/**
 * What the app does with the saved proxy port once it waited for it (waitPortFree): 'start' the helper there, 'move'
 * to another port (save it and start the app again on it), or 'none' while the app quits. Never 'move' while it
 * quits: the helper the quit just ended still holds the port for a few seconds, and a restart then would start the app
 * again in the middle of the quit: during an update Squirrel.Mac's ShipIt then gives up ("App Still Running", #926) or
 * macOS opens a half-replaced app ("damaged"), and the new port strands the computer's channel (#919). Pure.
 */
function portPlan({ free, quitting = false }) {
  if (quitting) return 'none';
  return free ? 'start' : 'move';
}

/** A free port for the proxy: `preferred` when free, else a random one of the range (a few tries). */
async function freePort(preferred, { random = Math.random, isFree = portFree } = {}) {
  if (preferred && (await isFree(preferred))) return preferred;
  for (let i = 0; i < 20; i++) {
    const p = randomPort(random);
    if (await isFree(p)) return p;
  }
  throw new Error('No free port on this computer for the Taskdesk network.');
}

/** The helper's arguments (the key never: it goes on stdin, `ps` shows the command line). */
function helperArgs({ control, target, state, hostname, port, key }) {
  const a = ['--control', control, '--state', state, '--target', target, '--hostname', hostname, '--listen', `127.0.0.1:${port}`];
  if (key) a.push('--authkey-stdin');
  return a;
}

/** The helper's first line: {listen, secret, ip}, checked; null when it is not that. */
function parseReady(line) {
  try {
    const j = JSON.parse(String(line).trim());
    if (!/^127\.0\.0\.1:\d+$/.test(j.listen) || !/^[0-9a-f]{32,128}$/i.test(j.secret)) return null;
    return { listen: j.listen, secret: j.secret, ip: typeof j.ip === 'string' ? j.ip : '' };
  } catch {
    return null;
  }
}

/** The helper's last error line, as a sentence for the start page. */
function errorText(stderr, code) {
  const lines = String(stderr || '')
    .split('\n')
    .map((l) => l.replace(/^\d{4}\/\d\d\/\d\d \d\d:\d\d:\d\d /, '').trim())
    .filter(Boolean);
  const last = lines.pop() || `The Taskdesk network stopped (exit ${code}).`;
  if (/invalid key|authkey|auth key|expired|not valid|key.*(used|unknown)/i.test(last)) return 'The join code is used up or expired (they hold 30 minutes). Make a new one in Settings › Taskdesk network.';
  if (/address already in use|bind/i.test(last)) return 'The port of the Taskdesk network is taken on this computer.';
  return last.length > 300 ? `${last.slice(0, 300)}…` : last;
}

/**
 * Start the helper and wait for its first line. Resolves {listen, secret, ip, child, stop}; rejects with a sentence
 * when it exits or says nothing for `timeoutMs` (the first join can take a while on a slow network).
 * The key (first start only) goes as the first line of stdin; stdin stays open: closing it ends the helper.
 */
function start({ bin, control, target, state, hostname = deviceName(), port, key = '', timeoutMs = 90_000, spawnImpl = spawn, log = () => {} }) {
  return new Promise((resolve, reject) => {
    if (!bin) return reject(new Error('This build of the app has no Taskdesk network helper. Install the newest Taskdesk app.'));
    fs.mkdirSync(state, { recursive: true, mode: 0o700 });
    const child = spawnImpl(bin, helperArgs({ control, target, state, hostname, port, key }), { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    let out = '';
    let err = '';
    let done = false;
    const timer = setTimeout(() => finish(new Error('The Taskdesk network did not come up in time. Check this computer’s network.')), timeoutMs);
    const stop = () => {
      try {
        child.stdin.end();
      } catch {}
      // stdin closing ends it; a helper that hangs gets a signal after a moment.
      const t = setTimeout(() => {
        try {
          child.kill();
        } catch {}
      }, 3000);
      t.unref?.();
    };
    function finish(e, ready) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (e) {
        stop();
        reject(e);
      } else resolve({ ...ready, child, stop });
    }
    child.on('error', (e) => finish(new Error(`The Taskdesk network helper did not start: ${e.message}`)));
    child.stderr.on('data', (d) => {
      err = (err + d).slice(-8000);
      for (const l of String(d).split('\n')) if (l.trim()) log(l.trim());
    });
    child.stdout.on('data', (d) => {
      out += d;
      const nl = out.indexOf('\n');
      if (nl < 0 || done) return;
      const ready = parseReady(out.slice(0, nl));
      if (ready) finish(null, ready);
      else finish(new Error('The Taskdesk network helper answered something unexpected.'));
    });
    child.on('exit', (code) => finish(new Error(errorText(err, code))));
    child.stdin.on('error', () => {});
    if (key) child.stdin.write(`${key}\n`);
  });
}

/**
 * The live proxy for the Mac's own Taskdesk service (server/macagent.ts reaches the server's computer channel through
 * it): its address and secret, for this person only (0600), gone when the app quits.
 */
function writeLive(file, { url, secret }) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, `${JSON.stringify({ url, secret, pid: process.pid })}\n`, { mode: 0o600 });
  fs.renameSync(tmp, file);
}
function removeLive(file) {
  try {
    fs.rmSync(file, { force: true });
  } catch {}
}

/** The first page the window loads: the proxy sets its cookie and sends the page on to `/` without the secret. */
const firstPage = (url, secret) => `${url}/?taskdesk-net=${encodeURIComponent(secret)}`;

/** For session.webRequest.onBeforeSendHeaders: the secret on every request of the app to the proxy, nothing else. */
function withSecret(requestHeaders, reqUrl, origin, secret) {
  if (!secret) return requestHeaders;
  try {
    const u = new URL(reqUrl);
    const o = `${u.protocol.replace(/^ws/, 'http')}//${u.host}`;
    if (o !== origin) return requestHeaders;
  } catch {
    return requestHeaders;
  }
  return { ...requestHeaders, [HEADER]: secret };
}

module.exports = {
  HEADER,
  portPlan,
  PORT_MIN,
  PORT_MAX,
  binName,
  helperPath,
  looksLikeJoin,
  parseJoin,
  serverName,
  stateDir,
  deviceName,
  randomPort,
  portFree,
  waitPortFree,
  freePort,
  helperArgs,
  parseReady,
  errorText,
  start,
  writeLive,
  removeLive,
  firstPage,
  withSecret,
};
