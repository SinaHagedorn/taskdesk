#!/usr/bin/env node
// Code signing and notarization of the macOS desktop app (.github/workflows/desktop-release.yml, docs/RELEASING.md).
// Takes the unsigned Taskdesk.app of `scripts/build-desktop.mjs --mac` and makes what the release publishes:
//
//   node scripts/mac-sign.mjs --app <Taskdesk.app> --entitlements electron/entitlements.mac.plist --out <dir> \
//     --version X.Y.Z [--feed-base https://github.com/<repo>/releases/download/desktop-vX.Y.Z]
//
// 1. A temporary keychain with the Developer ID Application certificate (MAC_CSC_P12_B64: base64 of a .p12 with the
//    key, the certificate and Apple's Developer ID G2 intermediate; MAC_CSC_PASSWORD: its password, or MAC_CSC_P12: a
//    file). It is the only keychain codesign is pointed at, and it is deleted at the end (also on a failure).
// 2. codesign of every piece of code inside the app, deepest first (Mach-O files, then the bundles that hold them,
//    the app last): hardened runtime, the entitlements on executables and bundles, a secure timestamp.
// 3. Notarization of the app (zip, `xcrun notarytool submit --wait` with the App Store Connect API key: ASC_KEY_P8_B64,
//    ASC_KEY_ID, ASC_ISSUER_ID), then `xcrun stapler staple` on it.
// 4. Taskdesk.dmg (hdiutil, the stapled app and a link to /Applications), signed, notarized and stapled too.
// 5. Taskdesk-darwin-universal.zip (the stapled app, `ditto`) and RELEASES.json: the update of the installed app
//    (Electron's autoUpdater on macOS, Squirrel.Mac, `serverType: 'json'`) reads RELEASES.json of the release and
//    downloads the zip it names; Squirrel.Mac only installs a zip signed by the same Developer ID.
// 6. Checks: `codesign --verify --deep --strict`, every Mach-O file signed with the hardened runtime and a timestamp
//    by a Developer ID Application certificate, `spctl -a -t exec` (the app) and `-t open` (the dmg),
//    `xcrun stapler validate` (both). Any failure exits non-zero: nothing goes out unsigned or unnotarized.
//
// The pure parts (argument lists, parsers, the order, the feed) are exported and tested in scripts/mac-sign.test.mjs.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ZIP_NAME = 'Taskdesk-darwin-universal.zip';
export const DMG_NAME = 'Taskdesk.dmg';
export const FEED_NAME = 'RELEASES.json';

/** Where to read the signing certificate and the notarization key from; throws on anything missing. */
export function signConfig(env = process.env) {
  const missing = [];
  if (!env.MAC_CSC_P12_B64 && !env.MAC_CSC_P12) missing.push('MAC_CSC_P12_B64 (or MAC_CSC_P12)');
  if (env.MAC_CSC_PASSWORD === undefined || env.MAC_CSC_PASSWORD === '') missing.push('MAC_CSC_PASSWORD');
  for (const k of ['ASC_KEY_P8_B64', 'ASC_KEY_ID', 'ASC_ISSUER_ID']) if (!env[k]) missing.push(k);
  if (missing.length) throw new Error(`macOS signing needs ${missing.join(', ')} (docs/RELEASING.md): no unsigned app goes out.`);
  return {
    p12: env.MAC_CSC_P12 ? { file: env.MAC_CSC_P12 } : { b64: env.MAC_CSC_P12_B64 },
    password: env.MAC_CSC_PASSWORD,
    asc: { p8b64: env.ASC_KEY_P8_B64, keyId: env.ASC_KEY_ID, issuer: env.ASC_ISSUER_ID },
  };
}

/** The Developer ID Application identities of `security find-identity -v -p codesigning` as [{hash, name}]. */
export function parseIdentities(text) {
  const out = [];
  for (const line of text.split('\n')) {
    const m = line.match(/^\s*\d+\)\s+([0-9A-F]{40})\s+"(Developer ID Application: [^"]+)"/);
    if (m) out.push({ hash: m[1], name: m[2] });
  }
  return out;
}

/** Mach-O (thin or fat, 32/64-bit, either byte order) from the first four bytes. */
export function isMachO(head) {
  if (!head || head.length < 4) return false;
  const magic = head.readUInt32BE(0);
  return [0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe, 0xcafebabe, 0xcafebabf, 0xbebafeca].includes(magic);
}

