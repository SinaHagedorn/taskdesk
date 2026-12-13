// Website logins approved on this Mac (docs/logins.md, "On the Mac"), the Mac's end (Mac mode, used by macagent.ts).
// The helper native/loginskey.swift (built by install.sh into ~/.taskdesk/bin/taskdesk-logins) holds this Mac's
// logins key: a P-256 key made in the Secure Enclave, every use needs Touch ID (or the Mac's password), and it never
// leaves the Mac (the key file holds only the Enclave's wrapped blob, useless anywhere else). This module only starts
// the helper:
// - pairing with the iPhone (macguardmac.ts, pairing v2): the helper makes the key if there is none and prints its
//   public half (`key`); the pairing's one code covers it, so the iPhone learns which key is this Mac's.
// - "logins-ask": an open request of the server. The helper shows it (task, sites, logins, reason), asks for Touch ID,
//   opens the request's sealed tokens and prints them; they go straight back over the Mac channel ("logins-local")
//   and nowhere else (no log, no file). One dialog at a time; "logins-dismiss" (the iPhone answered first) closes it.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import { slugOf } from './onepass.ts';
import { type Sealed, SEALED_V, aadFor, seal } from './sealed.ts';

/** The signed helper of a release (install.sh fetches it: TaskdeskLogins.app, whose keychain group binds the key to
 *  it; docs/logins.md "Bound to the signed helper"), else the one built on this Mac. */
export const signedHelperPath = () => path.join(os.homedir(), '.taskdesk', 'bin', 'TaskdeskLogins.app', 'Contents', 'MacOS', 'taskdesk-logins');
export const loginsHelperPath = () => {
  if (process.env.TASKDESK_LOGINS_HELPER) return process.env.TASKDESK_LOGINS_HELPER;
  const signed = signedHelperPath();
  return fs.existsSync(signed) ? signed : path.join(os.homedir(), '.taskdesk', 'bin', 'taskdesk-logins');
};
export const loginsKeyFile = () => process.env.TASKDESK_LOGINS_KEY_FILE || path.join(os.homedir(), '.taskdesk', 'logins-key.json');
export const hasLoginsHelper = () => fs.existsSync(loginsHelperPath());
/** Whether the helper here carries the keychain group (the signed bundle of a release: a new key is bound to it), as
 *  its `pubkey` says; the hello then names `logins-bind`. Read once per connection (`refreshBind`). */
let bindable = false;
export const canBindHere = () => bindable;
export async function refreshBind(): Promise<boolean> {
  if (!hasLoginsHelper()) return (bindable = false);
  const r = await helper(['pubkey'], null, () => {});
  return (bindable = r.canBind === true);
}

/** Runs the helper: `input` on stdin, the first JSON line of stdout. `keep`: resolve on the first line and let it run
 *  on (the code dialog). Tests replace it. */
export type Helper = (args: string[], input: string | null, started: (p: ChildProcess) => void, keep?: boolean) => Promise<Record<string, unknown>>;
let helper: Helper = (args, input, started, keep) =>
  new Promise((resolve) => {
    let out = '';
    let p: ChildProcess;
    let done = false;
    const end = (v: Record<string, unknown>) => {
      if (done) return;
      done = true;
      out = '';
      resolve(v);
    };
    try {
      p = spawn(loginsHelperPath(), [...args, '--file', loginsKeyFile()], { stdio: [input === null ? 'ignore' : 'pipe', 'pipe', 'ignore'] });
    } catch {
      return end({ ok: false, error: 'The logins helper is missing (scripts/install.sh builds it).' });
    }
    started(p);
    p.stdin?.on('error', () => {}); // EPIPE when it exited first: never crash the service
    if (input !== null) p.stdin?.end(input);
    const line = () => {
      const i = out.indexOf('\n');
      if (i < 0) return null;
      try {
        return JSON.parse(out.slice(0, i)) as Record<string, unknown>;
      } catch {
        return { ok: false };
      }
    };
    p.stdout?.on('data', (d: Buffer) => {
      out += d.toString('utf8');
      if (keep) {
        const l = line();
        if (l) end(l);
      }
    });
    p.on('error', () => end({ ok: false, error: 'The logins helper did not start.' }));
    p.on('close', () => end(line() ?? { ok: false }));
  });
export const _setHelper = (fn: Helper) => void (helper = fn);

