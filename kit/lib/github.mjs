// GitHub sign-in through Taskdesk's own GitHub App ("Taskdesk Agents", github.com/apps/taskdesk-agents) instead of the
// GitHub CLI's OAuth app. The CLI's login always asks for `repo` (every repository the person can reach), `read:org`
// and `gist`; a GitHub App's user token only reaches the repositories the person picks when they install the app, and
// only with the app's permissions (contents, pull requests, issues, workflows, actions, statuses: write; checks: read; repository creation; starring; no administration).
//
//   taskdesk github login     device code sign-in (prints the code and github.com/login/device), then the repo choice
//   taskdesk github refresh   renews the token when it ends within the hour (Taskdesk runs it every 30 minutes); on a
//                             server (--only-app) it also signs out any other GitHub login of gh: there the app is the
//                             only way (a security rule, so agents never hold unlimited GitHub access). A person's own
//                             computer keeps the login they chose.
//   taskdesk github status    who is signed in, until when, and which repositories the token reaches
//
// The token goes to the GitHub CLI (`gh auth login --with-token`) and git uses it through `gh auth setup-git`, so every
// tool that used the CLI's login before keeps working. User tokens last 8 hours; the refresh token (6 months) renews
// them. A device flow token renews without the client secret, so nothing secret ships with Taskdesk.
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { CONFIG_DIR } from './util.mjs'

export const APP = { slug: 'taskdesk-agents', clientId: 'Iv23liCzaDW1KPAl1QFJ' }
export const INSTALL_URL = `https://github.com/apps/${APP.slug}/installations/new`
export const TOKEN_FILE = path.join(CONFIG_DIR, 'github-app.json')
const RENEW_BEFORE_MS = 60 * 60_000

const sleep = ms => new Promise(r => setTimeout(r, ms))

async function post(url, params, fetchImpl = fetch) {
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'taskdesk' },
    body: new URLSearchParams(params).toString(),
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok && !body.error) throw new Error(`GitHub answered ${res.status}`)
  return body
}

async function api(token, route, fetchImpl = fetch) {
  const res = await fetchImpl(`https://api.github.com${route}`, {
    headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'User-Agent': 'taskdesk', 'X-GitHub-Api-Version': '2022-11-28' },
  })
  if (!res.ok) throw new Error(`GitHub ${route}: ${res.status}`)
  return res.json()
}

/** The saved token record, or null. */
export function loadToken(file = TOKEN_FILE) {
  try {
    const t = JSON.parse(fs.readFileSync(file, 'utf8'))
    return t && typeof t.access_token === 'string' ? t : null
  } catch {
    return null
  }
}

function saveToken(t, file = TOKEN_FILE) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(t, null, 2), { mode: 0o600 })
  fs.renameSync(tmp, file)
}

/**
 * The key name connectors use for the app's token: `Authorization: Bearer ${GITHUB_APP_TOKEN}`. It is not in the key
 * store; the kit and the gateway read it from the person's github-app.json each call (`appTokenAt`), so the connector
 * always gets the token Taskdesk renewed last and reaches the same repositories as gh and git.
 */
export const APP_TOKEN_KEY = 'GITHUB_APP_TOKEN'

/** The app's current access token in a person's config folder, or null when there is none or it has ended. */
export function appTokenAt(dir = CONFIG_DIR, now = Date.now()) {
  const t = loadToken(path.join(dir, 'github-app.json'))
  if (!t) return null
  return t.expires_at && t.expires_at <= now ? null : t.access_token
}

/** GitHub's own MCP server, signed in with the app's token: the one GitHub connector of a person. */
export const CONNECTOR_NAME = 'github'
export const MCP_URL = 'https://api.githubcopilot.com/mcp/'
export const appConnector = () => ({
  source: 'github-app',
  registryName: 'io.github.github/github-mcp-server',
  trust: 'vendor',
  title: 'GitHub',
  type: 'http',
  url: MCP_URL,
  headers: { Authorization: `Bearer \${${APP_TOKEN_KEY}}` },
})

/** A connector that talks to GitHub's MCP server (any name, any key). */
export const isGithubMcp = c => {
  try {
    return new URL(c?.url ?? '').host === new URL(MCP_URL).host
  } catch {
    return false
  }
}

/** A token answer from GitHub → the record we keep (times as epoch ms). */
export function record(answer, now = Date.now(), login = null) {
  return {
    access_token: answer.access_token,
    expires_at: answer.expires_in ? now + answer.expires_in * 1000 : null,
    refresh_token: answer.refresh_token ?? null,
    refresh_expires_at: answer.refresh_token_expires_in ? now + answer.refresh_token_expires_in * 1000 : null,
    login,
  }
}

/** True when the token ends within `before` ms (a token without an end never needs it). */
export const needsRenewal = (t, now = Date.now(), before = RENEW_BEFORE_MS) => !!t?.expires_at && t.expires_at - now < before

