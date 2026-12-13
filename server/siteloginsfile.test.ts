// site-logins.json (sitelogins.ts load): only a missing file starts empty. A file that does not read, or that is not
// an object, is kept next to it byte for byte; the next save (here another person's pairing) writes a new file and
// never over the old one. Each case runs in a process of its own, because the module keeps the file in memory.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

/** Starts with `before` as site-logins.json (null: no file), pairs bob, and returns the data folder's files. */
function pairBob(before: string | null): { files: Record<string, string>; stderr: string } {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'td-logins-file-'));
  const secrets = fs.mkdtempSync(path.join(os.tmpdir(), 'td-logins-file-secrets-'));
  if (before !== null) fs.writeFileSync(path.join(data, 'site-logins.json'), before, { mode: 0o600 });
  const code = `const s = await import('./sitelogins.ts'); s.notePairing('bob', { phoneKey: 'k', loginsKey: null, host: 'Mac' });`;
  const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('TASKDESK_')));
  const r = spawnSync(process.execPath, ['--no-warnings', '--input-type=module', '-e', code], {
    cwd: here,
    env: { ...clean, TASKDESK_DATA: data, TASKDESK_SECRETS_DIR: secrets } as NodeJS.ProcessEnv,
    encoding: 'utf8',
  });
  assert.equal(r.status, 0, r.stderr);
  const names = fs.readdirSync(data).filter((f) => f.startsWith('site-logins.json'));
  const files = Object.fromEntries(names.map((f) => [f, fs.readFileSync(path.join(data, f), 'utf8')]));
  fs.rmSync(data, { recursive: true, force: true });
  fs.rmSync(secrets, { recursive: true, force: true });
  return { files, stderr: r.stderr };
}

const brokenOf = (files: Record<string, string>) => Object.keys(files).filter((f) => /^site-logins\.json\.broken-\d+$/.test(f));

test('a site-logins.json that does not read is kept, not written over by the next save', () => {
  // alice's vault, cut off in the middle (a hand edit, a power loss): it does not parse.
  const cut = '{"people":{"alice":{"vaults":[{"slug":"family","name":"Family","account":"alice@example.com"';
  const { files, stderr } = pairBob(cut);
  const broken = brokenOf(files);
  assert.equal(broken.length, 1, Object.keys(files).join(', '));
  assert.equal(files[broken[0]], cut, 'the old file is kept byte for byte');
  const now = JSON.parse(files['site-logins.json']);
  assert.deepEqual(Object.keys(now.people), ['bob'], 'the new file holds the new save');
  assert.match(stderr, /\[site-logins\] site-logins\.json did not read \(SyntaxError\); kept as site-logins\.json\.broken-\d+/);
  // The log names the kind of error only, never the file's content.
  assert.doesNotMatch(stderr, /alice|family/i);
});

test('a site-logins.json that parses but is not an object is kept too', () => {
  for (const before of ['null', '[]', '"abc"', '42']) {
    const { files, stderr } = pairBob(before);
    const broken = brokenOf(files);
    assert.equal(broken.length, 1, `${before}: ${Object.keys(files).join(', ')}`);
    assert.equal(files[broken[0]], before);
    assert.deepEqual(Object.keys(JSON.parse(files['site-logins.json']).people), ['bob'], before);
    assert.match(stderr, /did not read \(is not an object\)/, before);
  }
});

