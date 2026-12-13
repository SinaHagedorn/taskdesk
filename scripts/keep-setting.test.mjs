// keep_setting (scripts/server/lib.sh): tailnet.sh keeps TASKDESK_HOSTNAME and TASKDESK_OWNER_LOGIN from the bootstrap,
// so finishing the setup later over SSH (no Tailscale key at install) names the machine as asked.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const LIB = path.join(path.dirname(fileURLToPath(import.meta.url)), 'server', 'lib.sh')

function keep(file, env = {}) {
  const r = spawnSync('bash', ['-c', `set -euo pipefail; . "${LIB}"; keep_setting "$F" TASKDESK_HOSTNAME taskdesk`], {
    env: { PATH: process.env.PATH, F: file, ...env },
    encoding: 'utf8',
  })
  assert.equal(r.status, 0, r.stderr)
  return r.stdout.trim()
}

test('default without a value or a file', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-keep-'))
  assert.equal(keep(path.join(dir, 'tailnet.conf')), 'taskdesk')
  assert.equal(fs.existsSync(path.join(dir, 'tailnet.conf')), false)
})

test('a value from the bootstrap is used by a later run without it', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-keep-'))
  const f = path.join(dir, 'etc', 'tailnet.conf')
  assert.equal(keep(f, { TASKDESK_HOSTNAME: 'taskdesk-test' }), 'taskdesk-test')
  assert.equal(keep(f), 'taskdesk-test')
  assert.equal(keep(f, { TASKDESK_HOSTNAME: 'other' }), 'other')
  assert.equal(keep(f), 'other')
  assert.equal(fs.readFileSync(f, 'utf8'), 'TASKDESK_HOSTNAME=other\n')
})

test('other settings in the file stay, and the file is never run as code', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-keep-'))
  const f = path.join(dir, 'tailnet.conf')
  const mark = path.join(dir, 'ran')
  fs.writeFileSync(f, `TASKDESK_OWNER_LOGIN=alice@example.com\nX=$(touch ${mark})\n`)
  keep(f, { TASKDESK_HOSTNAME: 'box' })
  assert.match(fs.readFileSync(f, 'utf8'), /TASKDESK_OWNER_LOGIN=alice@example.com/)
  assert.equal(keep(f), 'box')
  assert.equal(fs.existsSync(mark), false)
})

test('a dry run reads but writes nothing', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-keep-'))
  const f = path.join(dir, 'tailnet.conf')
  assert.equal(keep(f, { TASKDESK_HOSTNAME: 'box', DRY_RUN: '1' }), 'box')
  assert.equal(fs.existsSync(f), false)
})
