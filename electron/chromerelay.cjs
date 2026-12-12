// The Chrome extension on a computer joined to a server's Taskdesk network (docs/mesh.md, #1732). The server's name
// there resolves only in this app's own network helper, whose proxy needs the per-start secret (X-Taskdesk-Net), so
// Chrome itself cannot reach the server at all. This app therefore listens on 127.0.0.1:<port> for the extension
// and forwards exactly two things to the server through the helper's proxy, adding the secret: POST
// /chromebridge/pair (the confirm page trades its one-time code) and the /chromebridge WebSocket. The pairing offer
// names ws://127.0.0.1:<port>/chromebridge (the extension accepts ws:// only on this computer). The port is picked
// once and kept (chrome-relay.json in the app's user data): the extension saves the address when it pairs.
//
// Only a Chrome extension may use it (Origin chrome-extension://<id>, which a web page cannot send) and only with
// Host 127.0.0.1:<port> (DNS rebinding). The server still checks the bridge token and the person (the helper's node
// is this person's device), so the relay gives nothing the extension did not already have.
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');

const EXT_ORIGIN = /^chrome-extension:\/\/[a-p]{32}$/;
const PAIR_PATH = '/chromebridge/pair';
const WS_PATH = '/chromebridge';
const PORT_MIN = 40000;
const PORT_MAX = 48999;
// Headers that belong to one hop only (RFC 9110 7.6.1); the WebSocket's own Connection/Upgrade are set again.
const HOP = new Set(['host', 'connection', 'keep-alive', 'proxy-connection', 'te', 'trailer', 'transfer-encoding', 'upgrade', 'x-taskdesk-net']);

/** The address the extension saves when it pairs through this relay. */
const relayUrl = (port) => `ws://127.0.0.1:${port}${WS_PATH}`;

/** The saved port, or 0. */
function readPort(file) {
  try {
    const p = Number(JSON.parse(fs.readFileSync(file, 'utf8')).port);
    return Number.isInteger(p) && p >= 1024 && p <= 65535 ? p : 0;
  } catch {
    return 0;
  }
}
function writePort(file, port) {
  try {
    fs.writeFileSync(file, `${JSON.stringify({ port })}\n`, { mode: 0o600 });
  } catch {
    // not saved: the next start picks a port again, and Connect hands the extension the new address
  }
}

/** Whether a request may go through: the relay's own Host, a Chrome extension's Origin and one of the two paths. */
function allowed({ host, origin, method, path, upgrade }, port) {
  if (host !== `127.0.0.1:${port}`) return { ok: false, status: 421 };
  if (!EXT_ORIGIN.test(String(origin || ''))) return { ok: false, status: 403 };
  const pathname = String(path || '').split('?')[0];
  if (upgrade) return pathname === WS_PATH ? { ok: true } : { ok: false, status: 404 };
  if (pathname !== PAIR_PATH) return { ok: false, status: 404 };
  if (method === 'OPTIONS') return { ok: true, preflight: true };
  return method === 'POST' ? { ok: true } : { ok: false, status: 405 };
}

/** The request's headers for the helper's proxy: without the hop ones, with its Host and secret. Pure. */
function forwardHeaders(headers, listen, secret) {
  const out = {};
  for (const [k, v] of Object.entries(headers || {})) if (!HOP.has(k.toLowerCase()) && v !== undefined) out[k] = v;
  out.host = listen;
  out['X-Taskdesk-Net'] = secret;
  return out;
}

/**
 * Starts the relay. proxy() answers the helper's {listen, secret} or null while it is down; ensure() starts it (the
 * relay waits for it once). Resolves { port, url, close }. portFile keeps the port across starts.
 */
