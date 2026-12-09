// Keys live in the macOS Keychain (generic passwords, service "taskdesk"), never in a file.
// On Linux (a server, e.g. a person's user on a Taskdesk server) there is no Keychain: keys go into one file only that user
// can read (~/.config/taskdesk/secrets.json, mode 600, its folder 700), and Claude Code's own login and its
// connector logins (mcpOAuth) live in ~/.claude/.credentials.json, as Claude Code keeps them there.
// TASKDESK_KIT_SECRETS=file uses the file store on macOS too (tests).
import fs from 'node:fs'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { CONFIG_DIR, HOME, readJson, tryRun, writeJson } from './util.mjs'
import { APP_TOKEN_KEY, appTokenAt } from './github.mjs'

const SERVICE = 'taskdesk'
const MAC = process.platform === 'darwin' && process.env.TASKDESK_KIT_SECRETS !== 'file'
/** Where the keys are: "keychain" (macOS) or "file". */
export const secretBackend = () => (MAC ? 'keychain' : 'file')
export const STORE = path.join(CONFIG_DIR, 'secrets.json')
const CLAUDE_CREDS = path.join(HOME, '.claude', '.credentials.json')

// Linux file store: { "<service>": { "<account>": "<value>" } }; Claude Code's login item maps to its own file.
const fileRead = (service, account) =>
  service === 'Claude Code-credentials' ? (readJson(CLAUDE_CREDS, null) ? JSON.stringify(readJson(CLAUDE_CREDS)) : null) : (readJson(STORE, {})[service]?.[account] ?? null)
function saveStore(all) {
  fs.mkdirSync(path.dirname(STORE), { recursive: true, mode: 0o700 })
  fs.chmodSync(path.dirname(STORE), 0o700)
  writeJson(STORE, all)
}
function fileWrite(service, account, value) {
  if (service === 'Claude Code-credentials') return writeJson(CLAUDE_CREDS, JSON.parse(value))
  const all = readJson(STORE, {})
  all[service] = { ...all[service], [account]: value }
  saveStore(all)
  touchMeta(service, account)
}
function fileDelete(service, account) {
  const all = readJson(STORE, {})
  if (all[service]?.[account] === undefined) return false
  delete all[service][account]
  if (!Object.keys(all[service]).length) delete all[service]
  saveStore(all)
  touchMeta(service, account, null)
  return true
}

// ---------- Metadata (no values): when a key was stored, and its last check ----------

/** { "<service>": { "<account>": { updatedAt, check?: { ok, at, detail } } } }, 600 next to the store. */
export const META = path.join(CONFIG_DIR, 'secrets-meta.json')
export const readMeta = () => readJson(META, {})
/** patch null: forget the entry; else merge it in (updatedAt now when the patch has no check). */
export function touchMeta(service, account, patch = {}) {
  const all = readMeta()
  if (patch === null) {
    if (!all[service]?.[account]) return
    delete all[service][account]
    if (!Object.keys(all[service]).length) delete all[service]
  } else {
    all[service] = { ...all[service], [account]: { ...all[service]?.[account], ...(patch.check ? {} : { updatedAt: new Date().toISOString() }), ...patch } }
  }
  fs.mkdirSync(path.dirname(META), { recursive: true, mode: 0o700 })
  writeJson(META, all)
}

/** A service name for --service (Keychain style: acme-stripe, taskdesk), an account/key name in it. */
export const SERVICE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/
export const ACCOUNT_NAME = /^[A-Za-z0-9][A-Za-z0-9._@-]{0,199}$/
export const DEFAULT_SERVICE = 'taskdesk'
/** Services the kit keeps for itself (accounts, backups, Chrome cookies): never listed, read or written as keys. */
const OWN = new Set(['taskdesk-accounts', 'taskdesk-login-backup', 'taskdesk-chrome', 'taskdesk-app', 'taskdesk-test'])
export function checkItem(service, name) {
  if (!SERVICE_NAME.test(service) || OWN.has(service)) throw new Error(`Not a service for keys: ${service}`)
  if (!ACCOUNT_NAME.test(name)) throw new Error(`Not a key name: ${name}`)
}
export const getItem = (service, name) => (checkItem(service, name), keychainRead(service, name))
export function setItem(service, name, value) {
  checkItem(service, name)
  keychainWrite(service, name, value)
  if (MAC) touchMeta(service, name)
}
export function deleteItem(service, name) {
  checkItem(service, name)
  const ok = keychainDelete(service, name)
  if (ok && MAC) touchMeta(service, name, null)
  return ok
}

