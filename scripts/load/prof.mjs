#!/usr/bin/env node
// Reads a .cpuprofile (node --cpu-prof) and prints the functions with the most self and inclusive time.
// Usage: node scripts/load/prof.mjs <file.cpuprofile> [selfRows=25] [inclusiveRows=40]
import fs from 'node:fs';

const p = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const byId = new Map(p.nodes.map((n) => [n.id, n]));
const parent = new Map();
for (const n of p.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
const key = (n) => `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.replace(/.*\/(server|web|node_modules|scripts)\//, '$1/')}:${n.callFrame.lineNumber + 1}`;
const self = new Map();
const incl = new Map();
let total = 0;
for (let i = 0; i < p.samples.length; i++) {
  const n = byId.get(p.samples[i]);
  const d = p.timeDeltas[i] ?? 0;
  total += d;
  self.set(key(n), (self.get(key(n)) ?? 0) + d);
  const seen = new Set();
  for (let cur = n; cur; cur = byId.get(parent.get(cur.id))) {
    const k = key(cur);
    if (seen.has(k)) continue;
    seen.add(k);
    incl.set(k, (incl.get(k) ?? 0) + d);
  }
}
const top = (m, n) =>
  [...m]
    .sort((a, b) => b[1] - a[1])
    .filter(([k]) => !/^\((idle|root|program)\)/.test(k))
    .slice(0, n)
    .map(([k, v]) => `${(v / 1000).toFixed(0).padStart(7)}ms ${k}`)
    .join('\n');
console.log(`total ${(total / 1e6).toFixed(1)}s\n-- self\n${top(self, Number(process.argv[3]) || 25)}\n-- inclusive\n${top(incl, Number(process.argv[4]) || 40)}`);
// Optional 4th argument: a function name; prints the heaviest stacks through it.
if (process.argv[5]) {
  const stacks = new Map();
  for (let i = 0; i < p.samples.length; i++) {
    const chain = [];
    for (let cur = byId.get(p.samples[i]); cur; cur = byId.get(parent.get(cur.id))) chain.push(key(cur));
    const at = chain.findIndex((k) => k.startsWith(`${process.argv[5]} `));
    if (at < 0) continue;
    const s = [...chain.slice(Math.max(0, at - 6), at + 1), ...chain.slice(at + 1, at + 6)].join(' < ');
    stacks.set(s, (stacks.get(s) ?? 0) + (p.timeDeltas[i] ?? 0));
  }
  console.log([...stacks].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `${(v / 1000).toFixed(0)}ms ${k}`).join('\n\n'));
}
