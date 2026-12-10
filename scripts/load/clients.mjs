#!/usr/bin/env node
// The clients of a load test (sim.ts): N app windows on the WebSocket and P phones that poll the task list every 4 s
// with If-None-Match, like the phone apps. Prints per interval: messages and MB the windows got, polls, 200s/304s and
// the polls' p50/max time. Usage: node scripts/load/clients.mjs <port> [windows=2] [phones=2] [everyMs=10000]
import WebSocket from 'ws';

const port = Number(process.argv[2]);
const W = Number(process.argv[3] ?? 2);
const P = Number(process.argv[4] ?? 2);
const EVERY = Number(process.argv[5] ?? 10_000);
const base = `http://127.0.0.1:${port}`;
const stats = { frames: 0, msgs: 0, bytes: 0, polls: 0, ok: 0, notModified: 0, times: [] };

for (let i = 0; i < W; i++) {
  const open = () => {
    // Like the web app: batched live messages where the service has them (an older one ignores the query).
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?batch=1`, { headers: { origin: base } });
    ws.on('message', (d) => {
      stats.frames++;
      const s = d.toString();
      stats.msgs += s.startsWith('[') ? JSON.parse(s).length : 1;
      stats.bytes += d.length;
    });
    ws.on('close', () => setTimeout(open, 1000));
    ws.on('error', () => {});
  };
  open();
}
for (let i = 0; i < P; i++) {
  let etag = '';
  const poll = async () => {
    const t0 = performance.now();
    try {
      // The phone listener (mobile.ts) on its port (TASKDESK_MOBILE_PORT = port + 1000 in run.sh), like the phone apps.
      const res = await fetch(`http://127.0.0.1:${port + 1000}/api/tasks?archived=none`, { headers: { authorization: `Bearer ${process.env.PHONE_TOKEN}`, 'accept-encoding': 'gzip', ...(etag ? { 'if-none-match': etag } : {}) } });
      await res.arrayBuffer();
      stats.polls++;
      if (res.status === 304) stats.notModified++;
      else if (res.ok) stats.ok++;
      etag = res.headers.get('etag') ?? etag;
    } catch {}
    stats.times.push(performance.now() - t0);
  };
  setTimeout(() => setInterval(poll, 4000), i * 1000);
}
setInterval(() => {
  const t = stats.times.sort((a, b) => a - b);
  console.log(`CLIENTS ${JSON.stringify({ frames: stats.frames, msgs: stats.msgs, MB: +(stats.bytes / 1e6).toFixed(2), polls: stats.polls, ok200: stats.ok, n304: stats.notModified, pollP50: Math.round(t[Math.floor(t.length / 2)] ?? 0), pollMax: Math.round(t.at(-1) ?? 0) })}`);
  Object.assign(stats, { frames: 0, msgs: 0, bytes: 0, polls: 0, ok: 0, notModified: 0, times: [] });
}, EVERY);
