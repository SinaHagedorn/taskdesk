#!/usr/bin/env node
// The steps of .github/workflows/promote.yml that are not a phone store (docs/RELEASING.md, "Channels and promotion").
//   plan --to beta|stable [--commit <sha>] [--dry-run]   the plan: JSON into $RUNNER_TEMP/plan.json (or --out), the
//                                                         text into the log and the job summary, outputs for the jobs
//   release                                              the tag and the GitHub release of the plan
//   changelog                                            stable only: a branch with CHANGELOG "Unreleased" moved into
//                                                         the release's section and package.json at the next patch
// Needs gh (GH_TOKEN); `changelog` runs in a checkout of the branch.
import { execFileSync } from 'node:child_process'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { planBeta, planStable, planText, REPO, BRANCH } from './release-gh.mjs'
import { nextPatch, releaseChangelog, setPackageVersion } from './release-lib.mjs'

const argv = process.argv.slice(2)
const cmd = argv[0]
const opt = (name) => { const i = argv.indexOf(`--${name}`); return i > 0 ? argv[i + 1] : undefined }
const planFile = opt('out') || opt('plan') || join(process.env.RUNNER_TEMP || '/tmp', 'plan.json')
const summary = (text) => { if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`) }
const output = (k, v) => { if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${k}=${v ?? ''}\n`) }
const run = (bin, args, input) => execFileSync(bin, args, { encoding: 'utf8', input, stdio: [input ? 'pipe' : 'ignore', 'pipe', 'inherit'] }).trim()

async function plan() {
  const to = opt('to')
  if (to !== 'beta' && to !== 'stable') throw new Error('--to beta or --to stable')
  const commit = opt('commit') || undefined
  const p = to === 'beta' ? await planBeta({ commit }) : await planStable({ commit })
  writeFileSync(planFile, JSON.stringify(p, null, 2))
  const text = planText(p, argv.includes('--dry-run'))
  console.log(text)
  summary(`## Plan\n\n\`\`\`\n${text}\n\`\`\``)
  output('sha', p.sha)
  output('tag', p.tag)
  output('version', p.version)
  output('ios_build', p.ios?.build)
  output('android_name', p.android?.versionName)
  output('android_code', p.android?.versionCode)
  output('desktop_tag', p.desktop?.tag)
}

function release() {
  const p = JSON.parse(readFileSync(planFile, 'utf8'))
  const notes = `${p.notes}\n\n${p.to === 'beta' ? `Beta of ${p.version}` : `Stable from ${p.beta}`}. iPhone build: ${p.ios?.build ?? '-'}. Android: ${p.android ? `${p.android.versionName} (${p.android.versionCode})` : '-'}. Desktop app: ${p.desktop?.tag ?? '-'}.`
  const notesFile = join(process.env.RUNNER_TEMP || '/tmp', 'notes.md')
  writeFileSync(notesFile, notes)
  const existing = (() => { try { return JSON.parse(run('gh', ['release', 'view', p.tag, '--repo', REPO, '--json', 'tagName'])) } catch { return null } })()
  if (existing) {
    const line = `${p.tag} exists already: https://github.com/${REPO}/releases/tag/${p.tag}`
    console.log(line)
    summary(`## Service\n\n${line}`)
    return
  }
  // gh makes the tag on the commit with the release; a tag pushed with GITHUB_TOKEN starts no workflow.
  try {
    execFileSync('gh', ['release', 'create', p.tag, '--repo', REPO, '--target', p.sha, '--title', p.tag, '--notes-file', notesFile,
      ...(p.prerelease ? ['--prerelease', '--latest=false'] : ['--latest'])], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  } catch (e) {
    const err = String(e.stderr || e.message).trim()
    // GITHUB_TOKEN never has the Workflows permission, and GitHub refuses a ref it makes on a commit whose
    // .github/workflows differ from the default branch's: a commit behind master after a workflow change (#524).
    if (/HTTP 403|not accessible by integration/i.test(err) && process.env.GITHUB_RUN_ID) {
      const local = `gh run download ${process.env.GITHUB_RUN_ID} --repo ${REPO} --name plan --dir /tmp/promote-${process.env.GITHUB_RUN_ID} && node scripts/promote.mjs release --plan /tmp/promote-${process.env.GITHUB_RUN_ID}/plan.json`
      throw new Error(`GitHub refused the tag ${p.tag} on ${p.sha.slice(0, 8)} (403): the workflow token may not make a tag on a commit whose workflow files differ from ${BRANCH}'s. Set the secret RELEASE_TOKEN (a token with Contents and Workflows write), or make the tag with your own gh login, in a checkout of ${BRANCH}:\n${local}\n(${err})`)
    }
    throw new Error(err)
  }
  const line = `Tagged ${p.tag} on ${p.sha.slice(0, 8)} with its GitHub ${p.prerelease ? 'pre-release' : 'release'}: https://github.com/${REPO}/releases/tag/${p.tag}`
  console.log(line)
  summary(`## Service\n\n${line}`)
}

/** Stable: the branch that moves CHANGELOG "Unreleased" into the release and raises package.json, for a pull request. */
function changelog() {
  const p = JSON.parse(readFileSync(planFile, 'utf8'))
  if (p.to !== 'stable') throw new Error('changelog is for a stable release.')
  const date = new Date().toISOString().slice(0, 10)
  const pkg = readFileSync('package.json', 'utf8')
  const current = JSON.parse(pkg).version
  const next = nextPatch(p.version)
  writeFileSync('CHANGELOG.md', releaseChangelog(readFileSync('CHANGELOG.md', 'utf8'), p.changelog, p.version, date))
  if (current !== next) writeFileSync('package.json', setPackageVersion(pkg, next))
  const branch = `changelog-v${p.version}`
  const title = `Release ${p.version}: CHANGELOG and version ${next}`
  run('git', ['checkout', '-b', branch])
  run('git', ['add', 'CHANGELOG.md', 'package.json'])
  run('git', ['-c', 'user.name=github-actions[bot]', '-c', 'user.email=41898282+github-actions[bot]@users.noreply.github.com', 'commit', '-m', title])
  run('git', ['push', 'origin', branch])
  // The pull request is opened by a maintainer or the promotion agent: one opened with GITHUB_TOKEN would get no CI runs
  // (and this repository does not let workflows open pull requests).
  const body = `Moves the CHANGELOG entries of ${p.tag} into their section and sets package.json to ${next}, the next version on ${BRANCH}.`
  const open = `gh pr create --repo ${REPO} --base ${BRANCH} --head ${branch} --title '${title}' --body '${body}'`
  console.log(`Pushed ${branch}. Open the pull request:\n${open}`)
  summary(`## CHANGELOG\n\nPushed the branch \`${branch}\`. Open its pull request (CI runs only on one a person or agent opens):\n\n\`\`\`\n${open}\n\`\`\``)
}

const steps = { plan, release, changelog }
if (!steps[cmd]) { console.error('Usage: promote.mjs plan|release|changelog …'); process.exit(2) }
try { await steps[cmd]() } catch (e) {
  console.error(`::error::${e.message}`)
  summary(`**Failed:** ${e.message}`)
  process.exit(1)
}
