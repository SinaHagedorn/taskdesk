const test = require('node:test');
const assert = require('node:assert/strict');
const c = require('./connect.cjs');

test('backoff doubles from 1 s and stops at 15 s', () => {
  const mid = () => 0.5; // no jitter
  assert.deepEqual([0, 1, 2, 3, 4, 5, 9].map((a) => c.backoff(a, mid)), [1000, 2000, 4000, 8000, 15000, 15000, 15000]);
  assert.equal(c.backoff(0, () => 0), 800);
  assert.equal(c.backoff(0, () => 1), 1200);
});

test('reason: local service starting, remote offline or unreachable, server error', () => {
  assert.deepEqual(c.reasonOf({ url: 'http://127.0.0.1:5270', online: false }), { kind: 'starting' });
  assert.deepEqual(c.reasonOf({ url: 'https://myserver.tailxxxx.ts.net', online: false }), { kind: 'offline' });
  assert.deepEqual(c.reasonOf({ url: 'https://myserver.tailxxxx.ts.net', online: true }), { kind: 'unreachable' });
  assert.deepEqual(c.reasonOf({ url: 'https://myserver.tailxxxx.ts.net', online: true, status: 502 }), { kind: 'error', status: 502 });
});

test('page state names the host for a remote server only', () => {
  const remote = c.pageState({ url: 'https://myserver.tailxxxx.ts.net', reason: { kind: 'offline' }, nextAt: 5, attempt: 2 });
  assert.equal(remote.title, 'You are offline');
  assert.equal(remote.host, 'myserver.tailxxxx.ts.net');
  assert.equal(remote.local, false);
  assert.equal(remote.attempt, 2);
  const local = c.pageState({ url: 'http://127.0.0.1:5270', reason: { kind: 'starting' } });
  assert.equal(local.local, true);
  assert.match(c.pageState({ url: 'http://x', reason: { kind: 'error', status: 503 } }).body, /HTTP 503/);
});

test('offline page is a data URL with a Retry button that goes to the retry address', () => {
  const page = decodeURIComponent(c.offlinePage(c.pageState({ url: 'http://127.0.0.1:5270', reason: { kind: 'starting' } })).split(',')[1]);
  assert.match(page, /Retry now/);
  assert.ok(page.includes(JSON.stringify(c.RETRY_URL)));
  assert.match(page, /window\.tdState/);
});

test('offline page state cannot break out of the script', () => {
  const page = decodeURIComponent(c.offlinePage({ kind: 'x', title: '</script><b>', body: '', host: '', local: false, nextAt: null, attempt: 0 }).split(',')[1]);
  assert.ok(!page.includes('</script><b>'));
});

