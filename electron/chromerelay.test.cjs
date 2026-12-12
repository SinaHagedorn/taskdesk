const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const relay = require('./chromerelay.cjs');

const EXT = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop';
const SECRET = 'a'.repeat(32);

// A stand-in for the network helper's proxy: it refuses requests without its Host and secret, answers the pair POST
// and echoes a raw upgraded stream.
async function fakeProxy() {
  const seen = [];
  const sockets = new Set();
  const srv = http.createServer((req, res) => {
    seen.push({ method: req.method, url: req.url, headers: req.headers });
    if (req.headers.host !== listen || req.headers['x-taskdesk-net'] !== SECRET) return void res.writeHead(403).end();
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': req.headers.origin }).end(JSON.stringify({ token: 't', got: body })));
  });
  srv.on('upgrade', (req, socket) => {
    sockets.add(socket);
    seen.push({ upgrade: true, url: req.url, headers: req.headers });
    if (req.headers.host !== listen || req.headers['x-taskdesk-net'] !== SECRET) return void socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
    socket.write('HTTP/1.1 101 Switching Protocols\r\nconnection: Upgrade\r\nupgrade: websocket\r\n\r\n');
    socket.on('data', (d) => socket.write(`echo:${d}`));
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const listen = `127.0.0.1:${srv.address().port}`;
  return { srv, listen, seen, close: () => (srv.close(), srv.closeAllConnections(), sockets.forEach((x) => x.destroy())) };
}

function request(port, { method = 'POST', path: p = '/chromebridge/pair', origin = EXT, host = `127.0.0.1:${port}`, body = '' } = {}) {
  return new Promise((resolve, reject) => {
    const headers = { host, 'content-type': 'text/plain' };
    if (origin) headers.origin = origin;
    const req = http.request({ host: '127.0.0.1', port, method, path: p, headers }, (res) => {
      let b = '';
      res.on('data', (c) => (b += c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: b }));
    });
    req.on('error', reject);
    req.end(body);
  });
}

function upgrade(port, { origin = EXT, p = '/chromebridge?token=t' } = {}) {
  return new Promise((resolve, reject) => {
    const s = net.connect(port, '127.0.0.1', () => {
      s.write(`GET ${p} HTTP/1.1\r\nhost: 127.0.0.1:${port}\r\n${origin ? `origin: ${origin}\r\n` : ''}connection: Upgrade\r\nupgrade: websocket\r\nsec-websocket-version: 13\r\nsec-websocket-key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n`);
    });
    let buf = '';
    s.on('data', (d) => {
      buf += d;
      if (buf.includes('\r\n\r\n') && !s.sent) {
        s.sent = true;
        if (/^HTTP\/1\.1 101/.test(buf)) s.write('hello');
        else return void (s.destroy(), resolve(buf));
      }
      if (buf.includes('echo:hello')) {
        s.destroy();
        resolve(buf);
      }
    });
    s.on('error', reject);
    s.on('close', () => resolve(buf));
  });
}

test('allowed: only the relay host, a Chrome extension origin and the two bridge paths', () => {
  const ok = { host: '127.0.0.1:41000', origin: EXT, method: 'POST', path: '/chromebridge/pair' };
  assert.equal(relay.allowed(ok, 41000).ok, true);
  assert.equal(relay.allowed({ ...ok, host: 'evil.example.com:41000' }, 41000).status, 421);
  assert.equal(relay.allowed({ ...ok, origin: 'https://evil.example.com' }, 41000).status, 403);
  assert.equal(relay.allowed({ ...ok, origin: '' }, 41000).status, 403);
  assert.equal(relay.allowed({ ...ok, path: '/api/tasks' }, 41000).status, 404);
  assert.equal(relay.allowed({ ...ok, method: 'GET' }, 41000).status, 405);
  assert.equal(relay.allowed({ ...ok, path: '/chromebridge?token=x', upgrade: true }, 41000).ok, true);
  assert.equal(relay.allowed({ ...ok, path: '/macchannel', upgrade: true }, 41000).status, 404);
});

test('forwardHeaders: the proxy host and secret, no hop headers, no secret the caller sent', () => {
  const h = relay.forwardHeaders({ host: '127.0.0.1:1', origin: EXT, connection: 'keep-alive', 'x-taskdesk-net': 'guess', 'content-type': 'text/plain' }, '127.0.0.1:2', SECRET);
  assert.deepEqual(h, { origin: EXT, 'content-type': 'text/plain', host: '127.0.0.1:2', 'X-Taskdesk-Net': SECRET });
});

test('the relay forwards pairing and the bridge WebSocket through the helper proxy with its secret', async () => {
  const p = await fakeProxy();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chromerelay-'));
  const portFile = path.join(dir, 'chrome-relay.json');
  const r = await relay.start({ proxy: () => ({ listen: p.listen, secret: SECRET }), portFile });
  try {
    assert.equal(r.url, `ws://127.0.0.1:${r.port}/chromebridge`);
    assert.equal(relay.readPort(portFile), r.port, 'port kept for the next start');
    const ok = await request(r.port, { body: '{"code":"c"}' });
    assert.equal(ok.status, 200);
    assert.deepEqual(JSON.parse(ok.body), { token: 't', got: '{"code":"c"}' });
    assert.equal(ok.headers['access-control-allow-origin'], EXT);
    assert.equal(p.seen.at(-1).headers.origin, EXT, 'the server still sees the extension origin');
    // A web page (other Origin), another Host or another path never reach the proxy.
    const n = p.seen.length;
    assert.equal((await request(r.port, { origin: 'https://evil.example.com' })).status, 403);
    assert.equal((await request(r.port, { host: 'evil.example.com' })).status, 421);
    assert.equal((await request(r.port, { path: '/api/tasks' })).status, 404);
    assert.match(await upgrade(r.port, { origin: 'https://evil.example.com' }), /^HTTP\/1\.1 403/);
    assert.match(await upgrade(r.port, { p: '/macchannel' }), /^HTTP\/1\.1 404/);
    assert.equal(p.seen.length, n);
    // The WebSocket goes through, query and all.
    const ws = await upgrade(r.port);
    assert.match(ws, /^HTTP\/1\.1 101/);
    assert.match(ws, /echo:hello/);
    assert.equal(p.seen.at(-1).url, '/chromebridge?token=t');
  } finally {
    r.close();
    p.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the relay starts the helper once when it is down, and says so when it stays down', async () => {
  let ensured = 0;
  const r = await relay.start({ proxy: () => null, ensure: async () => void ensured++ });
  try {
    const res = await request(r.port);
    assert.equal(res.status, 502);
    assert.match(JSON.parse(res.body).error, /not connected to your Taskdesk network/);
    assert.equal(ensured, 1);
    assert.match(await upgrade(r.port), /^HTTP\/1\.1 502/);
  } finally {
    r.close();
  }
});