/** This Mac's logins key (public half), made now if there is none: for the pairing with the iPhone. null without a
 *  helper or a Secure Enclave. */
export async function loginsKeyForPairing(): Promise<string | null> {
  if (!hasLoginsHelper()) return null;
  const r = await helper(['key'], null, () => {});
  return typeof r.publicKey === 'string' ? r.publicKey : null;
}

export type LoginsAsk = { id: string; rev: number; person: string; taskTitle: string; reason: string; sites: string[]; items: { title: string; host: string; vault: string }[]; minutes: number; sealed: Record<string, Sealed>; vaultNames: Record<string, string>; kind?: 'card'; amount?: string; submit?: boolean };
export type LoginsAnswer = { id: string; rev: number; ok: boolean; tokens?: Record<string, string> };

const ID = /^login_[a-f0-9]{12}$/;
const SLUG = /^[a-z0-9][a-z0-9-]{0,62}$/;
const str = (v: unknown, n: number) => String(v ?? '').slice(0, n);

/** The request as the server sent it, checked (shape and sizes); null when it is not one. */
export function readAsk(m: Record<string, unknown>): LoginsAsk | null {
  if (typeof m.id !== 'string' || !ID.test(m.id) || typeof m.rev !== 'number' || typeof m.person !== 'string' || m.person.length > 80) return null;
  const sealed: Record<string, Sealed> = {};
  const given = m.sealed && typeof m.sealed === 'object' ? (m.sealed as Record<string, Sealed>) : {};
  for (const [slug, s] of Object.entries(given).slice(0, 10)) {
    if (!SLUG.test(slug) || !s || s.v !== SEALED_V || typeof s.epk !== 'string' || typeof s.box !== 'string' || s.box.length > 8000 || s.epk.length > 200) return null;
    sealed[slug] = { v: SEALED_V, epk: s.epk, box: s.box, kid: str(s.kid, 40) };
  }
  if (!Object.keys(sealed).length) return null;
  // The dialog names every vault Touch ID would open (not only what the items say).
  const names = m.vaultNames && typeof m.vaultNames === 'object' ? (m.vaultNames as Record<string, unknown>) : {};
  const vaultNames: Record<string, string> = {};
  // The vault each box opens is fixed by the box itself (its AAD names person and vault slug). A name that is not the
  // slug's own (a vault renamed after its setup keeps its slug) is shown with the slug, so the dialog cannot call
  // "Privat" "Work" without saying which vault it really opens.
  for (const slug of Object.keys(sealed)) {
    if (typeof names[slug] !== 'string') return null;
    const n = str(names[slug], 100).replace(/[\r\n]+/g, ' ').trim();
    vaultNames[slug] = n && slugOf(n) === slug ? n : n ? `${n} (${slug})` : slug;
  }
  const items = (Array.isArray(m.items) ? m.items : []).slice(0, 20).map((i) => ({ title: str((i as { title?: unknown }).title, 120), host: str((i as { host?: unknown }).host, 253), vault: str((i as { vault?: unknown }).vault, 100) }));
  return { id: m.id, rev: m.rev, person: m.person, taskTitle: str(m.taskTitle, 120), reason: str(m.reason, 600), sites: (Array.isArray(m.sites) ? m.sites : []).slice(0, 10).map((x) => str(x, 253)), items, minutes: Math.max(1, Math.min(1440, Number(m.minutes) || 120)), sealed, vaultNames, ...(m.kind === 'card' ? { kind: 'card' as const, submit: m.submit === true, ...(typeof m.amount === 'string' && m.amount ? { amount: str(m.amount, 40) } : {}) } : {}) };
}

/** The dialog's text: what the iPhone shows too. */
export function askText(a: LoginsAsk): { title: string; info: string } {
  if (a.kind === 'card') {
    const card = a.items.map((i) => `• ${i.title} (${i.vault})`).join('\n');
    return {
      title: `Taskdesk: pay with a card on ${a.sites.join(', ')}?`,
      info: `${a.taskTitle}\n\n${card}${a.amount ? `\nAmount: ${a.amount}` : ''}\n\n${a.reason}\n\nOne payment only: Taskdesk types the card into the payment form on ${a.sites.join(', ')}${a.submit ? ' and presses its pay button' : '; the agent presses pay'}. The agent never sees the card. Opens: ${Object.values(a.vaultNames).join(', ')}.`,
    };
  }
  const hours = a.minutes % 60 === 0 ? `${a.minutes / 60} h` : `${a.minutes} min`;
  const items = a.items.map((i) => `• ${i.title} (${i.vault})`).join('\n');
  return { title: `Taskdesk: login for ${a.sites.join(', ')}?`, info: `${a.taskTitle}\n\n${items}\n\n${a.reason}\n\nOpens: ${Object.values(a.vaultNames).join(', ')}. One approval covers this task and these sites for ${hours}. Taskdesk types the login into the server browser; the agent never sees it.` };
}

