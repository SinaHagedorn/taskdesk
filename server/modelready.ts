// Which models a person can run: the setup check (/api/setup `models`) and the provider of a new task. Taskdesk works
// without a Claude account too: Codex, OpenRouter, local models (Ollama, LM Studio) or any Anthropic-compatible
// endpoint each count, and Google Antigravity. All but Codex and Antigravity run on the Claude Code binary, which must be installed (no Claude login needed).
import fs from 'node:fs';
import { execFile, execFileSync } from 'node:child_process';
import { claudeConfigured } from './accounts.ts';
import { agyBin } from './antigravity.ts';
import { KINDS, codexBin, engineOf, listProviders, providerStatus, readKeyFor, type Provider } from './providers.ts';
import { getSettings } from './settings.ts';
import { isServer } from './mode.ts';

/** Is the Claude Code binary there (`bin`: an absolute path, or a name on the PATH)? */
export function binInstalled(bin: string): boolean {
  if (bin.startsWith('/')) return fs.existsSync(bin);
  try {
    execFileSync('/bin/sh', ['-c', 'command -v "$1"', '_', bin], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/** `claude auth status` (JSON): true or false when the Claude Code CLI says whether its login works, null when it says nothing usable. Pure. */
export function parseAuthStatus(out: string): boolean | null {
  try {
    const j = JSON.parse(out) as { loggedIn?: unknown };
    return typeof j.loggedIn === 'boolean' ? j.loggedIn : null;
  } catch {
    return null;
  }
}

let authCache: { bin: string; at: number; value: boolean | null } | null = null;
let authGeneration = 0;

/** A browser sign-in completed, so polling or returning to the app should check the new login immediately. */
export function invalidateClaudeLogin() {
  authGeneration += 1;
  authCache = null;
}

/**
 * Does Claude Code's own login work right now (Mac mode)? An account name in ~/.claude.json stays after the token has
 * expired or was revoked, so "configured" is not enough: ask the CLI. Null when it cannot say (an old CLI, no answer):
 * the caller then goes by "configured". Cached for 10 s (the first-start screen asks every 3 s).
 */
export function claudeLoginWorks(bin: string): Promise<boolean | null> {
  if (authCache && authCache.bin === bin && Date.now() - authCache.at < 10_000) return Promise.resolve(authCache.value);
  const generation = authGeneration;
  return new Promise((resolve) =>
    execFile(bin, ['auth', 'status'], { timeout: 8000 }, (_e, stdout) => {
      const value = parseAuthStatus(String(stdout ?? ''));
      if (generation === authGeneration) authCache = { bin, at: Date.now(), value };
      resolve(value);
    }),
  );
}

/** Without a network call: has the provider what it needs to start (its key, or no key needed)? For the default only. */
export function looksReady(p: Provider, person: string | null): boolean {
  if (p.kind === 'claude') return claudeConfigured(person);
  if (p.kind === 'codex') return !!codexBin();
  if (p.kind === 'antigravity') return !!agyBin();
  return !!KINDS[p.kind].keyOptional || !!readKeyFor(p.key, person);
}

/**
 * The provider a new task starts on when none was picked: the one the person made default (⇧A), else Claude when they
 * have a Claude login, else the first other provider that has its key. Claude when nothing fits (the task then says
 * what is missing). Same result as before for everyone with a Claude account.
 */
export function defaultProvider(person: string | null, providers: Provider[] = listProviders()): { provider: string; model?: string } {
  const use = getSettings(person).use;
  if (use && providers.some((p) => p.id === use.provider)) return use;
  if (looksReady(providers.find((p) => p.kind === 'claude') ?? providers[0], person)) return { provider: 'claude' };
  const other = providers.find((p) => p.kind !== 'claude' && looksReady(p, person));
  return other ? { provider: other.id } : { provider: 'claude' };
}

/**
 * Where a short question without a task goes (askSmall: the To-dos tidy, the Auto place) when there is no Claude login:
 * the person's default provider when it is another one and ready, else the first other ready one. null: none (Claude
 * stays the one to ask, or nothing answers).
 */
export function smallAskProvider(person: string | null, providers: Provider[] = listProviders()): { provider: string; model?: string } | null {
  const use = defaultProvider(person, providers);
  const p = providers.find((x) => x.id === use.provider);
  if (p && p.kind !== 'claude' && looksReady(p, person)) return use;
  const other = providers.find((x) => x.kind !== 'claude' && looksReady(x, person));
  return other ? { provider: other.id } : null;
}

/** Is at least one provider ready for this person, and which (names, for the setup check). */
export async function modelsReady(person: string | null, claudeBin: string): Promise<{ ready: boolean; which: string[] }> {
  const installed = binInstalled(claudeBin);
  const which = await Promise.all(
    listProviders().map(async (p) => {
      // Every provider but Codex and Antigravity runs on Claude Code.
      if (engineOf(p) === 'claude' && !installed) return null;
      if (p.kind === 'claude') {
        if (!claudeConfigured(person)) return null;
        // A name without a working login does not count (Mac mode; a server judges its tokens itself: rejected ones drop out).
        if (!isServer() && (await claudeLoginWorks(claudeBin)) === false) return null;
        return p.name;
      }
      const s = await providerStatus(p, person).catch(() => null);
      return s?.ready ? p.name : null;
    }),
  );
  const names = which.filter((n): n is string => !!n);
  return { ready: names.length > 0, which: names };
}