const BUNDLE = /\.(app|framework|xpc|appex|bundle|plugin)$/;

/**
 * The order to sign in: [{path, kind: 'file' | 'bundle'}], deepest first, so every container is signed after what it
 * holds, and the app itself last. `entries`: [{path, kind}] relative or absolute, as found in the app.
 */
export function signOrder(entries, app) {
  const depth = (p) => p.split('/').length;
  const rest = entries.filter((e) => e.path !== app);
  // Deeper first; at the same depth files before bundles (a bundle's own executable sits deeper anyway).
  rest.sort((a, b) => depth(b.path) - depth(a.path) || (a.kind === b.kind ? a.path.localeCompare(b.path) : a.kind === 'file' ? -1 : 1));
  return [...rest, { path: app, kind: 'bundle' }];
}

/**
 * codesign's arguments for one item. Executables and bundles get the hardened runtime with the entitlements; plain
 * libraries (dylib, .so, .node) the hardened runtime without entitlements (entitlements only count for executables).
 */
export function codesignArgs({ identity, keychain, entitlements, target, kind, library = false }) {
  const args = ['--force', '--sign', identity, '--timestamp', '--options', 'runtime'];
  if (keychain) args.push('--keychain', keychain);
  if (entitlements && (kind === 'bundle' || !library)) args.push('--entitlements', entitlements);
  return [...args, target];
}

/** A plain library rather than an executable: by its name. */
export function isLibrary(file) {
  return /\.(dylib|so|node)$/.test(file) || /\.so\.\d/.test(file);
}

/**
 * What is wrong with one `codesign -dvv` answer (codesign writes it to stderr): no Developer ID Application authority,
 * no hardened runtime, no secure timestamp, or ad-hoc. [] when it is right.
 */
export function signatureProblems(text) {
  const problems = [];
  if (/Signature=adhoc/.test(text)) problems.push('ad-hoc signature');
  if (!/^Authority=Developer ID Application: /m.test(text)) problems.push('not signed by a Developer ID Application certificate');
  if (!/^Authority=Developer ID Certification Authority/m.test(text)) problems.push('no Developer ID intermediate in the chain');
  if (!/^Timestamp=/m.test(text)) problems.push('no secure timestamp');
  if (!/flags=0x[0-9a-f]*\((?:[^)]*,)?runtime(?:,[^)]*)?\)/.test(text)) problems.push('no hardened runtime');
  return problems;
}

/** `xcrun notarytool submit --output-format json` (or `info`): {id, status, ok}. */
export function parseNotary(text) {
  let j;
  try {
    j = JSON.parse(text.trim().split('\n').filter((l) => l.trim().startsWith('{')).pop() || text);
  } catch {
    return { id: '', status: 'unreadable', ok: false };
  }
  return { id: j.id || '', status: j.status || 'unknown', ok: j.status === 'Accepted' };
}

/** notarytool's arguments for a submission that waits for Apple's answer. */
export function notaryArgs({ file, key, keyId, issuer, timeout = '1h' }) {
  return ['notarytool', 'submit', file, '--key', key, '--key-id', keyId, '--issuer', issuer, '--wait', '--timeout', timeout, '--output-format', 'json'];
}

/** Squirrel.Mac's JSON feed (`serverType: 'json'`, RELEASES.json): the one version of this release and its zip. */
export function macFeed({ version, url, notes = '', date = new Date() }) {
  const update = { version, pub_date: date.toISOString(), notes, name: version, url };
  return { currentRelease: version, releases: [{ version, updateTo: update }] };
}

/** `spctl --assess` said the code is accepted and comes from a notarized Developer ID. */
export function spctlAccepted(text) {
  return /: accepted/.test(text) && /source=Notarized Developer ID/.test(text);
}

// ---- The runs (macOS only) ----------------------------------------------------------------------------------------

function run(cmd, args, { quiet = false, input } = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', input, maxBuffer: 64 * 1024 * 1024 });
  if (!quiet || r.status !== 0) {
    process.stdout.write(r.stdout || '');
    process.stderr.write(r.stderr || '');
  }
  if (r.status !== 0) throw new Error(`${cmd} ${args[0]} failed (exit ${r.status ?? r.signal}).`);
  return `${r.stdout || ''}${r.stderr || ''}`;
}