test('a site-logins.json that cannot be read stays where it is, and the next call reads it again', () => {
  // A read error may pass (EMFILE, EIO, a lock on Windows): nothing is set aside and nothing is kept in memory.
  // Here a folder in the file's place makes the read fail (EISDIR); once a good file is there, the next call works.
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'td-logins-file-'));
  const secrets = fs.mkdtempSync(path.join(os.tmpdir(), 'td-logins-file-secrets-'));
  const file = path.join(data, 'site-logins.json');
  fs.mkdirSync(file);
  const good = JSON.stringify({ people: { alice: { vaults: [{ slug: 'family', name: 'Family' }] } }, grants: [] });
  const code = `
    import fs from 'node:fs';
    const s = await import('./sitelogins.ts');
    const file = ${JSON.stringify(file)};
    try { s.notePairing('bob', { phoneKey: 'k', loginsKey: null, host: 'Mac' }); console.log('first: saved'); }
    catch (e) { console.log('first: ' + e.message); }
    console.log('still a folder: ' + fs.statSync(file).isDirectory());
    fs.rmdirSync(file);
    fs.writeFileSync(file, ${JSON.stringify(good)}, { mode: 0o600 });
    s.notePairing('bob', { phoneKey: 'k', loginsKey: null, host: 'Mac' });
    console.log('people: ' + Object.keys(JSON.parse(fs.readFileSync(file, 'utf8')).people).sort().join(','));`;
  const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('TASKDESK_')));
  const r = spawnSync(process.execPath, ['--no-warnings', '--input-type=module', '-e', code], {
    cwd: here,
    env: { ...clean, TASKDESK_DATA: data, TASKDESK_SECRETS_DIR: secrets } as NodeJS.ProcessEnv,
    encoding: 'utf8',
  });
  const names = fs.readdirSync(data);
  fs.rmSync(data, { recursive: true, force: true });
  fs.rmSync(secrets, { recursive: true, force: true });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /first: site-logins\.json could not be read \(EISDIR\); nothing was changed, the next call tries again/);
  assert.match(r.stdout, /still a folder: true/);
  assert.match(r.stdout, /people: alice,bob/, 'the next call read the file and kept alice');
  assert.deepEqual(names.filter((f) => f.includes('.broken-')), [], 'nothing is set aside for a read error');
  assert.doesNotMatch(r.stderr, /\[site-logins\]/);
});

test('a site-logins.json that cannot be read does not stop the service: not at start, not in the timer', () => {
  // load() throws for an unreadable file; the callers that run outside a request must not let that out:
  // closeAtStart (taskapprovals.ts, called in server.listen's callback at start) and the 30 s sweep timer.
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'td-logins-file-'));
  const secrets = fs.mkdtempSync(path.join(os.tmpdir(), 'td-logins-file-secrets-'));
  const file = path.join(data, 'site-logins.json');
  fs.mkdirSync(file);
  const code = `
    const s = await import('./sitelogins.ts');
    const a = await import('./taskapprovals.ts');
    try { s.openLoginTaskIds(); console.log('load: no throw'); } catch (e) { console.log('load: threw'); }
    try { console.log('closeAtStart: ' + a.closeAtStart()); } catch (e) { console.log('closeAtStart threw: ' + e.message); }
    try { s.sweepTick(); console.log('sweepTick: ok'); } catch (e) { console.log('sweepTick threw: ' + e.message); }`;
  const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('TASKDESK_')));
  const r = spawnSync(process.execPath, ['--no-warnings', '--input-type=module', '-e', code], {
    cwd: here,
    env: { ...clean, TASKDESK_DATA: data, TASKDESK_SECRETS_DIR: secrets } as NodeJS.ProcessEnv,
    encoding: 'utf8',
  });
  const stillFolder = fs.statSync(file).isDirectory();
  fs.rmSync(data, { recursive: true, force: true });
  fs.rmSync(secrets, { recursive: true, force: true });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /load: threw/, 'the case under test: load() throws for this file');
  assert.match(r.stdout, /closeAtStart: 0/, 'closeAtStart counts the store as none and does not throw');
  assert.match(r.stdout, /sweepTick: ok/, 'the timer callback does not throw');
  assert.match(r.stderr, /\[site-logins\] sweep skipped: site-logins\.json could not be read \(EISDIR\)/);
  assert.ok(stillFolder, 'nothing was moved or written');
});

test('no site-logins.json is a first start: nothing is set aside', () => {
  const { files, stderr } = pairBob(null);
  assert.deepEqual(brokenOf(files), []);
  assert.deepEqual(Object.keys(JSON.parse(files['site-logins.json']).people), ['bob']);
  assert.doesNotMatch(stderr, /site-logins/);
});

test('a site-logins.json that reads keeps every person when another one pairs', () => {
  const before = JSON.stringify({ people: { alice: { vaults: [{ slug: 'family', name: 'Family' }] } }, grants: [] });
  const { files } = pairBob(before);
  assert.deepEqual(brokenOf(files), []);
  const now = JSON.parse(files['site-logins.json']);
  assert.deepEqual(Object.keys(now.people).sort(), ['alice', 'bob']);
  assert.equal(now.people.alice.vaults[0].slug, 'family');
});
