#!/usr/bin/env node
// Renders the disk image's background (assets/dmg/background.svg) to background.png (660×400) and background@2x.png
// (1320×800) with headless Chrome, so the art is plain files the release only copies (scripts/mac-sign.mjs joins the
// two into one HiDPI TIFF on the Mac). Run it after a change to the SVG and commit the PNGs:
//
//   node scripts/dmg-background.mjs [path/to/chrome]
//
// The font is Inter from Google Fonts when the network has it (the SVG falls back to the system's sans-serif).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'assets', 'dmg');
const chrome = process.argv[2] || ['google-chrome', 'chromium', 'chromium-browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((c) => spawnSync(c, ['--version'], { stdio: 'ignore' }).status === 0);
if (!chrome) throw new Error('No Chrome found: pass its path.');
const svg = fs.readFileSync(path.join(dir, 'background.svg'), 'utf8');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'td-dmg-art-'));
try {
  const html = path.join(tmp, 'bg.html');
  fs.writeFileSync(
    html,
    `<!doctype html><html><head><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600&display=block"><style>html,body{margin:0;overflow:hidden}svg{display:block}</style></head><body>${svg}</body></html>`,
  );
  for (const [scale, name] of [[1, 'background.png'], [2, 'background@2x.png']]) {
    const out = path.join(dir, name);
    const r = spawnSync(chrome, ['--headless=new', '--no-sandbox', '--hide-scrollbars', '--disable-gpu', `--force-device-scale-factor=${scale}`, '--window-size=660,400', '--virtual-time-budget=4000', `--screenshot=${out}`, `file://${html}`], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`Chrome failed: ${r.stderr}`);
    console.log(`Wrote ${path.relative(root, out)}`);
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
