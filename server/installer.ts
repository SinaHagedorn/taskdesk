// "Install what Taskdesk needs" (the welcome tour's install step, web/TourInstall.tsx): a fresh computer has nothing
// (no Claude Code, no GitHub CLI, no Homebrew, no Cua Driver), and Taskdesk must work there out of the box. One
// install package, no admin rights, no Homebrew:
//   - Claude Code: Anthropic's own installer (into ~/.local/bin, which the service has on its PATH).
//   - GitHub CLI `gh`: one pinned official release binary (GH below), checked against its SHA-256, into
//     ~/.taskdesk/bin (TOOLS_DIR in env.ts, on the PATH of every session, terminal and `gh` call through cleanEnv).
//   - Cua Driver (macOS only, computer use): its official installer, as scripts/install.sh and scripts/cua-maintain.sh
//     run it (CuaDriver.app + ~/.local/bin/cua-driver), then its connector (`taskdesk add cua-driver`).
// Each item runs as a plain child process; its output goes into a log the tour shows only behind "Details". An item
// already there is ticked at once. Not on a server (its admin installs what it needs). The pure parts are tested in
// installer.test.ts; GET/POST /api/install in routes/setup.ts.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { TOOLS_DIR, cleanEnv } from './env.ts';
import { resolveClaude } from './claudebin.ts';

export type InstallId = 'claude' | 'gh' | 'cua';
/** present: there before this run; waiting: in this run, not started yet; done: this run installed it. */
export type InstallState = 'present' | 'missing' | 'waiting' | 'running' | 'done' | 'failed';
export type InstallItem = { id: InstallId; title: string; about: string; state: InstallState; error?: string };

/** The GitHub CLI release Taskdesk installs: pinned (out for 3 days or more, the repo's supply-chain rule), with the
 *  SHA-256 of each archive from the release's own gh_<version>_checksums.txt. A new version: change both together. */
export const GH = {
  version: '2.106.1',
  assets: {
    'darwin-arm64': { file: 'gh_2.106.1_macOS_arm64.zip', sha256: '629e8b6ea3d0e915091e65ef6477515c839885eba7c188383dc8773702c746d1' },
    'darwin-x64': { file: 'gh_2.106.1_macOS_amd64.zip', sha256: '58e9120d5a62718d5e9f467478e58177fe27a5764c421181742bcd10d961a5ba' },
    'linux-x64': { file: 'gh_2.106.1_linux_amd64.tar.gz', sha256: '1bbab1a7006c882dcfb729ea48dd592958b0a681b38da26692018f941955266d' },
    'linux-arm64': { file: 'gh_2.106.1_linux_arm64.tar.gz', sha256: 'b661012cb007e5bb27ddc95946c1a4280d266f93af0c99cae7623b7480b72024' },
  } as Record<string, { file: string; sha256: string }>,
};
export const ghUrl = (file: string, version = GH.version) => `https://github.com/cli/cli/releases/download/v${version}/${file}`;

/** The gh archive for this platform and CPU, or null (no pinned build: the item says so). Pure. */
export function ghAsset(platform: string, arch: string): { file: string; sha256: string; url: string } | null {
  const a = GH.assets[`${platform}-${arch}`];
  return a ? { ...a, url: ghUrl(a.file) } : null;
}

/** The vendors' official install scripts. Each is downloaded whole first and only then run (as scripts/install.sh does
 *  for Cua), so a dropped connection never runs half a script. */
export const CLAUDE_INSTALL = { url: 'https://claude.ai/install.sh', args: [] as string[] };
/** Cua Driver's, as install.sh runs it: no connector test, no PATH edits (we add the connector). */
export const CUA_INSTALL = { url: 'https://cua.ai/driver/install.sh', args: ['--no-connect', '--no-test', '--no-modify-path'] };
/** How a script run shows in the log. */
export const scriptLine = (s: { url: string; args: string[] }) => `$ bash <(curl -fsSL ${s.url})${s.args.length ? ` ${s.args.join(' ')}` : ''}`;

