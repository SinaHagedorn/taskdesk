// setup_report (scripts/server/lib.sh) inside a `set -euo pipefail` script, as mesh-first.sh and mesh.sh call it: a
// setup with a setup token but no claim.env (the default relay, the usual case) must go on to its next line. Before,
// the sed on the missing claim.env ended the script with exit 2 and no message at its first setup step.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const LIB = path.join(path.dirname(fileURLToPath(import.meta.url)), 'server', 'lib.sh')

function run(dir, withEnvFile) {
  const claim = path.join(dir, 'claim')
  fs.writeFileSync(claim, 'not a real token\n')
  const cenv = path.join(dir, 'claim.env')
  if (withEnvFile) fs.writeFileSync(cenv, 'TASKDESK_SETUP_RELAY=https://relay.example.com/v1\n')
  // A fake node on the PATH records the relay it was given and what it was asked to report.
  const bin = path.join(dir, 'bin')
  fs.mkdirSync(bin)
  fs.writeFileSync(path.join(bin, 'node'), `#!/bin/sh\necho "relay=\${TASKDESK_SETUP_RELAY:-default} $*" >>"${path.join(dir, 'calls')}"\n`, { mode: 0o755 })
  const r = spawnSync('bash', ['-c', `set -euo pipefail; . "${LIB}"; setup_step network "testing"; echo after`], {
    env: { PATH: `${bin}:${process.env.PATH}`, TASKDESK_CLAIM_FILE: claim, TASKDESK_CLAIM_ENV: cenv },
    encoding: 'utf8',
  })
  return { ...r, calls: fs.existsSync(path.join(dir, 'calls')) ? fs.readFileSync(path.join(dir, 'calls'), 'utf8') : '' }
}

test('no claim.env: the script goes on and reports to the default relay', () => {
  const r = run(fs.mkdtempSync(path.join(os.tmpdir(), 'td-sr-')), false)
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /after/)
  assert.match(r.calls, /^relay=default .*step network running testing/)
})

test('claim.env names another relay: it is used', () => {
  const r = run(fs.mkdtempSync(path.join(os.tmpdir(), 'td-sr-')), true)
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.calls, /^relay=https:\/\/relay\.example\.com\/v1 /)
})