/** A macOS notification, so a request is seen when the dialog is behind other windows. */
function notify(title: string, text: string) {
  const q = (s: string) => `"${s.replace(/[\\"]/g, ' ').replace(/\s+/g, ' ').slice(0, 200)}"`;
  try {
    const p = spawn('osascript', ['-e', `display notification ${q(text)} with title ${q(title)} sound name "Glass"`], { stdio: 'ignore' });
    p.on('error', () => {});
    p.unref();
  } catch {
    // no notification; the dialog still shows
  }
}
let notifier = notify;
export const _setNotify = (fn: typeof notify) => void (notifier = fn);

type Pending = { a: LoginsAsk; proc?: ChildProcess; gone?: boolean; cancel?: () => void };
const queue: Pending[] = [];
let showing: Pending | null = null;

function next(answer: (a: LoginsAnswer) => void) {
  if (showing) return;
  const p = queue.shift();
  if (!p) return;
  showing = p;
  void run(p, answer).finally(() => {
    if (showing === p) showing = null;
    next(answer);
  });
}

async function run(p: Pending, answer: (a: LoginsAnswer) => void) {
  if (p.gone) return;
  const t = askText(p.a);
  notifier(t.title, `${p.a.taskTitle}: ${p.a.reason}`);
  const input = JSON.stringify({ title: t.title, info: t.info, person: p.a.person, sealed: p.a.sealed });
  const r = await Promise.race([helper(['open'], input, (proc) => (p.proc = proc)), new Promise<Record<string, unknown>>((resolve) => (p.cancel = () => resolve({ ok: false, gone: true })))]);
  if (p.gone) return;
  const tokens = r.ok === true && r.tokens && typeof r.tokens === 'object' ? (r.tokens as Record<string, unknown>) : null;
  if (!tokens) return answer({ id: p.a.id, rev: p.a.rev, ok: false });
  const clean: Record<string, string> = {};
  for (const slug of Object.keys(p.a.sealed)) if (typeof tokens[slug] === 'string') clean[slug] = tokens[slug] as string;
  answer({ id: p.a.id, rev: p.a.rev, ok: true, tokens: clean });
}

/** A request of the server, shown here. A newer revision of the same request replaces the one shown. */
export function loginsAskHere(m: Record<string, unknown>, answer: (a: LoginsAnswer) => void): boolean {
  const a = readAsk(m);
  if (!a || !hasLoginsHelper()) return false;
  const same = [...queue, ...(showing ? [showing] : [])].find((q) => q.a.id === a.id);
  if (same && same.a.rev >= a.rev) return true;
  if (same) loginsDismissHere(a.id);
  queue.push({ a });
  next(answer);
  return true;
}

/** The request is over (answered on the iPhone, denied, ran out): its dialog closes. */
export function loginsDismissHere(id: unknown) {
  for (const p of [...queue, ...(showing ? [showing] : [])]) {
    if (p.a.id !== id) continue;
    p.gone = true;
    p.proc?.kill('SIGTERM');
    p.cancel?.();
    if (showing === p) showing = null;
  }
  for (let i = queue.length - 1; i >= 0; i--) if (queue[i].a.id === id) queue.splice(i, 1);
}

/** For tests. */
export const _state = () => ({ queue: queue.map((p) => p.a.id), showing: showing?.a.id ?? null });

// ---------- this computer as a device of its own (docs/logins.md "Devices") ----------

/** Set up this computer for passwords (the person's click in the app, Settings › Passwords and keys › Your devices › Computers): the
 *  helper makes this computer's logins key in the Secure Enclave if there is none and gives its public half, and
 *  whether the key is bound to the signed helper. `rebind` (Set up again): a signed helper replaces a key of before
 *  with a bound one. */
