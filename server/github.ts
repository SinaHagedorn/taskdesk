// The GitHub step of the setup checklist (setupitems.ts `github`): which GitHub login the agents use (`gh`, the
// GitHub CLI), and the command that signs it in from the app's terminal (a device code: the person opens
// github.com/login/device on any device). Multiplayer: `gh` runs as the person, with their own login in their home.
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { cleanEnv } from './env.ts';
import type { Person } from './people.ts';
import { runAs } from './runas.ts';

/** What the terminal runs: the web sign-in (one-time code) with the scopes agents need (repos, workflows), then git's
 *  credential helper, so `git push` over https uses the same login. `GH_PROMPT_DISABLED=1`: in a home without a gh
 *  config, gh would first ask "Authenticate Git with your GitHub credentials? (Y/n)" (and query the terminal), which
 *  the welcome tour never answers; without prompts it prints the code and "Open this URL to continue in your web
 *  browser: https://github.com/login/device" and waits for the approval (web/tourSignIn.ts). The terminal runs on a
 *  server without a browser: `GH_BROWSER=true` makes gh's "open the browser" step succeed silently (instead of failing
 *  with xdg-open errors); the app opens github.com/login/device in the person's own browser (web/api.ts `githubLogin`). */
export const GH_LOGIN_COMMAND = 'GH_PROMPT_DISABLED=1 GH_BROWSER=true gh auth login --hostname github.com --git-protocol https --web --scopes workflow && gh auth setup-git';

/** The login name from `gh api user --jq .login` output; null for anything that is not one. */
export function parseLogin(out: string): string | null {
  const l = out.trim().split('\n').pop()?.trim() ?? '';
  return /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(l) ? l : null;
}

/** Runs `gh api user` as the person (or the service's user); the login, or null (no gh, no login, offline). */
function whoAmI(person: Person | undefined): Promise<string | null> {
  return new Promise((resolve) => {
    if (person) {
      let child: ReturnType<typeof runAs>;
      try {
        child = runAs(person, 'pty', ['-c', 'exec gh api user --jq .login 2>/dev/null'], { cwd: path.join(process.env.TASKDESK_PEOPLE_HOME ?? '/home', person.linuxUser), unit: `td-gh-${randomUUID().replace(/-/g, '').slice(0, 12)}` });
      } catch {
        return resolve(null);
      }
      let out = '';
      child.stdout?.on('data', (d: Buffer) => (out += d.toString()));
      child.stderr?.resume();
      const timer = setTimeout(() => child.kill(), 15_000);
      child.once('error', () => (clearTimeout(timer), resolve(null)));
      child.once('exit', (code) => (clearTimeout(timer), resolve(code === 0 ? parseLogin(out) : null)));
      return;
    }
    execFile('gh', ['api', 'user', '--jq', '.login'], { env: cleanEnv(), timeout: 15_000 }, (err, out) => resolve(err ? null : parseLogin(String(out))));
  });
}

// The checklist asks every few seconds: one `gh` run per person per minute, and a known login for 10 minutes.
const cache = new Map<string, { at: number; login: string | null; run?: Promise<string | null> }>();
const FRESH_MS = 60_000;
const KNOWN_MS = 10 * 60_000;

/** The person's GitHub login as far as known now (never waits for `gh`; starts a check when the answer is old). */
export function githubLogin(person: Person | undefined, now = Date.now()): string | null {
  const key = person?.id ?? '';
  const c = cache.get(key);
  const old = !c || now - c.at > (c.login ? KNOWN_MS : FRESH_MS);
  if (old && !c?.run) {
    const run = whoAmI(person).then((login) => {
      cache.set(key, { at: Date.now(), login });
      return login;
    });
    cache.set(key, { at: c?.at ?? 0, login: c?.login ?? null, run });
  }
  return cache.get(key)?.login ?? null;
}

/** The login once a check has answered; waits up to `waitMs` for the very first check (after a restart the cache is
 *  empty, and "no answer yet" must not read as "not signed in": the checklist would count GitHub as open). */
export async function githubLoginSettled(person: Person | undefined, waitMs = 5_000): Promise<string | null> {
  const known = cache.get(person?.id ?? '');
  if (known && known.at > 0) return githubLogin(person);
  return Promise.race([githubLoginNow(person), new Promise<string | null>((r) => setTimeout(() => r(githubLogin(person)), waitMs).unref?.())]);
}

/** After a sign-in in the terminal: look again at once. */
export const forgetGithubLogin = (person: Person | undefined) => void cache.delete(person?.id ?? '');

/** Waits for the check that runs now (the first call has no answer yet). */
export async function githubLoginNow(person: Person | undefined): Promise<string | null> {
  githubLogin(person);
  return (await cache.get(person?.id ?? '')?.run) ?? cache.get(person?.id ?? '')?.login ?? null;
}