function sh(cmd, args) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return { status: r.status, out: `${r.stdout || ''}${r.stderr || ''}` };
}

/** Every Mach-O file and every code bundle inside `app` (symlinks skipped: a framework's Current points at a version). */
export function codeIn(app) {
  const out = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) {
        walk(p);
        if (BUNDLE.test(e.name)) out.push({ path: p, kind: 'bundle' });
      } else if (e.isFile()) {
        const fd = fs.openSync(p, 'r');
        const head = Buffer.alloc(4);
        const n = fs.readSync(fd, head, 0, 4, 0);
        fs.closeSync(fd);
        if (n === 4 && isMachO(head)) out.push({ path: p, kind: 'file' });
      }
    }
  };
  walk(app);
  return out;
}

/** A keychain of its own with the certificate; returns {keychain, identity, done()}. */
function makeKeychain(cfg, tmp) {
  const keychain = path.join(tmp, 'taskdesk-sign.keychain-db');
  const kcPass = crypto.randomBytes(24).toString('hex');
  const p12 = path.join(tmp, 'cert.p12');
  if (cfg.p12.file) fs.copyFileSync(cfg.p12.file, p12);
  else fs.writeFileSync(p12, Buffer.from(cfg.p12.b64, 'base64'), { mode: 0o600 });
  const before = sh('security', ['list-keychains', '-d', 'user']).out.split('\n').map((s) => s.trim().replace(/^"|"$/g, '')).filter(Boolean);
  run('security', ['create-keychain', '-p', kcPass, keychain], { quiet: true });
  const done = () => {
    spawnSync('security', ['list-keychains', '-d', 'user', '-s', ...before]);
    spawnSync('security', ['delete-keychain', keychain]);
  };
  try {
    run('security', ['set-keychain-settings', '-lut', '21600', keychain], { quiet: true });
    run('security', ['unlock-keychain', '-p', kcPass, keychain], { quiet: true });
    run('security', ['import', p12, '-k', keychain, '-f', 'pkcs12', '-P', cfg.password, '-T', '/usr/bin/codesign', '-T', '/usr/bin/security'], { quiet: true });
    run('security', ['set-key-partition-list', '-S', 'apple-tool:,apple:,codesign:', '-s', '-k', kcPass, keychain], { quiet: true });
    // codesign builds the chain from the search list: our keychain first, the system's roots after it.
    run('security', ['list-keychains', '-d', 'user', '-s', keychain, ...before], { quiet: true });
    fs.rmSync(p12, { force: true });
    const ids = parseIdentities(run('security', ['find-identity', '-v', '-p', 'codesigning', keychain], { quiet: true }));
    if (ids.length !== 1) throw new Error(`Expected one valid Developer ID Application identity in the certificate, found ${ids.length}.`);
    console.log(`Signing as ${ids[0].name.replace(/\(.*\)/, '').trim()} (${ids[0].hash.slice(0, 8)}…).`);
    return { keychain, identity: ids[0].hash, done };
  } catch (err) {
    done();
    throw err;
  }
}

function notarize(file, asc, tmp) {
  const key = path.join(tmp, 'asc.p8');
  if (!fs.existsSync(key)) fs.writeFileSync(key, Buffer.from(asc.p8b64, 'base64'), { mode: 0o600 });
  console.log(`Notarizing ${path.basename(file)} (waits for Apple)…`);
  const r = sh('xcrun', notaryArgs({ file, key, keyId: asc.keyId, issuer: asc.issuer }));
  const res = parseNotary(r.out);
  console.log(`Notarization of ${path.basename(file)}: ${res.status} (${res.id || 'no id'})`);
  if (!res.ok) {
    if (res.id) process.stdout.write(sh('xcrun', ['notarytool', 'log', res.id, '--key', key, '--key-id', asc.keyId, '--issuer', asc.issuer]).out);
    else process.stdout.write(r.out);
    throw new Error(`Apple did not accept ${path.basename(file)}: ${res.status}.`);
  }
}