/** Hands the token to the GitHub CLI (its token store) and sets git's credential helper to it. */
function giveToGh(token) {
  const r = spawnSync('gh', ['auth', 'login', '--hostname', 'github.com', '--git-protocol', 'https', '--with-token'], { input: token, encoding: 'utf8', env: { ...process.env, GH_PROMPT_DISABLED: '1' } })
  if (r.error) throw new Error('The GitHub CLI (gh) is not installed.')
  if (r.status !== 0) throw new Error(`gh auth login failed: ${(r.stderr || '').trim().slice(0, 300)}`)
  spawnSync('gh', ['auth', 'setup-git', '--hostname', 'github.com'], { stdio: 'ignore' })
}

const GH_ENV = () => ({ ...process.env, GH_PROMPT_DISABLED: '1' })

/** The GitHub CLI's state on github.com: its active token and the accounts signed in there. */
export const ghCli = {
  token() {
    const r = spawnSync('gh', ['auth', 'token', '--hostname', 'github.com'], { encoding: 'utf8', env: GH_ENV() })
    return r.status === 0 ? r.stdout.trim() || null : null
  },
  accounts() {
    const r = spawnSync('gh', ['auth', 'status', '--hostname', 'github.com'], { encoding: 'utf8', env: GH_ENV() })
    return [...new Set([...`${r.stdout}\n${r.stderr}`.matchAll(/github\.com account ([A-Za-z0-9-]+)/g)].map(m => m[1]))]
  },
  logout(user) {
    spawnSync('gh', ['auth', 'logout', '--hostname', 'github.com', '--user', user], { stdio: 'ignore', env: GH_ENV() })
  },
}

/** One way only (a security rule): the GitHub CLI may hold only the token of Taskdesk's GitHub App. Any other login
 *  on github.com (the GitHub CLI's own `gh auth login` with `repo` over every repository, a personal access token) is
 *  signed out; with the app's token saved, that token goes back to gh instead. Returns what it did. */
export function onlyAppLogin({ file = TOKEN_FILE, cli = ghCli, gh = giveToGh } = {}) {
  const current = cli.token()
  if (!current) return 'none'
  const t = loadToken(file)
  if (t && current === t.access_token) {
    // Other accounts next to the app's one are signed out too.
    const others = cli.accounts().filter(a => a !== t.login)
    for (const a of others) cli.logout(a)
    return others.length ? 'removed' : 'ok'
  }
  for (const a of cli.accounts()) if (!t || a !== t.login) cli.logout(a)
  // The app's own token (when there is one) takes the place of the old one for its account.
  if (t) gh(t.access_token)
  return 'removed'
}

/** The device code sign-in: prints the code and the page, waits for the person, saves the token, then the repo choice. */
export async function login({ log = console.log, fetchImpl = fetch, file = TOKEN_FILE, waitForRepos = false, gh = giveToGh, cli = ghCli, pause = sleep } = {}) {
  const start = await post('https://github.com/login/device/code', { client_id: APP.clientId }, fetchImpl)
  if (start.error) throw new Error(`GitHub refused the sign-in: ${start.error_description || start.error}`)
  log('Sign in to GitHub for Taskdesk.')
  log(`Your one-time code: ${start.user_code}`)
  log(`Type it at ${start.verification_uri} (on any device), then authorize "Taskdesk Agents".`)
  let interval = (start.interval || 5) * 1000
  const until = Date.now() + (start.expires_in || 900) * 1000
  let answer = null
  while (Date.now() < until) {
    await pause(interval)
    const a = await post('https://github.com/login/oauth/access_token', { client_id: APP.clientId, device_code: start.device_code, grant_type: 'urn:ietf:params:oauth:grant-type:device_code' }, fetchImpl)
    if (a.access_token) { answer = a; break }
    if (a.error === 'authorization_pending') continue
    if (a.error === 'slow_down') { interval = (a.interval || interval / 1000 + 5) * 1000; continue }
    throw new Error(a.error === 'access_denied' ? 'The sign-in was cancelled on GitHub.' : a.error === 'expired_token' ? 'The code ran out. Start the sign-in again.' : `GitHub: ${a.error_description || a.error}`)
  }
  if (!answer) throw new Error('The code ran out. Start the sign-in again.')
  const user = await api(answer.access_token, '/user', fetchImpl)
  const t = record(answer, Date.now(), user.login)
  saveToken(t, file)
  gh(t.access_token)
  onlyAppLogin({ file, cli, gh })
  log(`Signed in as ${user.login}.`)
  await repoChoice(t.access_token, { log, fetchImpl, wait: waitForRepos, pause })
  return t
}

/** The repositories the token reaches (through the installations the person can see). */
export async function reachableRepos(token, fetchImpl = fetch) {
  const inst = await api(token, '/user/installations?per_page=100', fetchImpl)
  const repos = []
  for (const i of inst.installations ?? []) {
    const r = await api(token, `/user/installations/${i.id}/repositories?per_page=100`, fetchImpl)
    repos.push(...(r.repositories ?? []).map(x => x.full_name))
  }
  return { installations: inst.installations ?? [], repos }
}

