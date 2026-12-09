// The pure rules of the release channels (docs/RELEASING.md, "Channels and promotion"): versions and their order,
// the next beta number, which phone build belongs to a commit, a commit's CI state, the CHANGELOG move of a stable
// release and the text summary of scripts/release-status.mjs. No git, no network: scripts/release-gh.mjs feeds them.
// Tested in release-lib.test.mjs.

/** The checks a commit on master needs (the required checks of master's branch protection). */
export const REQUIRED_CHECKS = ['Typecheck, test, build', 'Server mode (Linux)', 'Private data scan']

/** "v0.3.1-beta.2" or "0.3.1" → { major, minor, patch, beta } (beta: null for a stable version); null when not a version. */
export function parseVersion(text) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-beta\.(\d+))?$/.exec(String(text).trim())
  if (!m) return null
  return { major: +m[1], minor: +m[2], patch: +m[3], beta: m[4] === undefined ? null : +m[4] }
}

/** Semantic order: < 0 when a is older than b. A beta comes before its own stable version (0.3.1-beta.9 < 0.3.1). */
export function compareVersions(a, b) {
  const x = typeof a === 'string' ? parseVersion(a) : a
  const y = typeof b === 'string' ? parseVersion(b) : b
  if (!x || !y) throw new Error(`Not a version: ${!x ? a : b}`)
  for (const k of ['major', 'minor', 'patch']) if (x[k] !== y[k]) return x[k] - y[k]
  if (x.beta === y.beta) return 0
  if (x.beta === null) return 1
  if (y.beta === null) return -1
  return x.beta - y.beta
}

export const formatVersion = (v) => `${v.major}.${v.minor}.${v.patch}${v.beta === null ? '' : `-beta.${v.beta}`}`
export const nextPatch = (version) => { const v = parseVersion(version); if (!v) throw new Error(`Not a version: ${version}`); return `${v.major}.${v.minor}.${v.patch + 1}` }

/** The release tags among `tags` (names), newest first: { tag, version, beta }. */
export function releaseTags(tags) {
  return tags.map((tag) => ({ tag, v: /^v/.test(tag) ? parseVersion(tag) : null })).filter((t) => t.v)
    .sort((a, b) => compareVersions(b.v, a.v)).map(({ tag, v }) => ({ tag, version: formatVersion({ ...v, beta: null }), beta: v.beta }))
}
export const newestStable = (tags) => releaseTags(tags).find((t) => t.beta === null) ?? null
export const newestBeta = (tags) => releaseTags(tags).find((t) => t.beta !== null) ?? null

/**
 * The version a new beta gets: package.json's, or the next patch after the newest stable release when package.json
 * is not newer than it (a beta must sort after the stable version the installs already have).
 */
export function betaVersion(pkgVersion, tags) {
  const stable = newestStable(tags)
  if (!parseVersion(pkgVersion)) throw new Error(`package.json has no plain version: ${pkgVersion}`)
  if (!stable || compareVersions(pkgVersion, stable.version) > 0) return formatVersion({ ...parseVersion(pkgVersion), beta: null })
  return nextPatch(stable.version)
}

/** N of the next `v<version>-beta.N`: one more than the highest so far for that version, else 1. */
export function nextBetaNumber(tags, version) {
  let n = 0
  for (const t of tags) {
    const v = parseVersion(t)
    if (/^v/.test(t) && v && v.beta !== null && formatVersion({ ...v, beta: null }) === version) n = Math.max(n, v.beta)
  }
  return n + 1
}

/** "ios-b2052" → 2052; null for other tags. */
export const iosBuildOf = (tag) => { const m = /^ios-b(\d+)$/.exec(tag); return m ? +m[1] : null }

/**
 * "android-v1.0.149" → { versionName: "1.0.149", versionCode: 149 }: android-release.yml names a build
 * android/VERSION + "." + versionCode. null for other tags.
 */
export function androidBuildOf(tag) {
  const m = /^android-v((?:\d+\.)*(\d+))$/.exec(tag)
  return m ? { versionName: m[1], versionCode: +m[2] } : null
}

/** "desktop-v0.3.62" → { version: "0.3.62", n: [0, 3, 62] }: a build of desktop-release.yml. null for other tags. */
export function desktopBuildOf(tag) {
  const m = /^desktop-v(\d+)\.(\d+)\.(\d+)$/.exec(tag)
  return m ? { version: `${m[1]}.${m[2]}.${m[3]}`, n: [+m[1], +m[2], +m[3]] } : null
}