export async function registerHere(rebind = false): Promise<{ ok: boolean; publicKey?: string; host?: string; bound?: boolean; error?: string }> {
  if (!hasLoginsHelper()) return { ok: false, error: 'The Touch ID helper is missing on this computer (scripts/install.sh builds it; it needs a Mac with Touch ID or a password).' };
  const r = await helper(rebind ? ['key', '--rebind'] : ['key'], null, () => {});
  if (typeof r.publicKey !== 'string') return { ok: false, error: typeof r.error === 'string' ? r.error : 'The Secure Enclave made no key.' };
  return { ok: true, publicKey: r.publicKey, host: os.hostname().replace(/\.local$/, ''), bound: r.bound === true };
}

export type ShareVault = { slug: string; name: string; level: 'free' | 'approval' | 'never'; keepMac: Sealed };

/** The vaults of the share request as the server sent them, checked; null when it is not one. */
export function readShare(m: Record<string, unknown>): { person: string; vaults: ShareVault[] } | null {
  if (typeof m.person !== 'string' || m.person.length > 80 || !Array.isArray(m.vaults)) return null;
  const vaults: ShareVault[] = [];
  for (const raw of m.vaults.slice(0, 50)) {
    const v = raw as Record<string, unknown>;
    const s = v?.keepMac as Sealed | undefined;
    if (typeof v?.slug !== 'string' || !SLUG.test(v.slug) || !['free', 'approval', 'never'].includes(String(v.level))) return null;
    if (!s || s.v !== SEALED_V || typeof s.epk !== 'string' || typeof s.box !== 'string' || s.box.length > 8000 || s.epk.length > 200) return null;
    const n = str(v.name, 100).replace(/[\r\n]+/g, ' ').trim();
    vaults.push({ slug: v.slug, name: n && slugOf(n) === v.slug ? n : n ? `${n} (${v.slug})` : v.slug, level: v.level as ShareVault['level'], keepMac: { v: SEALED_V, epk: s.epk, box: s.box, kid: str(s.kid, 40) } });
  }
  return vaults.length ? { person: m.person, vaults } : null;
}

/**
 * Linking, this computer's half: give the paired phone the vaults only this computer holds. `phoneKey` must be the
 * phone's logins key that the phone this computer trusts signed (the caller checks it, macitemlogins.ts
 * trustedLoginsKey). One Touch ID opens this computer's keep copies; each token is sealed to the phone here, for "keep"
 * (its own reading) and for an approval vault also for "release" (its approvals). The tokens never leave this computer
 * in the clear.
 */
export async function shareHere(m: Record<string, unknown>, phoneKey: string): Promise<{ ok: boolean; boxes?: Record<string, { keep: Sealed; release?: Sealed }>; error?: string }> {
  const req = readShare(m);
  if (!req) return { ok: false, error: 'Bad share request.' };
  if (!hasLoginsHelper()) return { ok: false, error: 'The Touch ID helper is missing on this computer.' };
  const names = req.vaults.map((v) => `• ${v.name}`).join('\n');
  const input = JSON.stringify({
    title: 'Taskdesk: give your phone these vaults?',
    info: `Your phone is linked with this computer. These vaults are only on this computer so far:\n\n${names}\n\nWith Touch ID your phone gets its own copy: it shows them, opens them with Face ID and approves their logins too. Nothing is readable on the server.`,
    person: req.person,
    purpose: 'keep',
    sealed: Object.fromEntries(req.vaults.map((v) => [v.slug, v.keepMac])),
  });
  const r = await helper(['open'], input, () => {});
  const tokens = r.ok === true && r.tokens && typeof r.tokens === 'object' ? (r.tokens as Record<string, unknown>) : null;
  if (!tokens) return { ok: false, error: typeof r.error === 'string' ? r.error : 'Not approved on the computer.' };
  const boxes: Record<string, { keep: Sealed; release?: Sealed }> = {};
  for (const v of req.vaults) {
    const t = tokens[v.slug];
    if (typeof t !== 'string' || !t) continue;
    boxes[v.slug] = { keep: seal(phoneKey, t, aadFor('keep', req.person, v.slug)), ...(v.level === 'approval' ? { release: seal(phoneKey, t, aadFor('release', req.person, v.slug)) } : {}) };
  }
  return { ok: true, boxes };
}