/** After the sign-in: when the app is installed nowhere yet, the person picks the repositories on GitHub; waits for it. */
async function repoChoice(token, { log, fetchImpl, wait, pause = sleep }) {
  let r = await reachableRepos(token, fetchImpl)
  if (r.installations.length) {
    log(`Taskdesk can use ${r.repos.length} repositor${r.repos.length === 1 ? 'y' : 'ies'}. Add or remove some at https://github.com/settings/installations`)
    return
  }
  log('Bug reports work now: Taskdesk opens issues on its own repository as you.')
  log('')
  log('Agents should code for you too? Pick the repositories they may work in (optional, all or only some):')
  log(INSTALL_URL)
  if (!wait) return
  const until = Date.now() + 15 * 60_000
  while (Date.now() < until) {
    await pause(5000)
    r = await reachableRepos(token, fetchImpl).catch(() => r)
    if (r.installations.length) {
      log(`Done: Taskdesk can use ${r.repos.length} repositor${r.repos.length === 1 ? 'y' : 'ies'}.`)
      return
    }
  }
  log(`No repositories picked yet. Pick them any time at ${INSTALL_URL}`)
}

/** Renews the token when it ends within the hour (or always with `force`). Returns what happened. */
export async function refresh({ fetchImpl = fetch, file = TOKEN_FILE, force = false, now = Date.now(), gh = giveToGh } = {}) {
  const t = loadToken(file)
  if (!t) return 'none'
  if (!force && !needsRenewal(t, now)) return 'fresh'
  if (!t.refresh_token) return 'no-refresh-token'
  if (t.refresh_expires_at && t.refresh_expires_at < now) return 'expired'
  const a = await post('https://github.com/login/oauth/access_token', { client_id: APP.clientId, grant_type: 'refresh_token', refresh_token: t.refresh_token }, fetchImpl)
  if (!a.access_token) {
    // bad_refresh_token: revoked on GitHub, or used twice; only a new sign-in helps.
    if (a.error === 'bad_refresh_token') return 'expired'
    throw new Error(`GitHub: ${a.error_description || a.error || 'no token'}`)
  }
  const next = record(a, now, t.login)
  saveToken(next, file)
  gh(next.access_token)
  return 'renewed'
}

/** The person's one GitHub connector follows the app login (adoptGithubConnector in lib/connectors.mjs). */
async function connector({ log = false } = {}) {
  if (!loadToken()) return
  try {
    const { adoptGithubConnector } = await import('./connectors.mjs')
    const r = adoptGithubConnector()
    if (r.added) console.log(`GitHub connector "${CONNECTOR_NAME}" added: it uses this sign-in, so it reaches the same repositories.`)
    for (const n of r.removed) console.log(`Removed the GitHub connector ${n} (it used its own key; ${CONNECTOR_NAME} replaces it).`)
    if (r.keys.length) console.log(`Deleted keys only those used: ${r.keys.join(', ')}`)
    else if (log && !r.added && !r.removed.length) console.log(`GitHub connector "${CONNECTOR_NAME}" uses this sign-in.`)
  } catch (e) {
    console.error(`Could not set up the GitHub connector: ${e.message}`)
  }
}

export async function githubCommand(sub, flags = {}) {
  if (sub === 'login') {
    await login({ waitForRepos: !!flags.wait })
    await connector({ log: true })
    return
  }
  if (sub === 'refresh') {
    // On a server (the service passes --only-app every 30 minutes) any GitHub login that did not come through the app
    // is signed out. The person's own computer keeps whatever login they chose there (gh auth login, VS Code, ...).
    const dropped = flags.onlyApp ? onlyAppLogin() : 'ok'
    if (dropped === 'removed') console.log('Signed out a GitHub login that did not come through Taskdesk\'s GitHub App (only that way is allowed).')
    const r = await refresh({ force: !!flags.force })
    if (!flags.quiet || r === 'expired') console.log(r === 'expired' ? 'The GitHub sign-in ended: sign in again (taskdesk github login).' : r)
    if (r === 'expired') process.exitCode = 2
    else await connector({ log: !flags.quiet })
    return
  }
  if (sub === 'status' || !sub) {
    const t = loadToken()
    if (!t) return console.log('Not signed in through the Taskdesk GitHub App (taskdesk github login).')
    const ends = t.expires_at ? new Date(t.expires_at).toLocaleString() : 'never'
    console.log(`${t.login ?? '?'} · token until ${ends}`)
    const r = await reachableRepos(t.access_token).catch(e => ({ error: e.message }))
    if (r.error) console.log(`Could not list repositories: ${r.error}`)
    else console.log(r.repos.length ? r.repos.join('\n') : `No repositories yet: ${INSTALL_URL}`)
    return
  }
  throw new Error('taskdesk github login | refresh [--quiet] [--force] | status')
}
