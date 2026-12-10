// What the release channels read from GitHub, through `gh api` only (GH_TOKEN or the person's own gh login; no Apple
// or Google key): tags, commits, check runs, releases, issues. Builds come from the tags the build workflows set
// (ios-b<build> from testflight.yml, android-b<versionCode> from android-release.yml; the older android-v<versionName>
// tags stay readable). Used by
// scripts/release-status.mjs and scripts/promote.mjs; the rules themselves are in release-lib.mjs.
import { execFileSync } from 'node:child_process'
import {
  betaVersion, buildTags, ciState, compareVersions, hoursSince, isGreen, newestBeta, newestStable, nextBetaNumber,
  desktopProblem, marketingVersionOf, notesFromCommits, versionGap, versionLabel, parseVersion, pickBuild, nightlyCi, pickNightly, pickStableBeta, releaseTags, retagAfterStable, unreleasedEntries,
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
export function ciOf(sha, { nightly = false } = {}) {
  const own = checkRuns(sha)
  const pr = (gh(`repos/${REPO}/commits/${sha}/pulls`, { jq: '.[] | select(.merged_at != null) | {sha: .head.sha}' }) ?? [])[0]?.sha
  return (nightly ? nightlyCi : ciState)(own, pr ? checkRuns(pr) : null)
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

/** The file names of a GitHub release ([] when there is none). */
export function releaseAssets(tag) {
  return gh(`repos/${REPO}/releases/tags/${encodeURIComponent(tag)}`)?.assets?.map((a) => a.name) ?? []
}
const hasMacFiles = (tag) => releaseAssets(tag).some((a) => /\.dmg$/.test(a))

/** Throws when the desktop build of a plan is not the app of its commit (desktopProblem). */
function checkDesktop(builds, sha, older, stable = false) {
  const problem = desktopProblem({ build: builds.desktop, sha, assets: builds.desktop ? releaseAssets(builds.desktop.tag) : [], older, stable })
  if (problem) throw new Error(problem)
}

/** The builds on a commit: the newest iPhone, Android and desktop build whose tag is on or before it. */
export async function buildsOn(sha, tags) {
  const { ios, android, desktop } = buildTags(tags)
  const i = await pickBuild(ios, (s) => contains(s, sha))
  const a = await pickBuild(android, (s) => contains(s, sha))
  const d = await pickBuild(desktop, (s) => contains(s, sha))
  return {
    ios: i ? { build: i.build, version: iosVersionAt(i.sha), tag: i.name, sha: i.sha } : null,
    android: androidInfo(a),
    desktop: d ? { version: d.version, tag: d.name, sha: d.sha } : null,
  }
}

/**
 * An Android build tag as the plan names it: { versionName, versionCode, tag, sha }. An android-b<versionCode> tag has
 * no versionName: it is package.json's version on the build's commit (android-release.yml builds with it).
 */
export function androidInfo(a) {
  if (!a) return null
  let versionName = a.versionName
  if (!versionName) { try { versionName = pkgVersionAt(a.sha) ?? null } catch { versionName = null } }
  return { versionName, versionCode: a.versionCode, tag: a.name, sha: a.sha }
}

/**
 * The beta candidate: the newest commit of the branch whose checks are green and that holds the newest edge builds
 * (the newest iPhone and Android build tags). Throws when the newest green commit is older than an edge build.
 */
export function findCandidate(tags, { limit = 60, desktopOnly = false } = {}) {
  const { ios, android, desktop } = buildTags(tags)
  const edge = [ios[0], android[0]].filter(Boolean)
  // A promotion takes the app of its own commit (desktopProblem): with desktopOnly only commits a complete desktop build
  // was made of count.
  const builds = desktopOnly ? new Map(desktop.map((d) => [d.sha, d.name])) : null
  for (const c of branchCommits(limit)) {
    if (builds && (!builds.has(c.sha) || !hasMacFiles(builds.get(c.sha)))) continue
    const ci = ciOf(c.sha)
    if (ci === 'red') continue
    if (!isGreen(ci)) continue
    const missing = edge.filter((b) => !contains(b.sha, c.sha))
    // With desktopOnly the phone builds may be newer than the newest desktop build (they come from other changes):
    // the phones then take their newest build on or before the commit, and the plan says so.
    if (missing.length && builds) return { ...c, ci, olderPhones: missing.map((b) => b.name) }
    if (missing.length) throw new Error(`The newest commit with green checks (${c.sha.slice(0, 8)}) is older than the edge build ${missing.map((b) => b.name).join(', ')}: wait for its checks or name a commit.`)
    return { ...c, ci }
  }
  return null
}

const pkgVersionAt = (sha) => JSON.parse(fileAt('package.json', sha) ?? '{}').version

/**
 * The version (CFBundleShortVersionString) of the iPhone build made of a commit: ios/project.yml's MARKETING_VERSION
 * there. testflight.yml builds with package.json's version, and release-lib.test.mjs keeps project.yml equal to it;
 * builds from before #1008 took project.yml's own value, so this is right for both. null when it cannot be read.
 */
export function iosVersionAt(sha) {
  try { return marketingVersionOf(fileAt('ios/project.yml', sha) ?? '') } catch { return null }
}

/**
 * The version bump a stable release leaves open (docs/RELEASING.md, "Version names"): null while package.json on the
 * branch is newer than the newest stable, else { version, stable, reason, pr } with the open pull request of the
 * branch changelog-<stable tag> (promote.mjs changelog), or pr null when none is open.
 */
export function versionBumpState(tags) {
  const names = tags.map((t) => t.name)
  const version = pkgVersionAt(commitOf(BRANCH).sha)
  const reason = versionGap(version, names)
  if (!reason) return null
  const stable = newestStable(names)
  const owner = REPO.split('/')[0]
  const pr = stable ? (gh(`repos/${REPO}/pulls?state=open&head=${owner}:changelog-${stable.tag}`, { jq: '.[] | {number, url: .html_url}' }) ?? [])[0] ?? null : null
  return { version, stable: stable?.tag ?? null, reason, pr }
}

/** Throws when an Android build of a plan has no known version: its notes must name it (buildsLine), never "?". */
function checkAndroid(builds) {
  if (builds.android && !parseVersion(builds.android.versionName ?? '')) throw new Error(`The Android build ${builds.android.tag} has no known version: package.json at its commit ${builds.android.sha.slice(0, 8)} could not be read.`)
}

/** Warnings for phone builds of a plan whose version is not the release's (an older build: its version shows). */
function phoneVersionWarnings(builds, version) {
  const out = []
  if (builds.ios?.version && builds.ios.version !== version) out.push(`The iPhone build ${builds.ios.build} (${builds.ios.tag}) is version ${builds.ios.version}, not ${version}: it was made before the version changed.`)
  if (builds.android?.versionName && builds.android.versionName !== version) out.push(`The Android build ${builds.android.versionCode} (${builds.android.tag}) is version ${builds.android.versionName}, not ${version}: it was made before the version changed.`)
  return out
}

/** Open issues with a label (pull requests left out): { number, title, url, createdAt }. */
export const openIssues = (label) => gh(`repos/${REPO}/issues?labels=${label}&state=open&per_page=100`, { paginate: true, jq: '.[] | select(.pull_request == null) | {number, title, url: .html_url, createdAt: .created_at}' }) ?? []

/**
 * The desktop build of a commit itself (release-lib pickNightly): 'complete' (a desktop-v* release on it with its macOS
 * files), 'incomplete' (one without them), else what desktop-release.yml did on it: 'running', 'failed' or 'none'.
 */
export function desktopStateOf(sha, tags) {
  const tag = buildTags(tags).desktop.find((d) => d.sha === sha)
  if (tag) return hasMacFiles(tag.name) ? 'complete' : 'incomplete'
  const runs = gh(`repos/${REPO}/actions/workflows/desktop-release.yml/runs?head_sha=${sha}&per_page=5`, { jq: '.workflow_runs[] | {status, conclusion}' }) ?? []
  if (runs.some((r) => r.status !== 'completed')) return 'running'
  if (runs.some((r) => ['failure', 'timed_out', 'cancelled', 'startup_failure'].includes(r.conclusion))) return 'failed'
  return 'none'
}

/** The changed file names between two commits (GitHub lists up to 300; enough to tell a user-visible change). */
export const filesBetween = (base, head) => base ? (gh(`repos/${REPO}/compare/${base}...${head}`, { jq: '.files[]?.filename | tojson' }) ?? []) : ['(no earlier release)']

/**
 * The nightly beta (promote.yml on schedule): the plan of planBeta for the commit pickNightly chooses, or
 * { to: 'beta', skip: <reason>, ios } when nothing qualifies tonight; `ios` is then the current beta's iPhone build, so
 * the iPhone job submits it to Apple's review again when an earlier night found another build in review.
 * `releaseToken`: whether the workflow has RELEASE_TOKEN (without it GitHub refuses a tag on a commit whose workflow
 * files differ from master's).
 */
export async function planNightly({ releaseToken = true } = {}) {
  const tags = allTags()
  const names = tags.map((t) => t.name)
  const last = newestBeta(names)
  const lastSha = last ? tags.find((t) => t.name === last.tag).sha : newestStableSha(tags, names)
  const head = commitOf(BRANCH)
  // A night without a beta submits the current beta's iPhone build to Apple's review again (Apple reviews one build at a
  // time); never the stable's build when there is no beta tag at all.
  const betaSha = last ? lastSha : null
  const skip = async (reason) => ({ to: 'beta', skip: reason, since: last?.tag ?? null, ios: betaSha ? (await buildsOn(betaSha, tags)).ios : null })
  const commits = []
  for (const c of branchCommits(100)) {
    if (c.sha === lastSha) break
    commits.push(c)
  }
  const regressions = openIssues('regression')
  // Lazy: pickNightly stops at the first commit with a desktop build, so older commits cost no API calls.
  const lazy = { length: commits.length, *[Symbol.iterator]() { for (const c of commits) { const desktop = desktopStateOf(c.sha, tags); yield { ...c, desktop, ci: desktop === 'complete' ? ciOf(c.sha, { nightly: true }) : undefined } } } }
  const r = pickNightly({
    commits: lazy,
    regressions,
    filesSince: (sha) => filesBetween(lastSha, sha),
    lastBetaHours: last ? hoursSince(releaseDate(last.tag, lastSha)) : null,
    // Without RELEASE_TOKEN GitHub refuses a tag on a commit whose workflow files differ from master's.
    tagOk: (sha) => releaseToken || !(gh(`repos/${REPO}/compare/${sha}...${head.sha}`, { jq: '.files[]?.filename | tojson' }) ?? []).some((f) => f.startsWith('.github/workflows/'))
      || `${sha.slice(0, 8)} has other workflow files than ${BRANCH}, and without the secret RELEASE_TOKEN GitHub refuses its tag`,
  })
  if (r.skip) return skip(r.skip)
  let p
  try {
    p = await planBeta({ commit: r.pick.sha })
  } catch (e) {
    // The version bump of the last stable is not merged yet: no beta can carry a new version, so the night skips
    // with the reason (release-status.mjs flags it too).
    if (e.versionGap) return skip(e.message.replace(/\.$/, ''))
    throw e
  }
  if (r.passed.length) p.warnings.unshift(`Newer commits passed over (no complete desktop build of their own yet): ${r.passed.map((x) => `${x.sha.slice(0, 8)} ${x.desktop}`).join(', ')}.`)
  return { ...p, nightly: true }
}

/** The plan of a beta promotion (promote.yml): commit, tag, notes and the builds that go to the beta. */
export async function planBeta({ commit, olderDesktop = false } = {}) {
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
    target = findCandidate(tags, { desktopOnly: true })
    if (!target) throw new Error(`No commit with green checks and a complete desktop build among the newest on ${BRANCH}.`)
    if (target.olderPhones) warnings.push(`Newer phone builds than this commit: ${target.olderPhones.join(', ')}; they go on the next beta.`)
  }
  const last = newestBeta(names)
  const lastSha = last ? tags.find((t) => t.name === last.tag).sha : null
  if (lastSha === target.sha) throw new Error(`${target.sha.slice(0, 8)} is already the beta ${last.tag}.`)
  if (lastSha && !contains(lastSha, target.sha)) throw new Error(`${target.sha.slice(0, 8)} is older than the last beta ${last.tag}.`)
  // The beta's version is package.json's at its commit, the version all of its builds show; refused while it is
  // already a stable release (the version bump is not merged yet).
  let version
  try {
    version = betaVersion(pkgVersionAt(target.sha), names)
  } catch (e) {
    // Name the open version bump pull request, when there is one (release-status.mjs shows it too).
    const pr = e.versionGap ? versionBumpState(tags)?.pr : null
    if (pr) e.message = `${e.message} Its pull request: #${pr.number} ${pr.url}`
    throw e
  }
  const tag = `v${version}-beta.${nextBetaNumber(names, version)}`
  const commits = commitsBetween(lastSha ?? newestStableSha(tags, names), target.sha)
  const builds = await buildsOn(target.sha, tags)
  checkAndroid(builds)
  warnings.push(...phoneVersionWarnings(builds, version))
  if (!builds.ios) warnings.push('No iPhone build (ios-b* tag) on or before this commit: the iPhone step skips.')
  if (!builds.android) warnings.push('No Android build (android-b* tag) on or before this commit: the Android step skips.')
  if (!builds.desktop) warnings.push('No desktop build (desktop-v* tag) on or before this commit: the desktop step skips.')
  checkDesktop(builds, target.sha, olderDesktop)
  if (builds.desktop && builds.desktop.sha !== target.sha) warnings.push(`older_desktop: the desktop build ${builds.desktop.tag} is from ${builds.desktop.sha.slice(0, 8)}, before this commit.`)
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
export async function planStable({ commit, olderDesktop = false } = {}) {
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
    // The newest beta that is 72 h old while no regression is open (docs/RELEASING.md, the release train):
    // with a beta every night, the newest beta is never 72 h old.
    const stable = newestStable(names)
    const betas = releaseTags(names).filter((t) => t.beta !== null && (!stable || compareVersions(t.version, stable.version) > 0))
      .map((t) => ({ ...t, date: releaseDate(t.tag, tags.find((x) => x.name === t.tag).sha) }))
    if (!betas.length) throw new Error('There is no beta newer than the stable release: promote to beta first.')
    const pick = pickStableBeta({ betas, stable, regressions: openIssues('regression') })
    if (!pick.beta) throw new Error(`No beta may become stable: ${pick.reason} Name one with commit=<sha> to promote it anyway.`)
    beta = pick.beta
  }
  const sha = tags.find((t) => t.name === beta.tag).sha
  const tag = `v${beta.version}`
  if (names.includes(tag)) throw new Error(`${tag} exists already.`)
  // A tag never names another version than its commit's builds show.
  const at = pkgVersionAt(sha)
  if (at !== beta.version) throw new Error(`${beta.tag}'s commit ${sha.slice(0, 8)} carries version ${at ?? 'unknown'} (package.json), not ${beta.version}: it cannot become ${tag}. Promote a beta made since its version was ${beta.version}.`)
  const stable = newestStable(names)
  if (stable && compareVersions(beta.version, stable.version) <= 0) throw new Error(`${beta.tag} is not newer than the stable ${stable.tag}.`)
  const c = commitOf(sha)
  const entries = unreleasedEntries(fileAt('CHANGELOG.md', sha) ?? '')
  const commits = commitsBetween(newestStableSha(tags, names), sha)
  const warnings = []
  const age = hoursSince(releaseDate(beta.tag, sha))
  if (age !== null && age < 72) warnings.push(`The beta ${beta.tag} is only ${age} h old (the rule is at least 3 days, unless it is a hotfix).`)
  const builds = await buildsOn(sha, tags)
  checkDesktop(builds, sha, olderDesktop, true)
  checkAndroid(builds)
  // The App Store version must be the iPhone build's own version (appstore-release.mjs refuses another one): caught
  // here, before any tag is made, not in the iPhone job after the release.
  if (builds.ios && builds.ios.version !== beta.version) throw new Error(`The iPhone build ${builds.ios.build} (${builds.ios.tag}) on ${beta.tag} is version ${builds.ios.version ?? 'unknown'}, not ${beta.version}: the App Store takes only a build of ${beta.version}. Promote a beta whose commit has an iPhone build of ${beta.version} (the version bump starts one), or wait for testflight.yml on this commit.`)
  warnings.push(...phoneVersionWarnings({ android: builds.android }, beta.version))
  // Newer betas of the same version would sort below the stable: tag the newest beta again as the next minor's first
  // beta, only when its commit carries that version (retagAfterStable).
  const betasWithSha = releaseTags(names).filter((t) => t.beta !== null).map((t) => ({ ...t, sha: tags.find((x) => x.name === t.tag).sha }))
  const re = retagAfterStable({ betas: betasWithSha, version: beta.version, sha, names, versionAt: pkgVersionAt })
  if (re?.blocked) warnings.push(`Newer betas than ${beta.tag} exist: ${re.blocked}`)
  const retag = re && !re.blocked ? { ...re, ...(await buildsOn(re.sha, tags)) } : null
  if (retag) checkAndroid(retag)
  if (retag) warnings.push(`Newer betas than ${beta.tag} exist: right after ${tag}, ${retag.from}'s commit ${retag.sha.slice(0, 8)} is tagged again as ${retag.tag}, so beta installs keep the newest code.`)
  if (builds.desktop && builds.desktop.sha !== sha) warnings.push(`older_desktop: the desktop build ${builds.desktop.tag} is from ${builds.desktop.sha.slice(0, 8)}, before this commit.`)
  return {
    to: 'stable', sha, subject: c?.subject, date: c?.date, version: beta.version, tag, prerelease: false, beta: beta.tag, retag,
    since: stable?.tag ?? null, commits, changelog: entries,
    notes: entries.length ? entries.join('\n') : notesFromCommits(commits.map((x) => x.subject)), ...builds, warnings,
  }
}

/** Plan as text for the job summary and the log. */
export function planText(p, dryRun) {
  if (p.skip) {
    return [`No beta tonight: ${p.skip}.`, p.since ? `The beta stays ${p.since}.` : '',
      p.ios ? `iPhone: build ${p.ios.build} of that beta goes to Apple's beta review again, in case an earlier night found another build in review${dryRun ? ' (not in a dry run)' : ''}.` : ''].filter(Boolean).join('\n')
  }
  const out = [`${dryRun ? 'Dry run: nothing changes.' : 'Promotion'}${p.nightly ? ' (nightly)' : ''} to ${p.to}: ${p.tag} on ${p.sha.slice(0, 8)} "${p.subject ?? ''}"${p.ci ? ` (checks: ${p.ci})` : ''}`]
  if (p.beta) out.push(`From the beta ${p.beta}.`)
  out.push(`Service installs on the ${p.to} channel: tag ${p.tag}${p.prerelease ? ' (GitHub pre-release)' : ' (GitHub release, Latest)'}.`)
  out.push(p.ios ? `iPhone: build ${p.ios.build} (${p.ios.tag}) → ${p.to === 'beta' ? 'TestFlight group "Public Beta" + beta review' : 'the App Store (skipped while the app is not on the App Store yet)'}`
    : 'iPhone: no build on this commit, skipped.')
  out.push(p.android ? `Android: ${versionLabel(p.android.versionName, p.android.versionCode)} (${p.android.tag}) → Play track ${p.to === 'beta' ? 'beta (open testing)' : 'production'}`
    : 'Android: no build on this commit, skipped.')
  out.push(p.desktop ? `Desktop app: ${p.desktop.tag} → the ${p.to} channel (desktop-${p.to})${p.to === 'stable' ? ', the download links and the apt/dnf repositories' : ''}`
    : 'Desktop app: no build on this commit, skipped.')
  if (p.to === 'stable') out.push('Check first (not visible to GitHub): the iPhone build passed Apple\'s beta review for "Public Beta" and the Android build is live on open testing.')
  if (p.to === 'stable') out.push(`Then a branch with CHANGELOG "Unreleased" → "${p.version}" and package.json, ios/project.yml and android/VERSION → the next minor version, for a pull request. Merge it right after the release with queue:hotfix: until then no beta can be made, and once Apple approves ${p.version} it refuses iPhone uploads of ${p.version}.`)
  for (const w of p.warnings ?? []) out.push(`Warning: ${w}`)
  out.push('', `Notes (${p.commits.length} commit(s) since ${p.since ?? 'the start'}):`, p.notes)
  return out.join('\n')
}

export { hoursSince, parseVersion }