const TEXT: Record<InstallId, { title: string; about: string }> = {
  claude: { title: 'Claude Code', about: 'The agent that does the work in each task. Anthropic’s own installer.' },
  gh: { title: 'GitHub CLI', about: 'Lets agents clone, push and open pull requests once you sign in to GitHub.' },
  cua: { title: 'Cua Driver', about: 'Lets agents use apps on this Mac in the background, without your mouse.' },
};

/** The items of this computer, in install order. Cua Driver only on macOS (it is a Mac app here; Windows has its own). */
export const itemsFor = (platform: string): InstallId[] => (platform === 'darwin' ? ['claude', 'gh', 'cua'] : ['claude', 'gh']);

/** How far the install is, 0..1: present and done items count; a running one counts half. Pure. */
export function progressOf(items: Pick<InstallItem, 'state'>[]): number {
  if (!items.length) return 1;
  const n = items.reduce((s, i) => s + (i.state === 'present' || i.state === 'done' ? 1 : i.state === 'running' ? 0.5 : 0), 0);
  return Math.round((n / items.length) * 100) / 100;
}

/** One line for the person: what happens now. Pure. */
export function nowLine(items: InstallItem[]): string {
  const run = items.find((i) => i.state === 'running');
  if (run) return `Installing ${run.title}…`;
  const failed = items.filter((i) => i.state === 'failed');
  if (failed.length) return `${failed.map((i) => i.title).join(' and ')} did not install.`;
  if (items.some((i) => i.state === 'missing')) return `${items.filter((i) => i.state === 'missing').length} of ${items.length} still to install.`;
  if (items.some((i) => i.state === 'waiting')) return 'Starting…';
  return 'Everything is installed.';
}

/** The SHA-256 of a file, hex. */
export const sha256Of = (file: string) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');

// ---- detection -----------------------------------------------------------------------------------------------------

