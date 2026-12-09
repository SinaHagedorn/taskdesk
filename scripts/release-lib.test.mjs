// The pure rules of the release channels (scripts/release-lib.mjs).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  androidBuildOf, betaVersion, buildTags, desktopBuildOf, ciState, compareVersions, iosBuildOf, isGreen, newestBeta, newestStable,
  nextBetaNumber, nextPatch, parseVersion, pickBuild, playBuildFor, releaseChangelog, setPackageVersion, statusText, unreleasedEntries,
} from './release-lib.mjs'

test('versions: parse and order, a beta before its stable version', () => {
  assert.deepEqual(parseVersion('v0.3.1-beta.2'), { major: 0, minor: 3, patch: 1, beta: 2 })
  assert.equal(parseVersion('v0.4.0-rc1'), null)
  assert.equal(parseVersion('desktop-v0.3.12'), null)
  const sorted = ['v0.3.1', 'v0.3.1-beta.10', 'v0.3.0', 'v0.3.1-beta.2', 'v0.10.0', 'v0.4.0-beta.1'].sort(compareVersions)
  assert.deepEqual(sorted, ['v0.3.0', 'v0.3.1-beta.2', 'v0.3.1-beta.10', 'v0.3.1', 'v0.4.0-beta.1', 'v0.10.0'])
  assert.equal(nextPatch('0.3.9'), '0.3.10')
})

test('newest stable and beta tags ignore other tags', () => {
  const tags = ['v0.2.0', 'v0.3.0', 'v0.3.1-beta.1', 'v0.3.1-beta.2', 'android-v1.0.149', 'desktop-v0.3.20', 'ios-b2052']
  assert.equal(newestStable(tags).tag, 'v0.3.0')
  assert.equal(newestBeta(tags).tag, 'v0.3.1-beta.2')
  assert.equal(newestBeta(tags).version, '0.3.1')
  assert.equal(newestBeta(['v0.3.0']), null)
})

test('the next beta number counts up per version', () => {
  const tags = ['v0.3.1-beta.1', 'v0.3.1-beta.3', 'v0.3.2-beta.1', 'v0.3.0']
  assert.equal(nextBetaNumber(tags, '0.3.1'), 4)
  assert.equal(nextBetaNumber(tags, '0.3.2'), 2)
  assert.equal(nextBetaNumber(tags, '0.4.0'), 1)
})

test('a beta version always sorts after the newest stable release', () => {
  assert.equal(betaVersion('0.3.0', ['v0.3.0']), '0.3.1') // package.json not raised yet
  assert.equal(betaVersion('0.3.1', ['v0.3.0']), '0.3.1')
  assert.equal(betaVersion('0.4.0', ['v0.3.0', 'v0.3.1-beta.2']), '0.4.0')
  assert.equal(betaVersion('0.1.0', []), '0.1.0')
})

test('build tags: iPhone build numbers and Android versionCodes', () => {
  assert.equal(iosBuildOf('ios-b2052'), 2052)
  assert.equal(iosBuildOf('ios-bx'), null)
  assert.deepEqual(androidBuildOf('android-v1.0.149'), { versionName: '1.0.149', versionCode: 149 })
  const { ios, android } = buildTags([
    { name: 'ios-b2050', sha: 'a' }, { name: 'ios-b2052', sha: 'c' }, { name: 'android-v1.0.99', sha: 'a' },
    { name: 'android-v1.0.149', sha: 'b' }, { name: 'v0.3.0', sha: 'a' },
  ])
  assert.deepEqual(ios.map((b) => b.build), [2052, 2050])
  assert.deepEqual(android.map((b) => b.versionCode), [149, 99])
  const { desktop } = buildTags([
    { name: 'desktop-v0.3.9', sha: 'a' }, { name: 'desktop-v0.3.62', sha: 'c' }, { name: 'desktop', sha: 'c' },
    { name: 'desktop-stable', sha: 'a' }, { name: 'desktop-v0.4.1', sha: 'd' },
  ])
  assert.deepEqual(desktop.map((b) => b.version), ['0.4.1', '0.3.62', '0.3.9'])
  assert.deepEqual(desktop[1], { name: 'desktop-v0.3.62', sha: 'c', version: '0.3.62' })
  assert.equal(desktopBuildOf('desktop-beta'), null)
})

test('pickBuild: the newest build on or before the commit', async () => {
  // History a ← b ← c ← d; the commit is c.
  const history = ['a', 'b', 'c']
  const contains = async (sha) => history.includes(sha)
  const builds = [{ build: 4, sha: 'd' }, { build: 3, sha: 'c' }, { build: 2, sha: 'a' }]
  assert.equal((await pickBuild(builds, contains)).build, 3)
  assert.equal((await pickBuild([{ build: 4, sha: 'd' }], contains)), null)
})

const run = (name, conclusion, status = 'completed', started_at = '2026-12-08T01:00:00Z') => ({ name, status, conclusion, started_at })
const all = (conclusion) => ['Typecheck, test, build', 'Server mode (Linux)', 'Private data scan'].map((n) => run(n, conclusion))

