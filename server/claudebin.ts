// Where Claude Code is on this machine: the one answer every part asks (the runner's sessions, the setup info's
// `claude`, the welcome tour's install list and the account sign-in), so they never disagree: a model step stuck
// with every button off, or a second copy installed next to one the person already has (nvm, volta, bun, mise, npm).
// Order: TASKDESK_CLAUDE, then the usual install places (also right after the tour installed it, before a new shell
// has ~/.local/bin on its PATH), then a lookup on the PATH the sessions get (cleanEnv). Tests claudebin.test.ts.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cleanEnv } from './env.ts';
import { isServer } from './mode.ts';

/** An executable file (not a folder, not a dangling link). */
export function isExecutable(p: string): boolean {
  try {
    fs.accessSync(p, fs.constants.X_OK);
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

/** The fixed install places, best first: Claude Code's own installer, its old local install, then the system's. */
export function fixedPlaces(home: string, server: boolean): string[] {
  const own = [path.join(home, '.local/bin/claude'), path.join(home, '.claude/local/claude')];
  return server ? [...own, '/usr/local/bin/claude', '/usr/bin/claude'] : [...own, '/opt/homebrew/bin/claude', '/usr/local/bin/claude', '/usr/bin/claude'];
}

/** Pure: the first executable `claude`, or null. `exec` decides what counts (injected in tests). */
export function resolveClaudeIn(opts: { env: Record<string, string | undefined>; pathVar: string; home: string; server: boolean; exec: (p: string) => boolean }): string | null {
  const forced = opts.env.TASKDESK_CLAUDE;
  if (forced) return forced;
  const fixed = fixedPlaces(opts.home, opts.server).find(opts.exec);
  if (fixed) return fixed;
  for (const dir of opts.pathVar.split(':')) {
    if (!dir || !dir.startsWith('/')) continue; // a relative PATH entry depends on the folder a command runs in
    const p = path.join(dir, 'claude');
    if (opts.exec(p)) return p;
  }
  return null;
}

/** Claude Code's path on this machine, or null when it is not installed. */
export function resolveClaude(): string | null {
  return resolveClaudeIn({ env: process.env, pathVar: cleanEnv().PATH ?? '', home: os.homedir(), server: isServer(), exec: isExecutable });
}

/** Is Claude Code installed here (the resolver found an executable)? */
export function claudeInstalled(): boolean {
  const p = resolveClaude();
  return !!p && isExecutable(p);
}