const home = () => os.homedir();
const exe = (p: string) => {
  try {
    fs.accessSync(p, fs.constants.X_OK);
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
};
export const claudePath = (): string | null => {
  const p = resolveClaude();
  return p && exe(p) ? p : null;
};
/** gh: ours first, then the usual places (a Homebrew or system gh counts too). */
export const ghPath = (): string | null => [path.join(TOOLS_DIR(), 'gh'), path.join(home(), '.local/bin/gh'), '/opt/homebrew/bin/gh', '/usr/local/bin/gh', '/usr/bin/gh'].find(exe) ?? null;
export const cuaPath = (): string | null => {
  if (process.platform !== 'darwin') return null;
  const bin = [path.join(home(), '.local/bin/cua-driver'), '/usr/local/bin/cua-driver', '/opt/homebrew/bin/cua-driver'].find(exe);
  return bin && fs.existsSync('/Applications/CuaDriver.app') ? bin : null;
};
const present: Record<InstallId, () => string | null> = { claude: claudePath, gh: ghPath, cua: cuaPath };

// ---- running -------------------------------------------------------------------------------------------------------

type Run = { states: Partial<Record<InstallId, InstallState>>; errors: Partial<Record<InstallId, string>>; log: string; running: boolean; startedAt: number };
let run: Run | null = null;
const MAX_LOG = 40_000;
const log = (s: string) => {
  if (run) run.log = (run.log + s).slice(-MAX_LOG);
};

/** What GET /api/install answers. */
export function installStatus(platform: string = process.platform) {
  const items: InstallItem[] = itemsFor(platform).map((id) => {
    const st = run?.states[id];
    const there = !!present[id]();
    const state: InstallState = st === 'running' || st === 'waiting' || st === 'failed' || st === 'done' ? (st === 'failed' && there ? 'done' : st) : there ? 'present' : 'missing';
    return { id, ...TEXT[id], state, ...(state === 'failed' && run?.errors[id] ? { error: run.errors[id] } : {}) };
  });
  return { items, running: !!run?.running, progress: progressOf(items), now: nowLine(items), log: run?.log ?? '', ready: items.every((i) => i.state === 'present' || i.state === 'done') };
}
export type InstallStatus = ReturnType<typeof installStatus>;

/** A program's run (argv, no shell): its output into the log, resolves with the exit code (null: it could not start). */
function execArgv(argv: string[], opts: { env?: Record<string, string>; timeoutMs?: number; shown?: string } = {}): Promise<number | null> {
  const env = opts.env ?? cleanEnv();
  const timeoutMs = opts.timeoutMs ?? 15 * 60_000;
  return new Promise((resolve) => {
    log(`${opts.shown ?? `$ ${argv.join(' ')}`}\n`);
    let child;
    try {
      child = spawn(argv[0], argv.slice(1), { cwd: home(), env, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (e) {
      log(`${(e as Error).message}\n`);
      return resolve(null);
    }
    const t = setTimeout(() => child.kill('SIGTERM'), timeoutMs);
    child.stdout.on('data', (d) => log(String(d)));
    child.stderr.on('data', (d) => log(String(d)));
    child.on('error', (e) => log(`${e.message}\n`));
    child.on('close', (code) => {
      clearTimeout(t);
      resolve(code);
    });
  });
}

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

/** Downloads a vendor's install script whole into a private temp folder, then runs it with bash. Exit code or null. */
export async function runScript(script: { url: string; args: string[] }, opts: { fetchImpl?: Fetch; timeoutMs?: number } = {}): Promise<number | null> {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'td-install-'));
  try {
    const res = await (opts.fetchImpl ?? fetch)(script.url, { redirect: 'follow', signal: AbortSignal.timeout(2 * 60_000) });
    if (!res.ok) {
      log(`The download of ${script.url} failed (HTTP ${res.status}).\n`);
      return null;
    }
    const body = await res.text();
    if (!body.trim()) {
      log(`The download of ${script.url} was empty.\n`);
      return null;
    }
    const file = path.join(tmp, 'install.sh');
    fs.writeFileSync(file, body, { mode: 0o700 });
    return await execArgv(['/bin/bash', file, ...script.args], { timeoutMs: opts.timeoutMs, shown: scriptLine(script) });
  } catch (e) {
    log(`${(e as Error).message}\n`);
    return null;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** Downloads the pinned gh, checks its SHA-256, unpacks it and puts `gh` into `dir`. Throws with a plain reason. */
export async function installGh(opts: { platform?: string; arch?: string; dir?: string; fetchImpl?: Fetch; asset?: { file: string; sha256: string; url: string } | null } = {}): Promise<string> {
  const asset = opts.asset !== undefined ? opts.asset : ghAsset(opts.platform ?? process.platform, opts.arch ?? process.arch);
  if (!asset) throw new Error(`No GitHub CLI build for this computer (${opts.platform ?? process.platform} ${opts.arch ?? process.arch}).`);
  const dir = opts.dir ?? TOOLS_DIR();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'td-gh-'));
  try {
    log(`Downloading ${asset.url}\n`);
    const res = await (opts.fetchImpl ?? fetch)(asset.url, { redirect: 'follow', signal: AbortSignal.timeout(5 * 60_000) });
    if (!res.ok) throw new Error(`The download failed (HTTP ${res.status}).`);
    const file = path.join(tmp, asset.file);
    fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
    const sum = sha256Of(file);
    if (sum !== asset.sha256) throw new Error('The download does not match its checksum, so it was not installed.');
    log(`Checksum OK (${sum.slice(0, 16)}…)\n`);
    const out = path.join(tmp, 'x');
    fs.mkdirSync(out);
    const code = asset.file.endsWith('.zip') ? await execArgv(['/usr/bin/unzip', '-q', file, '-d', out]) : await execArgv(['tar', '-xzf', file, '-C', out]);
    if (code !== 0) throw new Error('The download could not be unpacked.');
    const bin = fs.readdirSync(out).map((d) => path.join(out, d, 'bin', 'gh')).find((p) => fs.existsSync(p));
    if (!bin) throw new Error('The download has no gh in it.');
    fs.mkdirSync(dir, { recursive: true });
    const dest = path.join(dir, 'gh');
    fs.copyFileSync(bin, `${dest}.tmp`);
    fs.chmodSync(`${dest}.tmp`, 0o755);
    fs.renameSync(`${dest}.tmp`, dest);
    log(`Installed ${dest}\n`);
    return dest;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** The steps per item; each throws with a reason for the person. `kit`: the taskdesk command (for Cua's connector). */
const steps: Record<InstallId, (kit: string) => Promise<void>> = {
  claude: async () => {
    const code = await runScript(CLAUDE_INSTALL);
    if (code !== 0 || !claudePath()) throw new Error(code === null ? 'The installer could not be downloaded or started. Check the internet connection and try again.' : 'Anthropic’s installer did not finish. Check the internet connection and try again.');
  },
  gh: async () => {
    await installGh();
  },
  cua: async (kit) => {
    const code = await runScript(CUA_INSTALL, { timeoutMs: 10 * 60_000 });
    if (code !== 0 || !cuaPath()) throw new Error('The Cua Driver installer did not finish. Try again; computer use stays off until then.');
    // The connector: a failure here is not the driver's (the setup checklist offers it again).
    await execArgv([kit, 'add', 'cua-driver']);
  },
};

/**
 * Starts installing what is missing (also items that failed before), one after the other. A run in progress is kept
 * (a second start only returns its status). `onChange` is called after every item (the routes broadcast it).
 */
export function startInstall(opts: { kit: string; onChange?: () => void; platform?: string; only?: InstallId[] } = { kit: 'taskdesk' }) {
  if (run?.running) return installStatus(opts.platform);
  const platform = opts.platform ?? process.platform;
  const todo = itemsFor(platform).filter((id) => (!opts.only || opts.only.includes(id)) && !present[id]());
  run = { states: Object.fromEntries(todo.map((id) => [id, 'waiting'])), errors: {}, log: '', running: todo.length > 0, startedAt: Date.now() };
  if (!todo.length) return installStatus(platform);
  void (async () => {
    for (const id of todo) {
      run!.states[id] = 'running';
      opts.onChange?.();
      log(`\n— ${TEXT[id].title} —\n`);
      try {
        await steps[id](opts.kit);
        run!.states[id] = 'done';
      } catch (e) {
        run!.states[id] = 'failed';
        run!.errors[id] = (e as Error).message;
        log(`${(e as Error).message}\n`);
      }
      opts.onChange?.();
    }
    run!.running = false;
    opts.onChange?.();
  })();
  return installStatus(platform);
}

/** For tests: forget the last run. */
export const resetInstall = () => void (run = null);

/** Demo mode (TASKDESK_DEMO, screenshots): a made-up run on a Mac, each item about 4 s; before a start
 *  (`startedAt` null) all three are missing. Pure. */
export function demoStatus(startedAt: number | null, now = Date.now()) {
  const ids: InstallId[] = ['claude', 'gh', 'cua'];
  const step = 4000;
  const items: InstallItem[] = ids.map((id, i) => {
    let state: InstallState = 'missing';
    if (startedAt !== null) {
      const t = now - startedAt - i * step;
      state = t >= step ? 'done' : t >= 0 ? 'running' : 'waiting';
    }
    return { id, ...TEXT[id], state };
  });
  const lines = [scriptLine(CLAUDE_INSTALL), 'Setting up Claude Code...', '✔ Claude Code successfully installed!', `Downloading ${ghUrl(GH.assets['darwin-arm64'].file)}`, 'Checksum OK', 'Installed ~/.taskdesk/bin/gh', scriptLine(CUA_INSTALL), 'Installing CuaDriver.app…'];
  const shown = startedAt === null ? 0 : Math.min(lines.length, Math.floor((now - startedAt) / 1500) + 1);
  return { items, running: items.some((i) => i.state === 'running' || i.state === 'waiting'), progress: progressOf(items), now: nowLine(items), log: lines.slice(0, shown).join('\n'), ready: items.every((i) => i.state === 'done') };
}
