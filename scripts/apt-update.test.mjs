// scripts/server/apt-update.sh: `apt-get update` retries a package mirror in the middle of a sync, and goes on with the
// package lists from before when the mirror still fails; any other error still stops the install.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'server', 'apt-update.sh')
const SYNC = `E: Failed to fetch http://security.ubuntu.com/ubuntu/dists/noble-security/main/binary-amd64/Packages.xz  File has unexpected size (1309512 != 1309572). Mirror sync in progress? [IP: 192.0.2.24 80]
E: Some index files failed to download. They have been ignored, or old ones used instead.`

// A fake apt-get: answer N of the comma list `outcomes` on its Nth call (ok, sync, lock, other), records its args.
function run(outcomes, { lists = true, tries = 4 } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-aptupd-'))
  const listsDir = path.join(dir, 'lists')
  fs.mkdirSync(listsDir)
  if (lists) fs.writeFileSync(path.join(listsDir, 'archive.ubuntu.com_ubuntu_dists_noble_main_binary-amd64_Packages'), '')
  fs.writeFileSync(path.join(dir, 'sync.txt'), SYNC + '\n')
  const fake = path.join(dir, 'apt-get')
  fs.writeFileSync(
    fake,
    `#!/usr/bin/env bash
n=$(( $(cat "${dir}/n" 2>/dev/null || echo 0) + 1 )); echo "$n" > "${dir}/n"; echo "$*" >> "${dir}/args"
IFS=, read -ra o <<< "${outcomes}"; what="\${o[$((n - 1))]:-\${o[\${#o[@]}-1]}}"
case "$what" in
  ok) exit 0 ;;
  sync) cat "${dir}/sync.txt" >&2; exit 100 ;;
  lock) echo "E: Could not get lock /var/lib/apt/lists/lock. It is held by process 42 (apt-get)" >&2; exit 100 ;;
  *) echo "E: The repository 'https://example.com noble Release' does not have a Release file." >&2; exit 100 ;;
esac
`,
    { mode: 0o755 },
  )
  const r = spawnSync('bash', [SCRIPT, '-o', 'DPkg::Lock::Timeout=5'], {
    env: { PATH: process.env.PATH, APT_GET: fake, APT_LISTS_DIR: listsDir, APT_UPDATE_TRIES: String(tries), APT_UPDATE_WAIT: '0' },
    encoding: 'utf8',
  })
  const calls = Number(fs.readFileSync(path.join(dir, 'n'), 'utf8'))
  const args = fs.readFileSync(path.join(dir, 'args'), 'utf8').trim().split('\n')
  return { status: r.status, stderr: r.stderr, calls, args }
}

test('a clean update runs once and passes its options before update -qq', () => {
  const r = run('ok')
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.calls, 1)
  assert.equal(r.args[0], '-o DPkg::Lock::Timeout=5 update -qq')
})

test('a mirror in the middle of a sync is tried again until it is in sync', () => {
  const r = run('sync,sync,ok')
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.calls, 3)
  assert.match(r.stderr, /out of sync/)
})

test('a mirror that stays out of sync: goes on with the package lists from before', () => {
  const r = run('sync')
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.calls, 4)
  assert.match(r.stderr, /going on with the package lists from before/)
})

test('without package lists from before it still fails (a fresh machine has nothing to fall back to)', () => {
  const r = run('sync', { lists: false })
  assert.equal(r.status, 100)
  assert.equal(r.calls, 4)
})

test('a held apt lock is tried again, but never counts as a mirror to skip', () => {
  assert.equal(run('lock,ok').status, 0)
  const stuck = run('lock')
  assert.equal(stuck.status, 100)
  assert.equal(stuck.calls, 4)
})

test('any other error stops at once', () => {
  const r = run('other')
  assert.equal(r.status, 100)
  assert.equal(r.calls, 1)
  assert.match(r.stderr, /does not have a Release file/)
})
