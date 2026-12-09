// What the release channels read from GitHub, through `gh api` only (GH_TOKEN or the person's own gh login; no Apple
// or Google key): tags, commits, check runs, releases, issues. Builds come from the tags the build workflows set
// (ios-b<build> from testflight.yml, android-v<versionName> from android-release.yml). Used by
// scripts/release-status.mjs and scripts/promote.mjs; the rules themselves are in release-lib.mjs.
import { execFileSync } from 'node:child_process'
import {
  betaVersion, buildTags, ciState, compareVersions, hoursSince, isGreen, newestBeta, newestStable, nextBetaNumber,
  notesFromCommits, parseVersion, pickBuild, releaseTags, unreleasedEntries,
} from './release-lib.mjs'

export const REPO = process.env.GITHUB_REPOSITORY || 'taskdeskdev/taskdesk'
export const BRANCH = process.env.RELEASE_BRANCH || 'master'

/** `gh api <path>` as JSON; null on 404. With `lines`, a --jq filter whose output lines are JSON values (paginated). */
export function gh(path, { jq, paginate = false } = {}) {
  const args = ['api', ...(paginate ? ['--paginate'] : []), ...(jq ? ['--jq', jq] : []), path]
  let out
  try {
    out = execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 << 20 })
  } catch (e) {
    const err = String(e.stderr || e.message)
    if (/HTTP 404|Not Found/.test(err)) return null
    throw new Error(`gh api ${path}: ${err.trim().slice(0, 300)}`)
  }
  if (jq) return out.split('\n').filter(Boolean).map((l) => JSON.parse(l))
  return out.trim() ? JSON.parse(out) : null
}

