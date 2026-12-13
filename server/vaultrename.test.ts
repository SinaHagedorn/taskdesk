// Vault names: a Taskdesk vault renamed keeps its slug (pwstore.ts renameVault); a connected vault renamed in
// 1Password shows its new name after the next list read (sitelogins.ts syncItemVaults, setPhoneList, byName).
import './testkeychain.ts'; // first: this test keeps its keys in its own files, never in the Keychain (#1883)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createECDH } from 'node:crypto';

process.env.TASKDESK_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'td-vrename-'));
process.env.TASKDESK_SECRETS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'td-vrename-secrets-'));
const sl = await import('./sitelogins.ts');
const pw = await import('./pwstore.ts');
const sealed = await import('./sealed.ts');
const { managerFor } = await import('./pwmanagers.ts');
const { readLoginToken } = await import('./tokenstore.ts');

const P = 'alice';
const PASSWORD = ['fake', 'pass', 'two', '7'].join('-');

test('a renamed Taskdesk vault keeps its slug: tokens, fields, website logins and new items keep working', async () => {
  const v = pw.createVault(P, { name: 'Linedesk', level: 'free' });
  assert.equal(v.slug, 'linedesk');
  const it = pw.putItem(P, v.slug, { title: 'GitHub', urls: ['https://github.com'], username: 'bot@example.com', password: PASSWORD });
  const r = pw.renameVault(P, 'linedesk', '  Taskdesk  ');
  assert.equal(r.slug, 'linedesk');
  assert.equal(r.name, 'Taskdesk');
  assert.equal(pw.overviewOf(P).find((x) => x.slug === 'linedesk')?.name, 'Taskdesk');
  assert.equal(pw.phoneVaultsOf(P).find((x) => x.slug === 'linedesk')?.name, 'Taskdesk');
  const lv = sl.vaultsOf(P).filter((x) => x.manager === 'taskdesk');
  assert.deepEqual(lv.map((x) => [x.slug, x.name]), [['linedesk', 'Taskdesk']], 'the website-login vault is renamed, not added again');
  // The sealed fields open as before (their AAD names the slug), and a write after the rename stays on the slug.
  assert.equal(pw.revealItem(P, 'linedesk', it.id).password, PASSWORD);
  pw.putItem(P, 'linedesk', { title: 'Example', urls: ['https://example.com'], username: 'x', password: 'y' });
  assert.deepEqual(sl.vaultsOf(P).filter((x) => x.manager === 'taskdesk').map((x) => [x.slug, x.name, x.index?.length]), [['linedesk', 'Taskdesk', 2]]);
  const token = readLoginToken(P, 'linedesk')!;
  assert.equal((await (await managerFor('taskdesk')).getItem(token, 'Taskdesk', it.id)).secrets.password, PASSWORD);
  // A level change republishes under the same slug.
  const phone = createECDH('prime256v1');
  phone.generateKeys();
  sl.setPhoneKey(P, phone.getPublicKey().toString('base64'), undefined);
  pw.setLevel(P, 'linedesk', 'approval');
  const after = sl.vaultsOf(P).filter((x) => x.manager === 'taskdesk');
  assert.deepEqual(after.map((x) => [x.slug, x.name, x.tier]), [['linedesk', 'Taskdesk', 'request']]);
  assert.equal(sealed.open(phone.getPrivateKey(), phone.getPublicKey().toString('base64'), after[0].sealed!, sealed.aadFor('release', P, 'linedesk')), token);
});

test('rename: no empty or taken name; the old name is free again for a new vault (next free slug)', () => {
  assert.throws(() => pw.renameVault(P, 'linedesk', '   '), /name is needed/);
  assert.throws(() => pw.renameVault(P, 'nope', 'X'), /No such vault/);
  pw.createVault(P, { name: 'Other', level: 'free' });
  assert.throws(() => pw.renameVault(P, 'other', 'taskdesk'), /called Taskdesk already/);
  assert.equal(pw.renameVault(P, 'other', 'Other').name, 'Other', 'the same name is no change');
  assert.throws(() => pw.createVault(P, { name: 'Taskdesk', level: 'free' }), /called Taskdesk already/);
  const again = pw.createVault(P, { name: 'Linedesk', level: 'free' });
  assert.equal(again.slug, 'linedesk-2');
  assert.equal(pw.storedVaults(P).find((x) => x.slug === 'linedesk')?.name, 'Taskdesk');
});

