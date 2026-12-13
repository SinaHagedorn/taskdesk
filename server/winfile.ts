// A file of a Windows PC, read over the computer channel (the desktop app's `run` and `file.read`): a command's answer
// holds 20 KB and file.read 200 KB of text, so PowerShell writes the file gzip+base64 in parts of 180 KB into a folder
// of its own under %TEMP% (td-import-<token>, the same as the import's read, server/computerimport.ts chunksOf), the
// server reads the parts and deletes the folder. The path goes into the script only as base64 (no quoting of what
// the PC named). Used by the password import (Settings › Passwords, Import from your computer), so a Windows PC
// works there as a Mac or Linux computer does.
import { randomBytes } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { runOnMac, type MacPurpose, type MacResult } from './macchannel.ts';
import { chunksOf, cleanupPs } from './computerimport.ts';

import { OWN_FILES, WIN_FILE, readFilePs, recyclePs } from './winfileps.ts';

export { OWN_FILES, WIN_FILE, readFilePs, recyclePs };

type Via = { person: string | null; taskId: string; mac: string; by: string; purpose?: MacPurpose; label?: string };

const why = (r: MacResult) => (r.error || r.output || `exit ${r.exitCode}`).trim().split('\n').pop()?.slice(0, 200) ?? `exit ${r.exitCode}`;

/** Runs a script that writes the parts folder, reads the parts back (base64), deletes the folder. */
export async function readParts(v: Via, script: string, token: string): Promise<string> {
  const run = (command: string) => runOnMac(v.person, v.taskId, { command, timeoutMs: 300_000, mac: v.mac, ...(v.purpose ? { purpose: v.purpose } : {}) }, v.by);
  try {
    const r = await run(script);
    const c = r.exitCode === 0 ? chunksOf(r.output, token) : null;
    if (!c) throw new Error(why(r));
    let out = '';
    const sep = c.dir.includes('\\') ? '\\' : '/';
    for (let i = 0; i < c.count; i++) {
      const f = await runOnMac(v.person, v.taskId, { command: '', action: { name: 'file.read', args: { path: `${c.dir}${sep}part${i}.txt` } }, mac: v.mac, ...(v.purpose ? { purpose: v.purpose } : {}) }, v.by);
      if (f.exitCode !== 0) throw new Error(why(f));
      const part = f.output.trim();
      if (!/^[A-Za-z0-9+/=]*$/.test(part)) throw new Error('an unexpected answer');
      out += part;
    }
    if (out.length !== c.length) throw new Error('the read was cut short');
    return out;
  } finally {
    await run(cleanupPs(token)).catch(() => {});
  }
}

/** One file of a Windows PC as bytes (at most `max`). */
export async function readWindowsFile(v: Via, file: string, max: number): Promise<{ name: string; data: Buffer }> {
  const token = randomBytes(12).toString('hex');
  const data = gunzipSync(Buffer.from(await readParts(v, readFilePs(token, file, max), token), 'base64'), { maxOutputLength: max + 1 });
  if (data.length > max) throw new Error('larger than allowed');
  return { name: file.split(/[\\/]/).pop() || 'export', data };
}

/** Moves the file to the Recycle Bin; why not, or null when it went. */
export async function recycleWindowsFile(v: Via, file: string): Promise<string | null> {
  const r = await runOnMac(v.person, v.taskId, { command: recyclePs(file), timeoutMs: 60_000, mac: v.mac, ...(v.purpose ? { purpose: v.purpose } : {}) }, v.by);
  return r.exitCode === 0 ? null : r.exitCode === 2 ? 'not a file' : why(r);
}