const byNumbers = (a, b) => b.n[0] - a.n[0] || b.n[1] - a.n[1] || b.n[2] - a.n[2]

/** The build tags among `tags` ({ name, sha }): iPhone, Android and the desktop app, newest build first. */
export function buildTags(tags) {
  const ios = tags.filter((t) => iosBuildOf(t.name) !== null).map((t) => ({ ...t, build: iosBuildOf(t.name) })).sort((a, b) => b.build - a.build)
  const android = tags.filter((t) => androidBuildOf(t.name)).map((t) => ({ ...t, ...androidBuildOf(t.name) })).sort((a, b) => b.versionCode - a.versionCode)
  const desktop = tags.filter((t) => desktopBuildOf(t.name)).map((t) => ({ ...t, ...desktopBuildOf(t.name) })).sort(byNumbers).map(({ n, ...t }) => t)
  return { ios, android, desktop }
}

/**
 * The newest build (of a list sorted newest first) whose commit is on or before the commit: `contains(sha)` says
 * whether the commit has that sha in its history (itself included). It may be async. null when none is.
 */
export async function pickBuild(builds, contains) {
  for (const b of builds) if (await contains(b.sha)) return b
  return null
}

/**
 * A commit's CI state from its own check runs ({ name, status, conclusion }) and, when those did not finish (master's
 * runs are often cancelled by the next merge), from the check runs of the pull request it was merged from:
 * 'green' (its own required checks passed), 'red' (one of them failed), 'green-pr' (the pull request's checks passed;
 * branch protection let it merge), 'pending' (still running, nothing else to go by) or 'unknown'.
 */
export function ciState(own, pr = null, required = REQUIRED_CHECKS) {
  // A check can have several runs (re-runs): the newest one counts.
  const pick = (runs) => {
    const m = new Map()
    for (const r of runs ?? []) {
      if (!required.includes(r.name)) continue
      const had = m.get(r.name)
      if (!had || (r.started_at ?? '') > (had.started_at ?? '')) m.set(r.name, r)
    }
    return m
  }
  const mine = pick(own)
  const bad = ['failure', 'timed_out', 'action_required', 'startup_failure']
  if ([...mine.values()].some((r) => bad.includes(r.conclusion))) return 'red'
  if (required.every((n) => mine.get(n)?.conclusion === 'success')) return 'green'
  if (pr) {
    const theirs = pick(pr)
    if (required.every((n) => theirs.get(n)?.conclusion === 'success')) return 'green-pr'
    if ([...theirs.values()].some((r) => bad.includes(r.conclusion))) return 'red'
  }
  if ([...mine.values()].some((r) => r.status !== 'completed')) return 'pending'
  return 'unknown'
}
export const isGreen = (state) => state === 'green' || state === 'green-pr'