test('outside the Mac: no local service to wait for, the page asks for the server address', () => {
  const s = c.pageState({ url: 'http://127.0.0.1:5270', reason: { kind: 'starting' }, mac: false });
  assert.equal(s.kind, 'noservice');
  assert.equal(s.ask, true);
  assert.match(s.title, /server/);
  // The join link the server's setup gave is the way in (docs/deploy.md); no tailnet address as the example.
  assert.match(s.body, /join link/);
  assert.doesNotMatch(s.body, /ts\.net|Tailscale|https:\/\//);
  const page = decodeURIComponent(c.offlinePage(s).split(',')[1]);
  assert.ok(page.includes(JSON.stringify(c.SERVER_URL)));
  // A remote server that does not answer keeps the field too (to fix a wrong address), with the address filled in.
  const remote = c.pageState({ url: 'https://taskdesk.example.com', reason: { kind: 'unreachable' }, mac: false });
  assert.equal(remote.kind, 'unreachable');
  assert.equal(remote.ask, true);
  assert.equal(remote.server, 'https://taskdesk.example.com');
  // The Mac never asks (install.sh sets the address).
  assert.equal(c.pageState({ url: 'http://127.0.0.1:5270', reason: { kind: 'starting' } }).ask, false);
});

test('Change Server…: every computer, the Mac too, gets the address field and a Cancel', () => {
  for (const mac of [true, false]) {
    const s = c.pageState({ url: 'https://taskdesk.example.com', reason: { kind: 'starting' }, mac, changing: true });
    assert.equal(s.kind, 'noservice');
    assert.equal(s.ask, true);
    assert.equal(s.cancel, true);
    assert.equal(s.server, 'https://taskdesk.example.com');
    const page = decodeURIComponent(c.offlinePage(s).split(',')[1]);
    assert.ok(page.includes('id="c"') && page.includes('Cancel'));
  }
  // The normal start page has no Cancel.
  assert.equal(c.pageState({ url: 'http://127.0.0.1:5270', reason: { kind: 'starting' }, mac: false }).cancel, false);
});

test('on a Mac with its own service, a server that is down offers "Use this Mac"', () => {
  const server = 'https://host.tailXXXX.ts.net';
  for (const reason of [{ kind: 'error', status: 502 }, { kind: 'unreachable' }, { kind: 'offline' }]) {
    const s = c.pageState({ url: server, reason, privateSide: true });
    assert.equal(s.useMac, true, reason.kind);
    const page = decodeURIComponent(c.offlinePage(s).split(',')[1]);
    assert.match(page, /Use this Mac/);
    assert.ok(page.includes(JSON.stringify(c.LOCAL_URL)));
  }
  // Not while the server is only connecting, not for the local service itself, not outside the Mac.
  assert.equal(c.pageState({ url: server, reason: { kind: 'connecting' }, privateSide: true }).useMac, false);
  assert.equal(c.pageState({ url: 'http://127.0.0.1:5270', reason: { kind: 'starting' }, privateSide: true }).useMac, false);
  assert.equal(c.pageState({ url: server, reason: { kind: 'unreachable' }, mac: false, privateSide: true }).useMac, false);
  assert.equal(c.pageState({ url: server, reason: { kind: 'unreachable' } }).useMac, false);
});

test('a server on the Taskdesk network: never "starting", names the server, not the proxy', () => {
  const mesh = { control: 'https://mesh.example.com', target: 'taskdesk.mesh.internal:80', port: 31234 };
  const url = 'http://127.0.0.1:31234';
  assert.deepEqual(c.reasonOf({ url, online: true, mesh: true }), { kind: 'unreachable' });
  assert.deepEqual(c.reasonOf({ url, online: false, mesh: true }), { kind: 'offline' });
  const s = c.pageState({ url, reason: { kind: 'unreachable' }, mac: false, mesh });
  assert.equal(s.kind, 'meshdown');
  assert.doesNotMatch(s.body, /Tailscale/);
  assert.equal(s.host, 'taskdesk.mesh.internal');
  assert.equal(s.local, false);
  assert.equal(s.mesh, true);
  // The Mac shows the field only when asked (Change Server…, a join link).
  assert.equal(c.pageState({ url, reason: { kind: 'starting' }, mac: true }).ask, false);
  assert.equal(c.pageState({ url, reason: { kind: 'starting' }, mac: true, ask: true }).ask, true);
  assert.match(c.offlinePage(s), /join%20code|taskdesk%3A%2F%2Fjoin/);
  // The network is down: the Mac's own Taskdesk is still there.
  assert.equal(c.pageState({ url, reason: { kind: 'unreachable' }, mesh, privateSide: true }).useMac, true);
});

test('a server that cannot be reached offers Change server on the page itself', () => {
  const server = 'https://taskdesk.tailxxxx.ts.net';
  for (const kind of ['unreachable', 'offline', 'error']) assert.equal(c.pageState({ url: server, reason: { kind } }).change, true, kind);
  // The Taskdesk network: the proxy is on this computer, the server is not.
  const mesh = { control: 'https://192-0-2-1.sslip.io', target: 'taskdesk.mesh.internal:80', port: 40000 };
  assert.equal(c.pageState({ url: 'http://127.0.0.1:40000', reason: { kind: 'unreachable' }, mesh }).change, true);
  // Not while it connects or joins, not for this Mac's own service, and not where the address field already shows.
  assert.equal(c.pageState({ url: server, reason: { kind: 'connecting' } }).change, false);
  assert.equal(c.pageState({ url: server, reason: { kind: 'joining' } }).change, false);
  assert.equal(c.pageState({ url: 'http://127.0.0.1:5270', reason: { kind: 'starting' } }).change, false);
  assert.equal(c.pageState({ url: server, reason: { kind: 'unreachable' }, mac: false }).change, false);
  assert.equal(c.pageState({ url: server, reason: { kind: 'starting' }, changing: true }).change, false);
  // The page has the button and its key, and it leads to the address field.
  const html = decodeURIComponent(c.offlinePage(c.pageState({ url: server, reason: { kind: 'unreachable' } })));
  assert.match(html, /Change server<kbd>S<\/kbd>/);
  assert.ok(html.includes(c.CHANGE_URL));
});

test('the network check turns a Wi-Fi without internet into offline, and names the checks', () => {
  const net = require('./netcheck.cjs').reportOf({ network: true, dns: false, internet: false, ping: false, server: false });
  const s = c.pageState({ url: 'https://myserver.tailxxxx.ts.net', reason: { kind: 'unreachable', net } });
  assert.equal(s.kind, 'offline');
  assert.equal(s.title, 'No internet');
  assert.equal(s.checks.length, 5);
  const up = require('./netcheck.cjs').reportOf({ network: true, dns: true, internet: true, ping: true, server: false });
  assert.equal(c.pageState({ url: 'https://x.example.com', reason: { kind: 'offline', net: up } }).kind, 'unreachable');
});

test('Change Server…: Cancel loads the server again although no retry waits', () => {
  assert.equal(c.mayRetry({ loading: false, waiting: false, changing: true }), true);
  assert.equal(c.mayRetry({ loading: false, waiting: true, changing: false }), true);
  assert.equal(c.mayRetry({ loading: false, waiting: false, changing: false }), false);
  assert.equal(c.mayRetry({ loading: true, waiting: true, changing: true }), false);
});

test('the app’s own service: Linux waits for it and offers a server as the second choice', () => {
  const linux = c.pageState({ url: 'http://127.0.0.1:5270', reason: { kind: 'starting' }, mac: false, selfService: true });
  assert.equal(linux.kind, 'starting');
  assert.equal(linux.ask, false);
  assert.equal(linux.server2, true);
  // Without a service of its own the Linux app asks for the address, as before.
  const client = c.pageState({ url: 'http://127.0.0.1:5270', reason: { kind: 'starting' }, mac: false });
  assert.equal(client.kind, 'noservice');
  assert.equal(client.ask, true);
  assert.equal(client.server2, false);
  // Change Server… still asks, with its Cancel.
  const changing = c.pageState({ url: 'http://127.0.0.1:5270', reason: { kind: 'starting' }, mac: true, selfService: true, changing: true });
  assert.equal(changing.kind, 'noservice');
  assert.equal(changing.server2, false);
  assert.match(decodeURIComponent(c.offlinePage(linux)), /Connect to a server instead/);
});