/** Every key with its service, when it was stored and its last check (never a value). macOS: the kit's own service. */
export function listItems() {
  const meta = readMeta()
  const rows = MAC ? listSecrets().map(name => [DEFAULT_SERVICE, name]) : Object.entries(readJson(STORE, {})).flatMap(([s, accts]) => (OWN.has(s) || !SERVICE_NAME.test(s) || !accts || typeof accts !== 'object' ? [] : Object.keys(accts).map(a => [s, a])))
  return rows
    .map(([service, name]) => ({ service, name, ...(meta[service]?.[name]?.updatedAt ? { updatedAt: meta[service][name].updatedAt } : {}), ...(meta[service]?.[name]?.check ? { check: meta[service][name].check } : {}) }))
    .sort((a, b) => (a.service === b.service ? a.name.localeCompare(b.name) : a.service === DEFAULT_SERVICE ? -1 : b.service === DEFAULT_SERVICE ? 1 : a.service.localeCompare(b.service)))
}

/** Reads a generic password; null when there is none. Non-ASCII values come back as hex from `-w`. */
export function keychainRead(service, account) {
  if (!MAC) return fileRead(service, account)
  const r = tryRun('security', ['find-generic-password', '-s', service, '-a', account, '-g'])
  if (!r.ok) return null
  const hex = r.err.match(/^password: 0x([0-9A-Fa-f]*)/m)
  if (hex) return Buffer.from(hex[1], 'hex').toString('utf8')
  const w = tryRun('security', ['find-generic-password', '-s', service, '-a', account, '-w'])
  return w.ok ? w.out.replace(/\n$/, '') : null
}

/**
 * Writes a generic password (as hex, the way Claude Code writes its own). Not through `security -i`:
 * that cuts lines at about 4 KB and would silently store a truncated value.
 */
export function keychainWrite(service, account, value) {
  if (!MAC) return fileWrite(service, account, value)
  const r = tryRun('security', ['add-generic-password', '-U', '-s', service, '-a', account, '-X', Buffer.from(value, 'utf8').toString('hex')])
  if (!r.ok || keychainRead(service, account) !== value) throw new Error(`Keychain write failed for ${service}/${account}`)
}

export const keychainDelete = (service, account) => (!MAC ? fileDelete(service, account) : tryRun('security', ['delete-generic-password', '-s', service, '-a', account]).ok)

// GITHUB_APP_TOKEN is not stored: it is the GitHub App's current token (lib/github.mjs), renewed every 30 minutes.
export const getSecret = name => (name === APP_TOKEN_KEY ? appTokenAt(CONFIG_DIR) : keychainRead(SERVICE, name))

export const hasSecret = name => getSecret(name) !== null

/** Whether a key is stored, without reading its value (Keychain: attributes only). */
export const secretExists = name => (name === APP_TOKEN_KEY ? hasSecret(name) : MAC ? tryRun('security', ['find-generic-password', '-s', SERVICE, '-a', name]).ok : hasSecret(name))

/** Asks for the value on the terminal with hidden input and stores it. */
export function promptSecret(name, hint) {
  if (hint) console.error(hint)
  const r = spawnSync('/bin/bash', ['-c', 'read -r -s -p "$1" v </dev/tty; echo >&2; printf %s "$v"', '_', `${name} (input hidden): `], {
    stdio: ['inherit', 'pipe', 'inherit'],
    encoding: 'utf8',
  })
  const value = r.stdout ?? ''
  if (!value) return false
  setSecret(name, value)
  return true
}

export function setSecret(name, value) {
  keychainWrite(SERVICE, name, value)
  if (MAC) touchMeta(SERVICE, name)
}

/** Stores several keys at once ({ NAME: value }); on Linux in one write. Returns the names stored. */
export function setSecrets(values) {
  const names = Object.keys(values).filter(n => typeof values[n] === 'string' && values[n] !== '')
  for (const n of names) if (!/^[A-Za-z0-9_]+$/.test(n)) throw new Error(`Not a key name: ${n}`)
  if (MAC) {
    for (const n of names) setSecret(n, values[n])
    return names
  }
  const all = readJson(STORE, {})
  all[SERVICE] = { ...all[SERVICE], ...Object.fromEntries(names.map(n => [n, values[n]])) }
  saveStore(all)
  for (const n of names) touchMeta(SERVICE, n)
  return names
}
export function deleteSecret(name) {
  const ok = keychainDelete(SERVICE, name)
  if (ok && MAC) touchMeta(SERVICE, name, null)
  return ok
}

export function listSecrets(service = SERVICE) {
  if (!MAC) return Object.keys(readJson(STORE, {})[service] ?? {}).sort()
  const dump = tryRun('security', ['dump-keychain']).out
  const names = new Set()
  let acct = null
  for (const line of dump.split('\n')) {
    const a = line.match(/"acct"<blob>="(.*)"/)
    if (a) acct = a[1]
    if (line.includes(`"svce"<blob>="${service}"`) && acct) names.add(acct)
  }
  return [...names].sort()
}
