#!/usr/bin/env node
// Builds the Chrome Web Store package of the Taskdesk extension: dist/chrome-extension-<version>.zip with every file
// of chrome-extension/extension/ at the zip's root, and an empty config.js (the store version connects with a connect
// code from Taskdesk, never with a built-in server or token). Usage: pnpm chrome-extension:build [--out <dir>]
// [--version-name <X.Y.Z>|'']. One version across Taskdesk: the manifest's `version` is the store's own counter (it only
// grows, like the desktop app's build number) and stays hidden; the version people see (`version_name`, shown in
// chrome://extensions) is Taskdesk's, from the root package.json (X.Y.Z without -beta.N, so a beta's package is the
// stable's). An empty --version-name leaves it out (a package from before, rebuilt to compare, chrome-store.mjs).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const root = path.resolve(import.meta.dirname, '..');
const src = path.join(root, 'chrome-extension', 'extension');
const outIdx = process.argv.indexOf('--out');
const outDir = outIdx > 0 ? path.resolve(process.argv[outIdx + 1]) : path.join(root, 'dist');
const nameIdx = process.argv.indexOf('--version-name');
const versionName = nameIdx > 0 ? (process.argv[nameIdx + 1] ?? '') : /^\d+\.\d+\.\d+/.exec(JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version)?.[0] ?? '';

const files = {};
const walk = (dir, rel) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) walk(path.join(dir, e.name), r);
    else if (e.isFile() && r !== 'config.js' && r !== 'config.example.js' && !e.name.startsWith('.')) files[r] = fs.readFileSync(path.join(dir, e.name));
  }
};
walk(src, '');
files['config.js'] = Buffer.from('// The store version keeps no server or token here: connect it from Taskdesk (Settings › Agent browser › Your Chrome › Connect).\nexport const CONFIG = {}\n');

const manifest = JSON.parse(files['manifest.json'].toString('utf8'));
if (versionName) {
  if (!/^\d+\.\d+\.\d+$/.test(versionName)) throw new Error(`--version-name ${versionName}: X.Y.Z`);
  manifest.version_name = versionName;
  files['manifest.json'] = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`);
}
if (manifest.host_permissions?.length) throw new Error('The store version asks for no host permissions.');
for (const [name, buf] of Object.entries(files)) {
  if (/\.(js|html)$/.test(name) && /\beval\(|new Function\(|https?:\/\/[^'"\s]+\.js['"]/.test(buf.toString('utf8'))) throw new Error(`${name}: no eval and no remote scripts in the store version.`);
}

// A plain deflate zip (no dependencies).
const crcTable = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (b) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const parts = [];
const central = [];
let offset = 0;
for (const [name, data] of Object.entries(files)) {
  const nameBuf = Buffer.from(name);
  const comp = zlib.deflateRawSync(data, { level: 9 });
  const crc = crc32(data);
  const head = Buffer.alloc(30);
  head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0x0800, 6); head.writeUInt16LE(8, 8);
  head.writeUInt16LE(0, 10); head.writeUInt16LE(0x21, 12); // fixed 1980-01-01 date: the same input gives the same zip
  head.writeUInt32LE(crc, 14); head.writeUInt32LE(comp.length, 18); head.writeUInt32LE(data.length, 22); head.writeUInt16LE(nameBuf.length, 26);
  parts.push(head, nameBuf, comp);
  const c = Buffer.alloc(46);
  c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(8, 10);
  c.writeUInt16LE(0, 12); c.writeUInt16LE(0x21, 14);
  c.writeUInt32LE(crc, 16); c.writeUInt32LE(comp.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(nameBuf.length, 28);
  c.writeUInt32LE(offset, 42);
  central.push(c, nameBuf);
  offset += 30 + nameBuf.length + comp.length;
}
const cd = Buffer.concat(central);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10);
end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
const zip = Buffer.concat([...parts, cd, end]);

fs.mkdirSync(outDir, { recursive: true });
const out = path.join(outDir, `chrome-extension-${manifest.version}.zip`);
fs.writeFileSync(out, zip);
console.log(`${path.relative(root, out)}  ${Object.keys(files).length} files, ${zip.length} bytes, sha256 ${crypto.createHash('sha256').update(zip).digest('hex').slice(0, 16)}`);
