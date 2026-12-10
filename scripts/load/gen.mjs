#!/usr/bin/env node
// Synthetic data for a load test instance (scripts/load/README in sim.ts): tasks.json + event files shaped like a busy
// server's (about 1600 tasks, most archived; event files with a long tail: median ~45 KB, p90 ~550 KB, p99 ~3 MB).
// Nothing real: titles, prompts and tool output are made up. Usage: node scripts/load/gen.mjs <dataDir> [tasks=1600] [scale=1]
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2];
if (!dir) throw new Error('usage: gen.mjs <dataDir> [tasks] [scale]');
const N = Number(process.argv[3] ?? 1600);
const SCALE = Number(process.argv[4] ?? 1);
fs.mkdirSync(path.join(dir, 'events'), { recursive: true });

let seed = 42;
// mulberry32: a small seeded generator, so every run makes the same data.
const rnd = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const gauss = () => Math.sqrt(-2 * Math.log(rnd() || 1e-9)) * Math.cos(2 * Math.PI * rnd());
const words = 'the agent reads files runs tests fixes the build checks the server and writes a short report about what changed in the branch then opens a pull request'.split(' ');
const text = (n) => Array.from({ length: n }, () => words[Math.floor(rnd() * words.length)]).join(' ');
const hex = (n) => Array.from({ length: n }, () => Math.floor(rnd() * 16).toString(16)).join('');

// Twelve small git checkouts (just .git/HEAD) the tasks work in, so the merge check (streams.ts) finds real edits.
const repos = `${dir.replace(/\/$/, '')}-repos`;
for (let k = 0; k < 12; k++) {
  fs.mkdirSync(path.join(repos, `repo-${k}`, '.git'), { recursive: true });
  fs.writeFileSync(path.join(repos, `repo-${k}`, '.git', 'HEAD'), `ref: refs/heads/feature-${k}\n`);
}
const commands = Array.from({ length: 60 }, (_, i) => ({ name: `cmd-${i}`, description: text(25), argumentHint: '' }));
const now = Date.now();
const tasks = [];
let total = 0;
for (let i = 0; i < N; i++) {
  const id = hex(8);
  const archived = i >= N * 0.37;
  const created = now - Math.floor(rnd() * 60 * 86400_000);
  const t = {
    id,
    title: text(5),
    prompt: text(60 + Math.floor(rnd() * 200)),
    brief: text(18),
    cwd: path.join(repos, `repo-${i % 12}`),
    model: 'claude-opus-4-1',
    status: archived ? 'archived' : 'input',
    busy: false,
    pending: archived ? null : 'done',
    sessionId: `${hex(8)}-${hex(4)}-${hex(4)}-${hex(4)}-${hex(12)}`,
    autoTurns: 0,
    costUsd: rnd() * 20,
    createdAt: created,
    updatedAt: created + 3600_000,
    viewAt: created + 3600_000,
    queue: [],
    lastMode: 'continue',
    mcp: { rule: null, limited: false, servers: Array.from({ length: 8 }, (_, k) => ({ name: `connector-${k}`, status: 'connected' })) },
    commands: i % 3 ? commands : commands.slice(0, 40),
    prs: rnd() < 0.3 ? [`example/repo#${Math.floor(rnd() * 900)}`] : undefined,
    contextUsed: Math.floor(rnd() * 300000),
    lastUuid: `${hex(8)}-${hex(4)}`,
  };
  if (archived) t.archivedAt = t.updatedAt;
  tasks.push(t);
  // Event file: lognormal size.
  const size = Math.min(10e6, 45_000 * Math.exp(1.95 * gauss())) * SCALE;
  const lines = [];
  let bytes = 0;
  let at = created;
  while (bytes < size) {
    const push = (o) => {
      const s = JSON.stringify(o);
      lines.push(s);
      bytes += s.length + 1;
    };
    const uid = hex(12);
    push({ id: uid, at: (at += 1000), kind: 'user', text: text(30), by: 'person', mode: 'continue' });
    push({ patch: uid, fields: { uuid: `${hex(8)}-${hex(4)}`, queued: false } });
    const tools = 3 + Math.floor(rnd() * 12);
    for (let k = 0; k < tools; k++) {
      const tid = hex(12);
      push({ id: tid, at: (at += 2000), kind: 'tool', name: rnd() < 0.5 ? 'Bash' : 'Read', summary: text(8), input: JSON.stringify({ command: text(12) }) });
      push({ patch: tid, fields: { result: text(100 + Math.floor(rnd() * 400)) } });
      if (rnd() < 0.2) push({ id: hex(12), at: (at += 500), kind: 'tool', name: 'Edit', summary: 'src/app.ts', input: JSON.stringify({ file_path: `src/file-${Math.floor(rnd() * 40)}.ts` }), file: `src/file-${Math.floor(rnd() * 40)}.ts`, branch: `feature-${i % 12}-${Math.floor(rnd() * 3)}` });
    }
    push({ id: hex(12), at: (at += 1000), kind: 'assistant', text: text(80) });
    if (rnd() < 0.3) push({ id: hex(12), at: (at += 100), kind: 'done', summary: text(40), links: [], nextSteps: [{ label: 'Do all', description: text(15), kind: 'here' }] });
  }
  total += bytes;
  fs.writeFileSync(path.join(dir, 'events', `${id}.jsonl`), `${lines.join('\n')}\n`);
}
fs.writeFileSync(path.join(dir, 'tasks.json'), JSON.stringify(tasks));
// No first-run tour, no smart order (it would call a model), no memory import.
fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ name: 'Load', tourSeen: true, smartOrder: false }));
fs.writeFileSync(path.join(dir, 'prs-indexed'), 'generated\n');
console.log(`${N} tasks, ${(total / 1e6).toFixed(0)} MB of events in ${dir}`);
