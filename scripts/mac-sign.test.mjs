import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { signConfig, parseIdentities, isMachO, signOrder, codesignArgs, isLibrary, signatureProblems, parseNotary, notaryArgs, macFeed, spctlAccepted, codeIn, ZIP_NAME } from './mac-sign.mjs';

const full = { MAC_CSC_P12_B64: 'cDEy', MAC_CSC_PASSWORD: 'pw', ASC_KEY_P8_B64: 'cDg=', ASC_KEY_ID: 'KEYID', ASC_ISSUER_ID: 'issuer' };

test('signConfig: everything is required, nothing goes out unsigned', () => {
  assert.deepEqual(signConfig(full), { p12: { b64: 'cDEy' }, password: 'pw', asc: { p8b64: 'cDg=', keyId: 'KEYID', issuer: 'issuer' } });
  assert.deepEqual(signConfig({ ...full, MAC_CSC_P12_B64: '', MAC_CSC_P12: '/k/c.p12' }).p12, { file: '/k/c.p12' });
  assert.throws(() => signConfig({}), /MAC_CSC_P12_B64 \(or MAC_CSC_P12\), MAC_CSC_PASSWORD, ASC_KEY_P8_B64, ASC_KEY_ID, ASC_ISSUER_ID/);
  assert.throws(() => signConfig({ ...full, ASC_ISSUER_ID: '' }), /needs ASC_ISSUER_ID \(/);
  assert.throws(() => signConfig({ ...full, MAC_CSC_PASSWORD: '' }), /MAC_CSC_PASSWORD/);
});

test('parseIdentities: only Developer ID Application', () => {
  const text = [
    '  1) 0123456789ABCDEF0123456789ABCDEF01234567 "Developer ID Application: Example GmbH (ABCDE12345)"',
    '  2) 1111111111111111111111111111111111111111 "Apple Development: someone@example.com (XYZ)"',
    '     2 valid identities found',
  ].join('\n');
  assert.deepEqual(parseIdentities(text), [{ hash: '0123456789ABCDEF0123456789ABCDEF01234567', name: 'Developer ID Application: Example GmbH (ABCDE12345)' }]);
  assert.deepEqual(parseIdentities('     0 valid identities found'), []);
});

test('isMachO: thin, fat, both byte orders; not scripts or short files', () => {
  for (const hex of ['cffaedfe', 'feedfacf', 'cafebabe', 'cefaedfe']) assert.equal(isMachO(Buffer.from(hex, 'hex')), true, hex);
  assert.equal(isMachO(Buffer.from('#!/b')), false);
  assert.equal(isMachO(Buffer.from('cffa', 'hex')), false);
});

test('signOrder: deepest first, files before bundles at one depth, the app last', () => {
  const app = '/o/Taskdesk.app';
  const order = signOrder(
    [
      { path: '/o/Taskdesk.app/Contents/Frameworks/Electron Framework.framework', kind: 'bundle' },
      { path: '/o/Taskdesk.app/Contents/MacOS/Taskdesk', kind: 'file' },
      { path: '/o/Taskdesk.app/Contents/Frameworks/Electron Framework.framework/Versions/A/Libraries/libEGL.dylib', kind: 'file' },
      { path: '/o/Taskdesk.app/Contents/Frameworks/Taskdesk Helper.app/Contents/MacOS/Taskdesk Helper', kind: 'file' },
      { path: '/o/Taskdesk.app/Contents/Frameworks/Taskdesk Helper.app', kind: 'bundle' },
      { path: '/o/Taskdesk.app/Contents/Frameworks/Electron Framework.framework/Versions/A/Electron Framework', kind: 'file' },
    ],
    app,
  ).map((e) => e.path.slice(app.length + 1) || '(app)');
  assert.deepEqual(order, [
    'Contents/Frameworks/Electron Framework.framework/Versions/A/Libraries/libEGL.dylib',
    'Contents/Frameworks/Electron Framework.framework/Versions/A/Electron Framework',
    'Contents/Frameworks/Taskdesk Helper.app/Contents/MacOS/Taskdesk Helper',
    'Contents/MacOS/Taskdesk',
    'Contents/Frameworks/Electron Framework.framework',
    'Contents/Frameworks/Taskdesk Helper.app',
    '(app)',
  ]);
  // Every container comes after everything inside it.
  const idx = (p) => order.indexOf(p);
  assert.ok(idx('Contents/Frameworks/Taskdesk Helper.app') > idx('Contents/Frameworks/Taskdesk Helper.app/Contents/MacOS/Taskdesk Helper'));
});

test('codesignArgs: hardened runtime and timestamp always, entitlements not on libraries', () => {
  const base = { identity: 'ABC', keychain: '/t/k.keychain-db', entitlements: 'e.plist' };
  assert.deepEqual(codesignArgs({ ...base, target: 'X.app', kind: 'bundle' }), ['--force', '--sign', 'ABC', '--timestamp', '--options', 'runtime', '--keychain', '/t/k.keychain-db', '--entitlements', 'e.plist', 'X.app']);
  assert.deepEqual(codesignArgs({ ...base, target: 'l.dylib', kind: 'file', library: true }), ['--force', '--sign', 'ABC', '--timestamp', '--options', 'runtime', '--keychain', '/t/k.keychain-db', 'l.dylib']);
  assert.ok(codesignArgs({ ...base, target: 'taskdesk-net', kind: 'file' }).includes('--entitlements'));
  assert.equal(isLibrary('a/libffmpeg.dylib'), true);
  assert.equal(isLibrary('a/pty.node'), true);
  assert.equal(isLibrary('a/Contents/MacOS/Taskdesk'), false);
});

test('signatureProblems: a right signature and each way it can be wrong', () => {
  const good = [
    'Executable=/o/Taskdesk.app/Contents/MacOS/Taskdesk',
    'CodeDirectory v=20500 size=1234 flags=0x10000(runtime) hashes=28+7 location=embedded',
    'Authority=Developer ID Application: Example GmbH (ABCDE12345)',
    'Authority=Developer ID Certification Authority',
    'Authority=Apple Root CA',
    'Timestamp=8 Dec 2026 at 18:00:00',
  ].join('\n');
  assert.deepEqual(signatureProblems(good), []);
  assert.deepEqual(signatureProblems(good.replace('flags=0x10000(runtime)', 'flags=0x0(none)')), ['no hardened runtime']);
  assert.deepEqual(signatureProblems(good.replace(/^Timestamp=.*$/m, 'Signed Time=8 Dec 2026')), ['no secure timestamp']);
  assert.deepEqual(signatureProblems('CodeDirectory v=20400 flags=0x20002(adhoc,linker-signed)\nSignature=adhoc'), ['ad-hoc signature', 'not signed by a Developer ID Application certificate', 'no Developer ID intermediate in the chain', 'no secure timestamp', 'no hardened runtime']);
  assert.deepEqual(signatureProblems(good.replace('Developer ID Application', 'Apple Development')), ['not signed by a Developer ID Application certificate']);
  assert.deepEqual(signatureProblems(good.replace('flags=0x10000(runtime)', 'flags=0x12000(library-validation,runtime)')), []);
});

test('parseNotary: Accepted only', () => {
  assert.deepEqual(parseNotary('{"id":"abc-1","status":"Accepted","message":"Processing complete"}'), { id: 'abc-1', status: 'Accepted', ok: true });
  assert.deepEqual(parseNotary('Conducting pre-submission checks…\n{"id":"abc-2","status":"Invalid"}\n'), { id: 'abc-2', status: 'Invalid', ok: false });
  assert.equal(parseNotary('Error: HTTP status code: 401').ok, false);
  assert.deepEqual(notaryArgs({ file: 'a.zip', key: '/t/k.p8', keyId: 'K', issuer: 'I' }), ['notarytool', 'submit', 'a.zip', '--key', '/t/k.p8', '--key-id', 'K', '--issuer', 'I', '--wait', '--timeout', '1h', '--output-format', 'json']);
});

test('macFeed: Squirrel.Mac JSON feed with this release and its zip', () => {
  const url = `https://github.com/example/taskdesk/releases/download/desktop-v1.4.57/${ZIP_NAME}`;
  const feed = macFeed({ version: '1.4.57', url, date: new Date('2026-12-08T18:00:00Z') });
  assert.deepEqual(feed, { currentRelease: '1.4.57', releases: [{ version: '1.4.57', updateTo: { version: '1.4.57', pub_date: '2026-12-08T18:00:00.000Z', notes: '', name: '1.4.57', url } }] });
});

test('spctlAccepted: notarized Developer ID only', () => {
  assert.equal(spctlAccepted('/o/Taskdesk.app: accepted\nsource=Notarized Developer ID\norigin=Developer ID Application: Example'), true);
  assert.equal(spctlAccepted('/o/Taskdesk.app: accepted\nsource=Developer ID'), false);
  assert.equal(spctlAccepted('/o/Taskdesk.app: rejected\nsource=Unnotarized Developer ID'), false);
});

test('codeIn: finds Mach-O files and bundles, skips symlinks and other files', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'macsign-'));
  try {
    const app = path.join(dir, 'Taskdesk.app');
    const fw = path.join(app, 'Contents/Frameworks/E.framework/Versions/A');
    fs.mkdirSync(path.join(app, 'Contents/MacOS'), { recursive: true });
    fs.mkdirSync(fw, { recursive: true });
    fs.writeFileSync(path.join(app, 'Contents/MacOS/Taskdesk'), Buffer.from('cffaedfe00000000', 'hex'));
    fs.writeFileSync(path.join(fw, 'E'), Buffer.from('cafebabe00000002', 'hex'));
    fs.writeFileSync(path.join(app, 'Contents/Info.plist'), '<plist/>');
    fs.writeFileSync(path.join(app, 'Contents/MacOS/run.sh'), '#!/bin/sh\n');
    fs.symlinkSync('A', path.join(app, 'Contents/Frameworks/E.framework/Versions/Current'));
    fs.symlinkSync('Versions/Current/E', path.join(app, 'Contents/Frameworks/E.framework/E'));
    const found = codeIn(app).map((e) => `${e.kind}:${path.relative(app, e.path)}`).sort();
    assert.deepEqual(found, ['bundle:Contents/Frameworks/E.framework', 'file:Contents/Frameworks/E.framework/Versions/A/E', 'file:Contents/MacOS/Taskdesk']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