/** The entries ("- " lines and their continuation lines) of the "## Unreleased" section of a CHANGELOG. */
export function unreleasedEntries(md) {
  const lines = md.split('\n')
  const start = lines.findIndex((l) => /^## Unreleased\s*$/.test(l))
  if (start < 0) return []
  const entries = []
  for (let i = start + 1; i < lines.length && !/^## /.test(lines[i]); i++) {
    if (/^- /.test(lines[i])) entries.push(lines[i])
    else if (/^\s+\S/.test(lines[i]) && entries.length) entries[entries.length - 1] += `\n${lines[i]}`
  }
  return entries
}

/**
 * master's CHANGELOG after the stable release `version`: the entries that were in "Unreleased" at the released commit
 * (`released`) move into a new section "## <version> (<date>)" right below "Unreleased"; entries merged after that
 * commit stay under "Unreleased".
 */
export function releaseChangelog(md, released, version, date) {
  const lines = md.split('\n')
  const start = lines.findIndex((l) => /^## Unreleased\s*$/.test(l))
  if (start < 0) throw new Error('CHANGELOG.md has no "## Unreleased" section.')
  let end = start + 1
  while (end < lines.length && !/^## /.test(lines[end])) end++
  const keep = unreleasedEntries(md).filter((e) => !released.includes(e))
  const section = released.length ? released : ['- Small fixes.']
  const out = [...lines.slice(0, start), '## Unreleased', '', ...keep, ...(keep.length ? [''] : []),
    `## ${version} (${date})`, '', ...section, '', ...lines.slice(end)]
  return out.join('\n').replace(/\n{3,}/g, '\n\n')
}

/** package.json's text with another "version", nothing else touched. */
export function setPackageVersion(text, version) {
  if (!/"version":\s*"[^"]*"/.test(text)) throw new Error('package.json has no "version".')
  return text.replace(/"version":\s*"[^"]*"/, `"version": "${version}"`)
}

/** Release notes from commit subjects: "- subject" lines, the PR number kept as a link GitHub renders. */
export const notesFromCommits = (subjects) => subjects.length ? subjects.map((s) => `- ${s}`).join('\n') : '- No changes since the last beta.'

export const hoursSince = (iso, now = Date.now()) => iso ? Math.round((now - Date.parse(iso)) / 36e5) : null

/** The short text of scripts/release-status.mjs for the promotion agent. */
export function statusText(s) {
  const out = []
  const ch = (name, c) => {
    if (!c) { out.push(`${name}: none yet`); return }
    const ios = c.ios ? `iPhone ${c.ios.build}` : 'iPhone -'
    const android = c.android ? `Android ${c.android.versionName} (${c.android.versionCode})` : 'Android -'
    const desktop = c.desktop ? `desktop ${c.desktop.version}` : 'desktop -'
    out.push(`${name}: ${c.tag ?? c.sha.slice(0, 8)} ${c.sha.slice(0, 8)} ${c.date?.slice(0, 16).replace('T', ' ') ?? ''}${c.hours !== null && c.hours !== undefined ? ` (${c.hours} h ago)` : ''} · ${ios} · ${android} · ${desktop}`)
  }
  ch('edge', s.edge)
  ch('beta', s.beta)
  ch('stable', s.stable)
  const list = (title, commits) => {
    out.push(`${title}: ${commits.length} commit(s)`)
    for (const c of commits.slice(0, 30)) out.push(`  - ${c.subject}`)
    if (commits.length > 30) out.push(`  … and ${commits.length - 30} more`)
  }
  list('edge → beta', s.edgeToBeta ?? [])
  list('beta → stable', s.betaToStable ?? [])
  if (s.candidate) out.push(`beta candidate: ${s.candidate.sha.slice(0, 8)} CI ${s.candidate.ci}${s.candidate.hoursOnMaster !== null ? `, on master for ${s.candidate.hoursOnMaster} h` : ''}${s.candidate.note ? ` (${s.candidate.note})` : ''}`)
  else out.push('beta candidate: none (no commit with green checks found)')
  out.push(`open bugs since the last beta: ${s.bugs?.length ?? 0}`)
  for (const b of s.bugs ?? []) out.push(`  - #${b.number} ${b.title}`)
  out.push(`open regressions (block the train): ${s.regressions?.length ?? 0}`)
  for (const b of s.regressions ?? []) out.push(`  - #${b.number} ${b.title}`)
  return out.join('\n')
}

/**
 * Which Android build a promotion puts on a Play track (scripts/play-promote.mjs). Play keeps an uploaded build only
 * while a track holds it: android-release.yml uploads every build to internal, so a newer build replaces an older one
 * there and Play then answers 404 for the older versionCode. `tracks` is the edit's track list
 * ([{ track, releases: [{ status, versionCodes }] }]), `code` the planned versionCode.
 * Returns { code, release (the build's release on another track, for its name and notes), already (it is the target
 * track's release), fallback (the planned build is gone, this is the newest older one a track still holds) };
 * null when Play holds neither the planned build nor an older one.
 */
export function playBuildFor(tracks, track, code) {
  const want = Number(code)
  const releases = (tracks ?? []).flatMap((t) => (t.releases ?? []).map((r) => ({ ...r, track: t.track })))
  const holds = (c) => releases.filter((r) => (r.versionCodes ?? []).map(Number).includes(c))
  const isTarget = (c) => holds(c).some((r) => r.track === track && r.status === 'completed')
  const pick = (c, fallback) => ({ code: c, release: holds(c).find((r) => r.track !== track) ?? holds(c)[0] ?? null, already: isTarget(c), fallback })
  if (holds(want).length) return pick(want, false)
  const older = [...new Set(releases.flatMap((r) => (r.versionCodes ?? []).map(Number)))].filter((c) => c < want).sort((a, b) => b - a)
  return older.length ? pick(older[0], true) : null
}
