// Load test of the service without real Claude sessions (they cost money): this process IS the service (it imports
// server/index.ts) and drives the store the way busy turns do: streamed text deltas, tool calls with their results a
// moment later, assistant text, cost updates. It prints CPU (% of one core), RSS, heap and event-loop delay every
// LOAD_EVERY ms, as JSON lines.
//
//   node scripts/load/gen.mjs /tmp/td-load-a 1600
//   env -i PATH=$PATH HOME=/tmp/td-load-home TASKDESK_DATA=/tmp/td-load-a TASKDESK_PORT=5310 \
//     TASKDESK_RETRO=off TASKDESK_PRICES=off TASKDESK_OPEN_MODELS=off TASKDESK_VERSION_CHECK=off \
//     LOAD_WORKING=30 node scripts/load/sim.ts
//   node scripts/load/clients.mjs 5310 5 2      # 5 WebSocket windows, 2 phones polling every 4 s
//
// Always a fresh data folder and HOME, never the service's own (no TASKDESK_SOCKET / TASKDESK_ADMIN_SOCKET).
import { monitorEventLoopDelay } from 'node:perf_hooks';

if (process.env.TASKDESK_SOCKET || process.env.TASKDESK_ADMIN_SOCKET) throw new Error('refusing: a load test never uses the service sockets');
if (!process.env.TASKDESK_DATA?.startsWith('/tmp/')) throw new Error('refusing: TASKDESK_DATA must be a /tmp folder');

// Before the service's own SIGTERM handler: the simulated turns are not real sessions, so nothing may try to resume
// them (drain + recover would start Claude Code for them).
let simulated: string[] = [];
process.once('SIGTERM', () => {
  for (const id of simulated) store.updateTask(id, { busy: false, status: 'input', pending: 'done' });
});
await import('../../server/index.ts');
const store = await import('../../server/store.ts');

const WORKING = Number(process.env.LOAD_WORKING ?? 0);
const EVERY = Number(process.env.LOAD_EVERY ?? 10_000);
const DELTA_MS = Number(process.env.LOAD_DELTA_MS ?? 60); // ~16 text deltas a second per working task
const TOOL_MS = Number(process.env.LOAD_TOOL_MS ?? 1500);

const words = 'the agent reads files runs tests fixes the build and writes a short report'.split(' ');
const say = (n: number) => Array.from({ length: n }, (_, i) => words[(i * 7 + n) % words.length]).join(' ');

// After the service's start (recover() runs once it listens): a busy task it finds would be resumed for real.
await new Promise((r) => setTimeout(r, 8000));
const working = store
  .listTasks()
  .filter((t) => t.status !== 'archived')
  .slice(0, WORKING);
simulated = working.map((t) => t.id);
for (const t of working) store.updateTask(t.id, { status: 'working', busy: true, pending: null, turnStartedAt: Date.now() });
let n = 0;
for (const t of working) {
  const off = Math.random() * 1000;
  setTimeout(() => {
    setInterval(() => store.broadcast({ type: 'delta', taskId: t.id, text: `${say(3)} ` }), DELTA_MS);
    setInterval(() => {
      const ev = store.addEvent(t.id, { kind: 'tool', name: ++n % 2 ? 'Bash' : 'Read', summary: say(8), input: JSON.stringify({ command: say(12) }) });
      setTimeout(() => store.patchEvent(t.id, ev.id, { result: say(300) }), 400);
    }, TOOL_MS);
    setInterval(() => {
      store.broadcast({ type: 'delta-clear', taskId: t.id });
      store.addEvent(t.id, { kind: 'assistant', text: say(80) });
    }, 6000);
    setInterval(() => store.updateTask(t.id, { costUsd: Math.random() * 10, contextUsed: Math.floor(Math.random() * 300000) }), 4000);
  }, off);
}

const h = monitorEventLoopDelay({ resolution: 2 });
h.enable();
let cpu = process.cpuUsage();
let at = performance.now();
setInterval(() => {
  const c = process.cpuUsage(cpu);
  const dt = performance.now() - at;
  cpu = process.cpuUsage();
  at = performance.now();
  const m = process.memoryUsage();
  const line = {
    t: Math.round(process.uptime()),
    cpu: +(((c.user + c.system) / 1000 / dt) * 100).toFixed(1),
    sys: +((c.system / 1000 / dt) * 100).toFixed(1),
    rssMB: Math.round(m.rss / 1e6),
    heapMB: Math.round(m.heapUsed / 1e6),
    eldP50: +(h.percentile(50) / 1e6).toFixed(1),
    eldP99: +(h.percentile(99) / 1e6).toFixed(1),
    eldMax: +(h.max / 1e6).toFixed(1),
    working: WORKING,
    ...store.saveStats(),
  };
  h.reset();
  console.log(`LOAD ${JSON.stringify(line)}`);
}, EVERY);