/** Every Mach-O file and bundle of the app carries a right signature; throws with the list otherwise. */
function checkEverySignature(app) {
  const bad = [];
  for (const e of codeIn(app)) {
    const r = sh('codesign', ['-dvv', e.path]);
    const problems = r.status === 0 ? signatureProblems(r.out) : ['not signed'];
    if (problems.length) bad.push(`${path.relative(path.dirname(app), e.path)}: ${problems.join(', ')}`);
  }
  if (bad.length) throw new Error(`Unsigned or wrongly signed code in the app:\n  ${bad.join('\n  ')}`);
}

function main() {
  const args = process.argv.slice(2);
  const opt = (name) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : null;
  };
  if (process.platform !== 'darwin') throw new Error('mac-sign.mjs runs on macOS (codesign, notarytool, hdiutil).');
  const app = path.resolve(opt('--app') || '');
  const entitlements = path.resolve(opt('--entitlements') || 'electron/entitlements.mac.plist');
  const out = path.resolve(opt('--out') || 'dist-desktop/mac');
  const version = opt('--version');
  const feedBase = opt('--feed-base');
  if (!fs.existsSync(path.join(app, 'Contents', 'Info.plist'))) throw new Error(`--app ${app} is not an app bundle.`);
  if (!fs.existsSync(entitlements)) throw new Error(`--entitlements ${entitlements} is not there.`);
  if (!version) throw new Error('--version is required (the feed names it).');
  const cfg = signConfig();
  fs.mkdirSync(out, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'taskdesk-macsign-'));
  const kc = makeKeychain(cfg, tmp);
  try {
    // 2. Sign, deepest first.
    const order = signOrder(codeIn(app), app);
    console.log(`Signing ${order.length} pieces of code in ${path.basename(app)}…`);
    for (const e of order) {
      run('codesign', codesignArgs({ identity: kc.identity, keychain: kc.keychain, entitlements, target: e.path, kind: e.kind, library: e.kind === 'file' && isLibrary(e.path) }), { quiet: true });
    }
    run('codesign', ['--verify', '--deep', '--strict', '--verbose=2', app]);
    checkEverySignature(app);

    // 3. Notarize the app and staple its ticket.
    const appZip = path.join(tmp, 'notarize.zip');
    run('ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', app, appZip]);
    notarize(appZip, cfg.asc, tmp);
    run('xcrun', ['stapler', 'staple', app]);

    // 4. The dmg around the stapled app.
    const stage = path.join(tmp, 'dmg');
    fs.mkdirSync(stage);
    run('ditto', [app, path.join(stage, path.basename(app))]);
    fs.symlinkSync('/Applications', path.join(stage, 'Applications'));
    const dmg = path.join(out, DMG_NAME);
    fs.rmSync(dmg, { force: true });
    run('hdiutil', ['create', '-volname', 'Taskdesk', '-srcfolder', stage, '-fs', 'HFS+', '-format', 'UDZO', '-ov', dmg]);
    run('codesign', ['--force', '--sign', kc.identity, '--keychain', kc.keychain, '--timestamp', dmg]);
    notarize(dmg, cfg.asc, tmp);
    run('xcrun', ['stapler', 'staple', dmg]);

    // 5. The update zip and its feed.
    const zip = path.join(out, ZIP_NAME);
    fs.rmSync(zip, { force: true });
    run('ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', app, zip]);
    if (feedBase) fs.writeFileSync(path.join(out, FEED_NAME), `${JSON.stringify(macFeed({ version, url: `${feedBase.replace(/\/$/, '')}/${ZIP_NAME}` }), null, 2)}\n`);

    // 6. What a person's Mac checks.
    const exec = run('spctl', ['-a', '-t', 'exec', '-vv', app]);
    if (!spctlAccepted(exec)) throw new Error('Gatekeeper does not accept the app as notarized Developer ID code.');
    const open = run('spctl', ['-a', '-t', 'open', '--context', 'context:primary-signature', '-vv', dmg]);
    if (!spctlAccepted(open)) throw new Error('Gatekeeper does not accept the dmg as notarized Developer ID code.');
    run('xcrun', ['stapler', 'validate', app]);
    run('xcrun', ['stapler', 'validate', dmg]);
    console.log(`Signed, notarized and stapled: ${path.relative(process.cwd(), dmg)}, ${path.relative(process.cwd(), zip)}${feedBase ? `, ${FEED_NAME}` : ''}`);
  } finally {
    kc.done();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (err) {
    console.error(`::error::${err.message.split('\n')[0]}`);
    console.error(err.message);
    process.exit(1);
  }
}
