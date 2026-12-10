// Pairing requests that no longer wait: another computer that asked once and went offline is dropped after the grace,
// instead of staying in ⇧D's list until a new pairing (issue #879). One that is connected right now always stays.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-macpending-'));
process.env.TASKDESK_DATA = dir;
process.env.HOME = dir;
process.env.TASKDESK_MODE = 'server';
process.env.TASKDESK_MOBILE = '0';

const mc = await import('./macchannel.ts');

test('pendingStale: only a request whose computer is away and whose grace passed since its hello or its drop', () => {
  const now = 10_000_000;
  const long = now - 3600_000;
  const p = { id: 'n1', name: 'old-mac', at: now - mc.PENDING_GRACE_MS - 1 };
  assert.equal(mc.pendingStale(p, false, now, long), true);
  assert.equal(mc.pendingStale(p, true, now, long), false, 'connected now: it still waits');
  assert.equal(mc.pendingStale({ ...p, at: now - 30_000 }, false, now, long), false, 'asked a moment ago (it reconnects within a minute)');
  // Asked 10 min ago, its socket dropped 10 s ago: it still waits (the grace counts from the drop).
  assert.equal(mc.pendingStale({ ...p, at: now - 600_000 }, false, now, now - 10_000), false, 'a brief drop after a long wait');
  assert.equal(mc.pendingStale({ ...p, at: now - 600_000 }, false, now, now - mc.PENDING_GRACE_MS - 1), true, 'gone for longer than the grace');
});

test('an offline computer’s old pairing request is gone from the status and from the file; Allow cannot pick it', () => {
  const now = Date.now();
  // The service runs for an hour already (a request saved before a restart gets its grace from the start).
  mc._test.setStartedAt(now - 3600_000);
  const old = { id: 'nOld', name: 'other-mac', at: now - 3 * 3600_000 };
  const recent = { id: 'nNew', name: 'new-mac', at: now - 20_000 };
  fs.writeFileSync(path.join(dir, 'mac.json'), JSON.stringify({ multi: true, macs: {}, all: {}, primary: {}, pending: { '': old }, pendingAll: { '': { nOld: old, nNew: recent } }, quiet: {} }));
  const st = mc.macStatus(null);
  assert.deepEqual(st.pendingList.map((p) => p.id), ['nNew']);
  assert.equal(st.pending?.id, 'nNew');
  const saved = JSON.parse(fs.readFileSync(path.join(dir, 'mac.json'), 'utf8'));
  assert.deepEqual(Object.keys(saved.pendingAll['']), ['nNew']);
  assert.equal(saved.pending[''].id, 'nNew');

  // Only the stale one left: nothing waits any more, and Allow says so instead of pairing the offline computer.
  fs.writeFileSync(path.join(dir, 'mac.json'), JSON.stringify({ multi: true, macs: {}, all: {}, primary: {}, pending: { '': old }, pendingAll: { '': { nOld: old } }, quiet: {} }));
  assert.throws(() => mc.answerPairing(null, true), /No Mac waits/);
  assert.equal(mc.macStatus(null).pending, null);
  assert.deepEqual(mc.macStatus(null).macs, []);
});

const write = (pendingAll: Record<string, unknown>) =>
  fs.writeFileSync(path.join(dir, 'mac.json'), JSON.stringify({ multi: true, macs: {}, all: {}, primary: {}, pending: {}, pendingAll: { '': pendingAll }, quiet: {} }));

test('a computer that waited long and dropped its socket a moment ago still waits: Allow during the gap pairs it', () => {
  const now = Date.now();
  mc._test.setStartedAt(now - 3600_000);
  const waiting = { id: 'nWait', name: 'patient-mac', at: now - 10 * 60_000 };
  write({ nWait: waiting });
  // Its socket closed 5 s ago (what the close handler records); it reconnects within a minute.
  mc._test.pendingAway.set(':nWait', now - 5_000);
  assert.deepEqual(mc.macStatus(null).pendingList.map((p) => p.id), ['nWait'], 'still listed during the gap');
  mc.answerPairing(null, true);
  assert.deepEqual(mc.macStatus(null).macs.map((m) => m.id), ['nWait'], 'Allow paired it');
  assert.equal(mc._test.pendingAway.has(':nWait'), false);
  mc.unpair(null);
});

test('after a restart a saved request gets the grace from the service start; it goes once that passed', () => {
  const now = Date.now();
  const saved = { id: 'nSaved', name: 'restart-mac', at: now - 10 * 60_000 };
  write({ nSaved: saved });
  mc._test.pendingAway.clear();
  // The service just started: no socket yet (pendingConns is empty), but it still waits.
  mc._test.setStartedAt(now - 10_000);
  assert.deepEqual(mc.macStatus(null).pendingList.map((p) => p.id), ['nSaved'], 'kept right after the start');
  // The grace since the start passed without the computer coming back: it goes.
  mc._test.setStartedAt(now - mc.PENDING_GRACE_MS - 1000);
  assert.deepEqual(mc.macStatus(null).pendingList, []);
  assert.throws(() => mc.answerPairing(null, true), /No Mac waits/);
});