test('CI state: own checks first, then the pull request it was merged from', () => {
  assert.equal(ciState(all('success')), 'green')
  assert.equal(ciState([...all('success').slice(1), run('Typecheck, test, build', 'failure')]), 'red')
  // master's run was cancelled by the next merge: the pull request's checks count.
  assert.equal(ciState(all('cancelled'), all('success')), 'green-pr')
  assert.equal(ciState([], all('success')), 'green-pr')
  assert.equal(ciState([run('Typecheck, test, build', null, 'in_progress')], null), 'pending')
  assert.equal(ciState(all('cancelled'), null), 'unknown')
  // A re-run that passed replaces the failed run.
  assert.equal(ciState([...all('success'), run('Server mode (Linux)', 'failure', 'completed', '2026-12-08T00:00:00Z')]), 'green')
  assert.ok(isGreen('green') && isGreen('green-pr') && !isGreen('pending'))
})

const CHANGELOG = `# Changelog

Intro.

## Unreleased

- Sidebar: a task without a group stands in "No group".
- Phone apps: switching networks
  keeps the connection.
- Care: newer entry after the beta.

## 0.3.0 (2026-12-07)

- Server first.
`

test('CHANGELOG: entries at the released commit move into the release, later ones stay', () => {
  const atCommit = unreleasedEntries(CHANGELOG).slice(0, 2)
  assert.deepEqual(atCommit, ['- Sidebar: a task without a group stands in "No group".', '- Phone apps: switching networks\n  keeps the connection.'])
  const out = releaseChangelog(CHANGELOG, atCommit, '0.3.1', '2026-12-12')
  assert.equal(out, `# Changelog

Intro.

## Unreleased

- Care: newer entry after the beta.

## 0.3.1 (2026-12-12)

- Sidebar: a task without a group stands in "No group".
- Phone apps: switching networks
  keeps the connection.

## 0.3.0 (2026-12-07)

- Server first.
`)
  const empty = releaseChangelog(CHANGELOG, unreleasedEntries(CHANGELOG), '0.3.1', '2026-12-12')
  assert.match(empty, /## Unreleased\n\n## 0\.3\.1 \(2026-12-12\)\n\n- Sidebar/)
})

test('package.json: only the version changes', () => {
  const text = '{\n  "name": "taskdesk",\n  "version": "0.3.0",\n  "x": 1\n}\n'
  assert.equal(setPackageVersion(text, '0.3.2'), '{\n  "name": "taskdesk",\n  "version": "0.3.2",\n  "x": 1\n}\n')
})

test('status text names each channel, the commits between them and the candidate', () => {
  const text = statusText({
    edge: { sha: 'c'.repeat(40), date: '2026-12-08T10:00:00Z', hours: 1, ios: { build: 2053 }, android: { versionName: '1.0.150', versionCode: 150 } },
    beta: { tag: 'v0.3.1-beta.1', sha: 'b'.repeat(40), date: '2026-12-06T10:00:00Z', hours: 49, ios: { build: 2050 }, android: null },
    stable: null,
    edgeToBeta: [{ sha: 'c', subject: 'Sidebar: filter menu (#499)' }],
    betaToStable: [],
    candidate: { sha: 'c'.repeat(40), ci: 'green-pr', hoursOnMaster: 1, note: '' },
    bugs: [{ number: 12, title: 'Crash on pairing' }],
  })
  assert.match(text, /^edge: cccccccc cccccccc 2026-12-08 10:00 \(1 h ago\) · iPhone 2053 · Android 1\.0\.150 \(150\)/)
  assert.match(text, /beta: v0\.3\.1-beta\.1 .* · iPhone 2050 · Android -/)
  assert.match(text, /stable: none yet/)
  assert.match(text, /edge → beta: 1 commit\(s\)\n {2}- Sidebar: filter menu \(#499\)/)
  assert.match(text, /beta candidate: cccccccc CI green-pr, on master for 1 h/)
  assert.match(text, /open bugs since the last beta: 1\n {2}- #12 Crash on pairing/)
})

test('Android: the planned build while a Play track holds it, else the newest older one (#525)', () => {
  const tracks = [
    { track: 'internal', releases: [{ status: 'completed', versionCodes: ['155'], name: '1.0.155' }] },
    { track: 'beta', releases: [{ status: 'completed', versionCodes: ['149'], name: '1.0.149' }] },
    { track: 'production', releases: [{ status: 'completed', versionCodes: ['141'] }] },
  ]
  // 151 was uploaded to internal, then replaced by 155: Play no longer has it.
  const gone = playBuildFor(tracks, 'beta', 151)
  assert.equal(gone.code, 149)
  assert.equal(gone.fallback, true)
  assert.equal(gone.already, true)
  const prod = playBuildFor(tracks, 'production', 151)
  assert.deepEqual([prod.code, prod.fallback, prod.already, prod.release.track], [149, true, false, 'beta'])
  const fresh = playBuildFor(tracks, 'beta', 155)
  assert.deepEqual([fresh.code, fresh.fallback, fresh.already, fresh.release.name], [155, false, false, '1.0.155'])
  assert.equal(playBuildFor(tracks, 'beta', 140), null)
  assert.equal(playBuildFor([], 'beta', 151), null)
})
