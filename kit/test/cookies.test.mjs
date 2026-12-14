// The claude.ai cookie rows in a Chromium database (lib/cookies.mjs): only claude.ai, claude.com and
// anthropic.com themselves and their subdomains, never a lookalike domain that merely ends the same.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { hasSession, readCookies, writeCookies } from '../lib/cookies.mjs'

const hasSqlite = spawnSync('sqlite3', ['--version'], { encoding: 'utf8' }).status === 0

const db = () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'td-cookies-')), 'Cookies')
  const rows = [
    ['claude.ai', 'sessionKey'],
    ['.claude.ai', 'sessionKey'],
    ['www.claude.ai', 'other'],
    ['claude.com', 'sessionKey'],
    ['api.anthropic.com', 'other'],
    // Lookalikes: other people's sites whose names merely end the same way.
    ['evilclaude.ai', 'sessionKey'],
    ['myclaude.com', 'sessionKey'],
    ['notanthropic.com', 'sessionKey'],
    ['claude.ai.example.com', 'sessionKey'],
  ]
  const sql = [
    'CREATE TABLE cookies(host_key TEXT, name TEXT, value TEXT, encrypted_value BLOB);',
    ...rows.map(([h, n]) => `INSERT INTO cookies VALUES('${h}', '${n}', 'v', x'01');`),
  ].join('\n')
  const r = spawnSync('sqlite3', [file], { input: sql, encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  return file
}

const hosts = file => readCookies(file).rows.map(r => r[0].replace(/^'|'$/g, '')).sort()

test('readCookies: the three domains and their subdomains, no lookalikes', { skip: !hasSqlite && 'no sqlite3' }, () => {
  assert.deepEqual(hosts(db()), ['.claude.ai', 'api.anthropic.com', 'claude.ai', 'claude.com', 'www.claude.ai'])
})

test('hasSession: a lookalike sessionKey is not a claude.ai session', { skip: !hasSqlite && 'no sqlite3' }, () => {
  const file = db()
  writeCookies(file, null)
  assert.equal(hasSession(readCookies(file)), false)
})

test('writeCookies: signing out deletes only those rows, lookalikes stay signed in', { skip: !hasSqlite && 'no sqlite3' }, () => {
  const file = db()
  writeCookies(file, null)
  const left = spawnSync('sqlite3', [file, 'SELECT host_key FROM cookies ORDER BY host_key;'], { encoding: 'utf8' }).stdout.trim().split('\n')
  assert.deepEqual(left, ['claude.ai.example.com', 'evilclaude.ai', 'myclaude.com', 'notanthropic.com'])
})

test('a saved login reads back whole after the round trip (sqlite3 3.50+ prints char(31) as ^_)', { skip: !hasSqlite && 'no sqlite3' }, () => {
  const file = db()
  const r = spawnSync('sqlite3', [file], { input: "INSERT INTO cookies VALUES('a.claude.ai', 'odd', 'a' || char(10) || 'it''s|b' || char(31) || 'é', x'00');", encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  writeCookies(file, readCookies(file))
  const odd = readCookies(file).rows.find(row => row[1] === "'odd'")
  assert.equal(odd[2], "'a\nit''s|b\u001fé'")
})