/** Every tag of the repository: { name, sha } (sha of the commit, also for annotated tags). */
export function allTags() {
  const refs = gh(`repos/${REPO}/git/matching-refs/tags/?per_page=100`, { paginate: true, jq: '.[] | {ref, sha: .object.sha, type: .object.type}' }) ?? []
  return refs.map((r) => {
    let sha = r.sha
    if (r.type === 'tag') sha = gh(`repos/${REPO}/git/tags/${sha}`)?.object?.sha ?? sha
    return { name: r.ref.replace(/^refs\/tags\//, ''), sha }
  })
}

const containsCache = new Map()
/** Whether `sha` is `ancestor` or has it in its history. */
export function contains(ancestor, sha) {
  if (ancestor === sha) return true
  const key = `${ancestor}..${sha}`
  if (!containsCache.has(key)) {
    const c = gh(`repos/${REPO}/compare/${ancestor}...${sha}?per_page=1`, { jq: '{status}' })
    containsCache.set(key, ['ahead', 'identical'].includes(c?.[0]?.status))
  }
  return containsCache.get(key)
}

/** A commit by sha, tag or branch: { sha, date, subject }; null when there is none. */
export function commitOf(ref) {
  const c = gh(`repos/${REPO}/commits/${encodeURIComponent(ref)}`, { jq: '{sha, date: .commit.committer.date, subject: (.commit.message | split("\n")[0])}' })
  return c?.[0] ?? null
}

/** The newest commits of the branch, newest first. */
export const branchCommits = (n = 60) =>
  gh(`repos/${REPO}/commits?sha=${BRANCH}&per_page=${n}`, { jq: '.[] | {sha, date: .commit.committer.date, subject: (.commit.message | split("\n")[0])}' }) ?? []

/** The commits in `head` that are not in `base`, oldest first ({ sha, subject }). Without base: none. */
export function commitsBetween(base, head) {
  if (!base || base === head) return []
  return gh(`repos/${REPO}/compare/${base}...${head}?per_page=100`, { paginate: true, jq: '.commits[] | {sha, subject: (.commit.message | split("\n")[0])}' }) ?? []
}

const checkRuns = (sha) => gh(`repos/${REPO}/commits/${sha}/check-runs?per_page=100`, { jq: '.check_runs[] | {name, status, conclusion, started_at}' }) ?? []

/** A commit's CI state (release-lib.mjs ciState): its own checks, else the ones of the pull request it came from. */
export function ciOf(sha) {
  const own = checkRuns(sha)
  const pr = (gh(`repos/${REPO}/commits/${sha}/pulls`, { jq: '.[] | select(.merged_at != null) | {sha: .head.sha}' }) ?? [])[0]?.sha
  return ciState(own, pr ? checkRuns(pr) : null)
}

/** The text of a file at a commit, null when it is not there. */
export function fileAt(path, sha) {
  const f = gh(`repos/${REPO}/contents/${path}?ref=${sha}`)
  return f?.content ? Buffer.from(f.content, 'base64').toString('utf8') : null
}

/** When a release tag was published (its GitHub release), else its commit's date. */
export function releaseDate(tag, sha) {
  const r = gh(`repos/${REPO}/releases/tags/${encodeURIComponent(tag)}`)
  return r?.published_at || r?.created_at || commitOf(sha)?.date || null
}

/** The builds on a commit: the newest iPhone, Android and desktop build whose tag is on or before it. */
export async function buildsOn(sha, tags) {
  const { ios, android, desktop } = buildTags(tags)
  const i = await pickBuild(ios, (s) => contains(s, sha))
  const a = await pickBuild(android, (s) => contains(s, sha))
  const d = await pickBuild(desktop, (s) => contains(s, sha))
  return {
    ios: i ? { build: i.build, tag: i.name, sha: i.sha } : null,
    android: a ? { versionName: a.versionName, versionCode: a.versionCode, tag: a.name, sha: a.sha } : null,
    desktop: d ? { version: d.version, tag: d.name, sha: d.sha } : null,
  }
}

/**
 * The beta candidate: the newest commit of the branch whose checks are green and that holds the newest edge builds
 * (the newest iPhone and Android build tags). Throws when the newest green commit is older than an edge build.
 */
export function findCandidate(tags, { limit = 60 } = {}) {
  const { ios, android } = buildTags(tags)
  const edge = [ios[0], android[0]].filter(Boolean)
  for (const c of branchCommits(limit)) {
    const ci = ciOf(c.sha)
    if (ci === 'red') continue
    if (!isGreen(ci)) continue
    const missing = edge.filter((b) => !contains(b.sha, c.sha))
    if (missing.length) throw new Error(`The newest commit with green checks (${c.sha.slice(0, 8)}) is older than the edge build ${missing.map((b) => b.name).join(', ')}: wait for its checks or name a commit.`)
    return { ...c, ci }
  }
  return null
}

const pkgVersionAt = (sha) => JSON.parse(fileAt('package.json', sha) ?? '{}').version

/** The plan of a beta promotion (promote.yml): commit, tag, notes and the builds that go to the beta. */
export async function planBeta({ commit } = {}) {
  const tags = allTags()
  const names = tags.map((t) => t.name)
  const warnings = []
  let target
  if (commit) {
    target = commitOf(commit)
    if (!target) throw new Error(`No commit ${commit}.`)
    if (!contains(target.sha, commitOf(BRANCH).sha)) throw new Error(`${commit} is not on ${BRANCH}.`)
    target.ci = ciOf(target.sha)
    if (target.ci === 'red') throw new Error(`The checks of ${target.sha.slice(0, 8)} failed.`)
    if (!isGreen(target.ci)) warnings.push(`The checks of ${target.sha.slice(0, 8)} are ${target.ci}.`)
  } else {
    target = findCandidate(tags)
    if (!target) throw new Error(`No commit with green checks among the newest on ${BRANCH}.`)
  }
  const last = newestBeta(names)
  const lastSha = last ? tags.find((t) => t.name === last.tag).sha : null
  if (lastSha === target.sha) throw new Error(`${target.sha.slice(0, 8)} is already the beta ${last.tag}.`)
  if (lastSha && !contains(lastSha, target.sha)) throw new Error(`${target.sha.slice(0, 8)} is older than the last beta ${last.tag}.`)
  const version = betaVersion(pkgVersionAt(target.sha), names)
  const tag = `v${version}-beta.${nextBetaNumber(names, version)}`
  const commits = commitsBetween(lastSha ?? newestStableSha(tags, names), target.sha)
  const builds = await buildsOn(target.sha, tags)
  if (!builds.ios) warnings.push('No iPhone build (ios-b* tag) on or before this commit: the iPhone step skips.')
  if (!builds.android) warnings.push('No Android build (android-v* tag) on or before this commit: the Android step skips.')
  if (!builds.desktop) warnings.push('No desktop build (desktop-v* tag) on or before this commit: the desktop step skips.')
  else if (builds.desktop.sha !== target.sha) warnings.push(`The desktop build ${builds.desktop.tag} is from ${builds.desktop.sha.slice(0, 8)}, before this commit: a later change did not change the app, or its build is still running (then name a later commit next time).`)
  return {
    to: 'beta', sha: target.sha, subject: target.subject, date: target.date, ci: target.ci, version, tag, prerelease: true,
    since: last?.tag ?? newestStable(names)?.tag ?? null, commits, notes: notesFromCommits(commits.map((c) => c.subject)), ...builds, warnings,
  }
}

function newestStableSha(tags, names) {
  const s = newestStable(names)
  return s ? tags.find((t) => t.name === s.tag).sha : null
}

/** The plan of a stable promotion: the newest beta (or the beta on `commit`) becomes vX.Y.Z. */
export async function planStable({ commit } = {}) {
  const tags = allTags()
  const names = tags.map((t) => t.name)
  let beta
  if (commit) {
    const c = commitOf(commit)
    if (!c) throw new Error(`No commit ${commit}.`)
    const on = releaseTags(tags.filter((t) => t.sha === c.sha).map((t) => t.name)).filter((t) => t.beta !== null)
    if (!on.length) throw new Error(`${c.sha.slice(0, 8)} was never a beta: promote it to beta first.`)
    beta = on[0]
  } else {
    beta = newestBeta(names)
    if (!beta) throw new Error('There is no beta yet: promote to beta first.')
  }
  const sha = tags.find((t) => t.name === beta.tag).sha
  const tag = `v${beta.version}`
  if (names.includes(tag)) throw new Error(`${tag} exists already.`)
  const stable = newestStable(names)
  if (stable && compareVersions(beta.version, stable.version) <= 0) throw new Error(`${beta.tag} is not newer than the stable ${stable.tag}.`)
  const c = commitOf(sha)
  const entries = unreleasedEntries(fileAt('CHANGELOG.md', sha) ?? '')
  const commits = commitsBetween(newestStableSha(tags, names), sha)
  const warnings = []
  const age = hoursSince(releaseDate(beta.tag, sha))
  if (age !== null && age < 72) warnings.push(`The beta ${beta.tag} is only ${age} h old (the rule is at least 3 days, unless it is a hotfix).`)
  const builds = await buildsOn(sha, tags)
  return {
    to: 'stable', sha, subject: c?.subject, date: c?.date, version: beta.version, tag, prerelease: false, beta: beta.tag,
    since: stable?.tag ?? null, commits, changelog: entries,
    notes: entries.length ? entries.join('\n') : notesFromCommits(commits.map((x) => x.subject)), ...builds, warnings,
  }
}

/** Plan as text for the job summary and the log. */
export function planText(p, dryRun) {
  const out = [`${dryRun ? 'Dry run: nothing changes.' : 'Promotion'} to ${p.to}: ${p.tag} on ${p.sha.slice(0, 8)} "${p.subject ?? ''}"${p.ci ? ` (checks: ${p.ci})` : ''}`]
  if (p.beta) out.push(`From the beta ${p.beta}.`)
  out.push(`Service installs on the ${p.to} channel: tag ${p.tag}${p.prerelease ? ' (GitHub pre-release)' : ' (GitHub release, Latest)'}.`)
  out.push(p.ios ? `iPhone: build ${p.ios.build} (${p.ios.tag}) → ${p.to === 'beta' ? 'TestFlight group "Public Beta" + beta review' : 'the App Store (skipped while the app is not on the App Store yet)'}`
    : 'iPhone: no build on this commit, skipped.')
  out.push(p.android ? `Android: ${p.android.versionName} (versionCode ${p.android.versionCode}) → Play track ${p.to === 'beta' ? 'beta (open testing)' : 'production'}`
    : 'Android: no build on this commit, skipped.')
  out.push(p.desktop ? `Desktop app: ${p.desktop.tag} → the ${p.to} channel (desktop-${p.to})${p.to === 'stable' ? ', the download links and the apt/dnf repositories' : ''}`
    : 'Desktop app: no build on this commit, skipped.')
  if (p.to === 'stable') out.push(`Then a branch with CHANGELOG "Unreleased" → "${p.version}" and package.json → the next patch version, for a pull request.`)
  for (const w of p.warnings ?? []) out.push(`Warning: ${w}`)
  out.push('', `Notes (${p.commits.length} commit(s) since ${p.since ?? 'the start'}):`, p.notes)
  return out.join('\n')
}

export { hoursSince, parseVersion }
