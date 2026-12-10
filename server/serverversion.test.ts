import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkBehind, isStale, newestBeta, newestRelease, pkgVersion, repoOf, running, versionInfo } from './serverversion.ts';

const DAY = 86_400_000;

/** A fake GitHub: `commits/<target>` and `compare/<base>...<sha>` and `tags`. */
function github(opts: { headSha: string; headDate: string; aheadBy: number; tags?: string[] }) {
  const calls: string[] = [];
  const fetcher = (async (url: string) => {
    calls.push(url);
    const p = new URL(url).pathname;
    const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
    if (p.includes('/commits/')) return ok({ sha: opts.headSha, commit: { committer: { date: opts.headDate } } });
    if (p.includes('/compare/')) return ok({ ahead_by: opts.aheadBy, behind_by: 0 });
    if (p.endsWith('/tags')) return ok((opts.tags ?? []).map((name) => ({ name })));
    return new Response('{}', { status: 404 });
  }) as unknown as typeof fetch;
  return { fetcher, calls };
}

test('isStale: many changes or a week old, never when current', () => {
  assert.equal(isStale(0, 30), false);
  assert.equal(isStale(3, 1), false);
  assert.equal(isStale(15, 0), true);
  assert.equal(isStale(1, 7), true);
});

test('repoOf: https and ssh remotes of GitHub', () => {
  assert.equal(repoOf('https://github.com/example/taskdesk.git'), 'example/taskdesk');
  assert.equal(repoOf('git@github.com:example/taskdesk-oss.git'), 'example/taskdesk-oss');
  assert.equal(repoOf('https://github.com/example/taskdesk'), 'example/taskdesk');
  assert.equal(repoOf('https://gitlab.example.com/a/b.git'), null);
  assert.equal(repoOf(null), null);
});

test('newestRelease: the highest vX.Y.Z, other tags ignored', () => {
  assert.equal(newestRelease(['desktop-v1.4.0', 'v0.9.0', 'v0.10.2', 'v0.10.10', 'nightly']), 'v0.10.10');
  assert.equal(newestRelease(['desktop-v1.0.0']), null);
});

test('newestBeta: betas and releases as versions, a release newer than its betas', () => {
  assert.equal(newestBeta(['v0.2.0-beta.1', 'v0.2.0-beta.10', 'v0.2.0-beta.2', 'v0.1.9']), 'v0.2.0-beta.10');
  assert.equal(newestBeta(['v0.2.0-beta.3', 'v0.2.0', 'v0.2.0-beta.10']), 'v0.2.0');
  assert.equal(newestBeta(['v0.2.0', 'v0.3.0-beta.1']), 'v0.3.0-beta.1');
  assert.equal(newestBeta(['v0.10.0-beta.1', 'v0.9.0']), 'v0.10.0-beta.1');
  assert.equal(newestBeta(['v0.3.0-rc1', 'v0.3.0-beta', 'v0.3.0-beta.01', 'v0.2.0']), 'v0.2.0');
  assert.equal(newestBeta(['desktop-v1.0.0']), null);
});

test('checkBehind: edge compares with the default branch', async () => {
  const at = Date.parse('2026-11-20T10:00:00Z');
  const { fetcher, calls } = github({ headSha: 'f'.repeat(40), headDate: '2026-12-06T10:00:00Z', aheadBy: 42 });
  const b = await checkBehind({ commit: 'a'.repeat(40), at }, 'example/taskdesk', 'edge', fetcher, 5);
  assert.deepEqual(b, { commits: 42, days: 16, latest: 'fffffff', stale: true, checkedAt: 5 });
  assert.ok(calls[0].endsWith('/repos/example/taskdesk/commits/HEAD'));
  assert.ok(calls[1].includes(`/compare/${'a'.repeat(40)}...${'f'.repeat(40)}`));
});

test('checkBehind: a current server is not stale', async () => {
  const now = Date.now();
  const { fetcher } = github({ headSha: 'f'.repeat(40), headDate: new Date(now).toISOString(), aheadBy: 0 });
  const b = await checkBehind({ commit: 'f'.repeat(40), at: now - DAY / 2 }, 'example/taskdesk', 'edge', fetcher);
  assert.equal(b?.stale, false);
  assert.equal(b?.commits, 0);
});

test('checkBehind: stable compares with the newest release, and without one says nothing', async () => {
  const at = Date.parse('2026-11-01T00:00:00Z');
  const rel = github({ headSha: 'b'.repeat(40), headDate: '2026-11-03T00:00:00Z', aheadBy: 4, tags: ['v0.2.0', 'v0.3.1'] });
  const b = await checkBehind({ commit: 'a'.repeat(40), at }, 'example/taskdesk', 'stable', rel.fetcher);
  assert.equal(b?.latest, 'v0.3.1');
  assert.equal(b?.stale, false);
  assert.ok(rel.calls.some((u) => u.endsWith('/commits/v0.3.1')));
  const none = github({ headSha: 'b'.repeat(40), headDate: '2026-11-03T00:00:00Z', aheadBy: 4, tags: ['desktop-v1.0.0'] });
  assert.equal(await checkBehind({ commit: 'a'.repeat(40), at }, 'example/taskdesk', 'stable', none.fetcher), null);
});

test('checkBehind: beta compares with the newest beta or release', async () => {
  const at = Date.parse('2026-11-01T00:00:00Z');
  const rel = github({ headSha: 'b'.repeat(40), headDate: '2026-11-03T00:00:00Z', aheadBy: 2, tags: ['v0.3.1', 'v0.4.0-beta.2', 'v0.4.0-beta.1'] });
  const b = await checkBehind({ commit: 'a'.repeat(40), at }, 'example/taskdesk', 'beta', rel.fetcher);
  assert.equal(b?.latest, 'v0.4.0-beta.2');
  assert.ok(rel.calls.some((u) => u.endsWith('/commits/v0.4.0-beta.2')));
  const stable = github({ headSha: 'b'.repeat(40), headDate: '2026-11-03T00:00:00Z', aheadBy: 2, tags: ['v0.3.1', 'v0.4.0-beta.2'] });
  assert.equal((await checkBehind({ commit: 'a'.repeat(40), at }, 'example/taskdesk', 'stable', stable.fetcher))?.latest, 'v0.3.1', 'stable never compares with a beta');
});

test('checkBehind: GitHub errors throw (the caller keeps the last result)', async () => {
  const fetcher = (async () => new Response('{}', { status: 403 })) as unknown as typeof fetch;
  await assert.rejects(checkBehind({ commit: 'a'.repeat(40), at: 1 }, 'example/taskdesk', 'edge', fetcher));
});

test('running: the commit of this checkout', () => {
  const r = running();
  assert.ok(r === null || (/^[0-9a-f]{40}$/.test(r.commit) && r.at > 0));
});

test('the version name is package.json\'s, the same every platform shows (#1008)', () => {
  const v = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
  assert.equal(pkgVersion(), v);
  const prev = process.env.TASKDESK_VERSION_CHECK;
  process.env.TASKDESK_VERSION_CHECK = 'off';
  try {
    assert.equal(versionInfo().version, v);
  } finally {
    if (prev === undefined) delete process.env.TASKDESK_VERSION_CHECK;
    else process.env.TASKDESK_VERSION_CHECK = prev;
  }
});