test("an item vault renamed in 1Password: the Mac's sync sends the title, the slug stays", () => {
  sl.syncItemVaults(P, [{ name: 'Linedesk · geschützt', account: 'x.1password.eu', index: [] }]);
  assert.equal(sl.vaultsOf(P).find((x) => x.slug === 'linedesk-geschutzt')?.name, 'Linedesk · geschützt');
  sl.syncItemVaults(P, [{ name: 'Linedesk · geschützt', title: 'Taskdesk · geschützt', account: 'x.1password.eu', index: [] }]);
  const v = sl.vaultsOf(P).filter((x) => x.tier === 'item');
  assert.deepEqual(v.map((x) => [x.slug, x.name]), [['linedesk-geschutzt', 'Taskdesk · geschützt']]);
  // An older Mac without the title changes nothing.
  sl.syncItemVaults(P, [{ name: 'Linedesk · geschützt', account: 'x.1password.eu', index: [] }]);
  assert.equal(sl.vaultsOf(P).find((x) => x.slug === 'linedesk-geschutzt')?.name, 'Taskdesk · geschützt');
});

test("an item vault's list from the phone carries the title too", () => {
  const phone = createECDH('prime256v1');
  phone.generateKeys();
  const pub = phone.getPublicKey().toString('base64');
  sl.setPhoneKey(P, pub, undefined, true);
  sl.setPhoneToken(P, { name: 'Privat · geschützt', account: 'my.1password.eu', sealed: sealed.seal(pub, 'ops_token', sealed.aadFor('keep', P, 'privat-geschutzt')) });
  sl.setPhoneList(P, { vault: 'privat-geschutzt', title: 'Private', index: [] });
  assert.equal(sl.vaultsOf(P).find((x) => x.slug === 'privat-geschutzt')?.name, 'Private');
  sl.setPhoneList(P, { vault: 'privat-geschutzt', title: '', index: [] });
  assert.equal(sl.vaultsOf(P).find((x) => x.slug === 'privat-geschutzt')?.name, 'Private');
});

test('a free 1Password vault renamed there: the read by the old name fails, the one vault the token reads gives the new name', async () => {
  const TOKEN = `ops_${'R'.repeat(60)}`;
  sl.putVault(P, { name: 'Linedesk · offen', account: 'x', tier: 'free', token: TOKEN });
  let now = 'Taskdesk · offen';
  const calls: string[][] = [];
  const run = async (token: string, args: string[]) => {
    calls.push(args);
    assert.equal(token, TOKEN);
    if (args[0] === 'vault' && args[1] === 'list') return JSON.stringify([{ id: 'abc', name: now }]);
    if (args[args.indexOf('--vault') + 1] !== now) throw new Error(`1Password: "${args[args.indexOf('--vault') + 1]}" isn't a vault in this account.`);
    if (args[0] === 'item' && args[1] === 'list') return JSON.stringify([{ id: 'item0000000001', title: 'Shop', category: 'LOGIN', urls: [{ primary: true, href: 'https://shop.example.com' }] }]);
    throw new Error('unexpected');
  };
  const all = await sl.freeItems(P, run);
  const got = all.find((x) => x.vault.slug === 'linedesk-offen')!;
  assert.equal(got.error, undefined);
  assert.deepEqual(got.items.map((i) => i.title), ['Shop']);
  assert.equal(sl.vaultsOf(P).find((x) => x.slug === 'linedesk-offen')?.name, 'Taskdesk · offen');
  // A token that reads several vaults (or a real error) keeps the old name and the error.
  now = 'Something else';
  const v = sl.vaultsOf(P).find((x) => x.slug === 'linedesk-offen')!;
  const many = async (token: string, args: string[]) => (args[0] === 'vault' ? JSON.stringify([{ name: 'a' }, { name: 'b' }]) : run(token, args));
  await assert.rejects(sl.byName(P, v, TOKEN, many, (name) => many(TOKEN, ['item', 'list', '--vault', name])), /isn't a vault/);
  assert.equal(v.name, 'Taskdesk · offen');
  assert.ok(calls.some((c) => c[0] === 'vault'));
});
