// scripts/person-gateway.sh: which Linux users it takes (td-<person>, and the server's own user taskdesk, #214).
// The name check comes before the root check, so this runs without root and changes nothing.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'person-gateway.sh')
const run = user => spawnSync('bash', [SCRIPT, user], { encoding: 'utf8' })

test('refuses any user that is not td-<person> or the service user', () => {
  for (const u of ['', 'root', 'bob', 'taskdesk2', 'td-', 'td-Alice', 'td-a;b']) {
    const r = run(u)
    assert.notEqual(r.status, 0, u)
    assert.match(r.stdout + r.stderr, /Usage:/, u)
  }
})

test('takes td-<person> and the service user taskdesk', { skip: process.getuid?.() === 0 && 'runs as root' }, () => {
  for (const u of ['td-alice', 'taskdesk']) {
    const r = run(u)
    assert.doesNotMatch(r.stdout + r.stderr, /Usage:/, u)
    assert.match(r.stdout + r.stderr, /Run it as root/, u)
  }
})