function start({ proxy, ensure = async () => {}, portFile = '', port: wanted = 0, random = Math.random, log = () => {} }) {
  const up = async () => {
    let p = proxy();
    if (!p) {
      await Promise.resolve(ensure()).catch(() => {});
      p = proxy();
    }
    return p;
  };
  let port = 0;
  // Open bridge connections (upgraded sockets are outside the server's own bookkeeping): close() ends them too.
  const open = new Set();
  const srv = http.createServer(async (req, res) => {
    const a = allowed({ host: req.headers.host, origin: req.headers.origin, method: req.method, path: req.url }, port);
    if (!a.ok) return void res.writeHead(a.status, { 'content-type': 'text/plain', connection: 'close' }).end();
    const origin = String(req.headers.origin);
    if (a.preflight) {
      res.writeHead(204, { 'access-control-allow-origin': origin, 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'content-type', vary: 'Origin' });
      return void res.end();
    }
    const p = await up();
    const fail = (status, error) => {
      if (res.headersSent) return void res.destroy();
      res.writeHead(status, { 'content-type': 'application/json', 'access-control-allow-origin': origin, vary: 'Origin' });
      res.end(JSON.stringify({ error }));
    };
    if (!p) return fail(502, 'The desktop app is not connected to your Taskdesk network right now. Open it and try again.');
    const [h, pt] = p.listen.split(':');
    const out = http.request({ host: h, port: Number(pt), method: req.method, path: req.url, headers: forwardHeaders(req.headers, p.listen, p.secret) }, (r) => {
      res.writeHead(r.statusCode || 502, r.headers);
      r.pipe(res);
    });
    out.on('error', (e) => fail(502, `No connection to the server: ${e.message}`));
    req.pipe(out);
  });
  srv.on('upgrade', async (req, socket, head) => {
    socket.on('error', () => {});
    open.add(socket);
    socket.on('close', () => open.delete(socket));
    const a = allowed({ host: req.headers.host, origin: req.headers.origin, path: req.url, upgrade: true }, port);
    if (!a.ok) return void socket.end(`HTTP/1.1 ${a.status} ${http.STATUS_CODES[a.status]}\r\nconnection: close\r\ncontent-length: 0\r\n\r\n`);
    const p = await up();
    if (!p) return void socket.end('HTTP/1.1 502 Bad Gateway\r\nconnection: close\r\ncontent-length: 0\r\n\r\n');
    const [h, pt] = p.listen.split(':');
    const up2 = net.connect({ host: h, port: Number(pt) }, () => {
      const headers = { ...forwardHeaders(req.headers, p.listen, p.secret), connection: 'Upgrade', upgrade: req.headers.upgrade || 'websocket' };
      const lines = [`${req.method} ${req.url} HTTP/1.1`, ...Object.entries(headers).flatMap(([k, v]) => (Array.isArray(v) ? v : [v]).map((x) => `${k}: ${x}`))];
      up2.write(`${lines.join('\r\n')}\r\n\r\n`);
      if (head?.length) up2.write(head);
      up2.pipe(socket);
      socket.pipe(up2);
    });
    up2.on('error', (e) => {
      log(`relay: ${e.message}`);
      socket.destroy();
    });
    socket.on('close', () => up2.destroy());
    up2.on('close', () => socket.destroy());
  });
  return new Promise((resolve, reject) => {
    const saved = wanted || (portFile ? readPort(portFile) : 0);
    let tries = 0;
    const next = () => PORT_MIN + Math.floor(random() * (PORT_MAX - PORT_MIN + 1));
    const tryPort = (p) => {
      srv.once('error', (err) => (++tries < 20 ? tryPort(next()) : reject(err)));
      srv.listen(p, '127.0.0.1', () => {
        srv.removeAllListeners('error');
        port = srv.address().port;
        if (portFile && port !== saved) writePort(portFile, port);
        resolve({ port, url: relayUrl(port), close: () => {
            srv.close();
            srv.closeAllConnections?.();
            for (const s of open) s.destroy();
          }, });
      });
    };
    tryPort(saved || next());
  });
}

module.exports = { EXT_ORIGIN, PAIR_PATH, WS_PATH, allowed, forwardHeaders, readPort, relayUrl, start };
