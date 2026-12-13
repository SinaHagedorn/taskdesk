// A 1Password vault the person removes in Settings › Passwords is gone for good (sitelogins.ts removeVault,
// itemsonmac.ts forgetOnMac, macitemlogins.ts forgetVault): the computer deletes its token and stops reading it, its
// next list does not bring the vault back, and a setup run there afterwards does. The computer's sync reads only the
// tokens of the vaults it lists (each read is a Keychain read). A fake helper: no Keychain, no real token.
import './testkeychain.ts'; // first: this test keeps its keys in its own files, never in the Keychain (#1883)
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-vaultforget-'));
process.env.TASKDESK_DATA = dir;
process.env.TASKDESK_SECRETS_DIR = path.join(dir, 'secrets');
process.env.TASKDESK_LOGINS_TOKENS = path.join(dir, 'logins-tokens.json');
process.env.TASKDESK_LOGINS_SEEN = path.join(dir, 'logins-seen.json');
process.env.TASKDESK_LOGINS_KEY_FILE = path.join(dir, 'logins-key.json');
const calls = path.join(dir, 'helper-calls.log');
const helperFile = path.join(dir, 'taskdesk-logins');
// Logs each call (command + its JSON input) and answers ok; token-get hands out a fake token.
fs.writeFileSync(helperFile, `#!/bin/sh\nin=$(cat)\necho "$1 $in" >> '${calls}'\nif [ "$1" = token-get ]; then echo '{"ok":true,"token":"ops_fake"}'; else echo '{"ok":true}'; fi\n`, { mode: 0o755 });
process.env.TASKDESK_LOGINS_HELPER = helperFile;

const sl = await import('./sitelogins.ts');
const onServer = await import('./itemsonmac.ts');
const mac = await import('./macitemlogins.ts');

const keepAlive = setInterval(() => {}, 1000);
after(() => clearInterval(keepAlive));

const P = 'alice';
const ACCOUNT = 'company.1password.eu';
const helperLog = () => (fs.existsSync(calls) ? fs.readFileSync(calls, 'utf8').trim().split('\n').filter(Boolean) : []);
const toMac: Record<string, unknown>[] = [];
onServer._setNotify((_p, m) => (toMac.push(m), true));

test('a removed item vault is not added back by the computer\'s next list, and the computer is told to forget it', async () => {
  const OLD = Date.now() - 60_000;
  sl.syncItemVaults(P, [{ name: 'Work', account: ACCOUNT, addedAt: OLD, index: [] }]);
  assert.ok(sl.vaultsOf(P).some((v) => v.slug === 'work'));
  assert.equal(sl.removeVault(P, 'work'), true);
  assert.ok(sl.removedVaults(P).work, 'marked removed');
  toMac.length = 0;
  assert.deepEqual(onServer.forgetOnMac(P, ['work']), ['work']);
  assert.equal(toMac[0].t, 'items-forget');
  assert.equal(toMac[0].vault, 'work');
  // A computer that still lists it (offline at the removal, or an older build): no comeback, and told again.
  sl.syncItemVaults(P, [{ name: 'Work', account: ACCOUNT, addedAt: OLD, index: [] }]);
  sl.syncItemVaults(P, [{ name: 'Work', account: ACCOUNT, index: [] }]);
  assert.ok(!sl.vaultsOf(P).some((v) => v.slug === 'work'), 'still removed');
  toMac.length = 0;
  await onServer.onItemsEvent(P, { t: 'items-sync', vaults: [], changeable: ['work', 'other'] });
  assert.deepEqual(toMac.map((m) => m.vault), ['work'], 'only the removed one');
  // The computer's own share for the phone does not add it back either.
  assert.throws(() => sl.setPhoneToken(P, { name: 'Work', account: ACCOUNT, sealed: {}, addedAt: OLD }, true), /removed/);
  // Set up again there since the removal: its list adds it back and ends the mark.
  sl.syncItemVaults(P, [{ name: 'Work', account: ACCOUNT, addedAt: Date.now() + 1000, index: [] }]);
  assert.ok(sl.vaultsOf(P).some((v) => v.slug === 'work'), 'back after a new setup');
  assert.equal(sl.removedVaults(P).work, undefined);
});

test('the setup replacing a vault of the same name keeps the computer\'s token (no removed mark)', () => {
  sl.syncItemVaults(P, [{ name: 'Keep', account: ACCOUNT, index: [] }]);
  assert.equal(sl.removeVault(P, 'keep', { keepOnComputer: true }), true);
  assert.equal(sl.removedVaults(P).keep, undefined);
});

test('the computer forgets a removed vault: its token leaves the Keychain, nothing reads it any more', async () => {
  fs.rmSync(calls, { force: true });
  const before = Date.now();
  fs.writeFileSync(
    process.env.TASKDESK_LOGINS_TOKENS!,
    JSON.stringify({
      vaults: [
        { name: 'Work', account: ACCOUNT, role: 'item' }, // set up before the removal (older setups have no addedAt)
        { name: 'Open', account: ACCOUNT, role: 'free' },
        { name: 'Fresh', account: ACCOUNT, role: 'item', addedAt: before + 5000 }, // set up again after it
      ],
    }),
  );
  assert.equal(await mac.forgetVault('work', before), true);
  assert.equal(await mac.forgetVault('fresh', before), false, 'a newer setup stays');
  assert.equal(await mac.forgetVault('nope', before), false);
  const left = JSON.parse(fs.readFileSync(process.env.TASKDESK_LOGINS_TOKENS!, 'utf8')).vaults.map((v: { name: string }) => v.name);
  assert.deepEqual(left, ['Open', 'Fresh']);
  const log = helperLog();
  assert.ok(log.some((l) => l.startsWith('token-del') && l.includes(`${ACCOUNT}/work`)), 'its Keychain entry is deleted');
  assert.ok(log.every((l) => l.startsWith('token-del')), 'nothing read to forget it');
  assert.deepEqual(mac.changeable().sort(), ['fresh', 'open']);
});

test('the sync reads only the item vaults\' tokens, never a free vault\'s it does not list', async () => {
  fs.rmSync(calls, { force: true });
  fs.writeFileSync(process.env.TASKDESK_LOGINS_TOKENS!, JSON.stringify({ vaults: [{ name: 'Open', account: ACCOUNT, role: 'free' }] }));
  mac.setConfig({ person: P });
  await mac.syncNow(() => {});
  assert.deepEqual(helperLog(), [], 'no Keychain read for a free vault');
});
