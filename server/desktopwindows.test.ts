import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { CREATE_PROVIDERS, CREATE_SIZES, createServerPreset, desktopOpen, dropWindow, noteWindow } from './desktopwindows.ts';

const require = createRequire(import.meta.url);

test('only desktop app windows count, per person, until they close', () => {
  const browser = {};
  const app = {};
  noteWindow(browser, 'ana', 'Mozilla/5.0 Chrome/140');
  assert.equal(desktopOpen('ana'), false);
  noteWindow(app, 'ana', 'Mozilla/5.0 Taskdesk/1.0 Chrome/140 Electron/39.0.0 Safari/537.36');
  assert.equal(desktopOpen('ana'), true);
  assert.equal(desktopOpen('ben'), false);
  dropWindow(app);
  assert.equal(desktopOpen('ana'), false);
});

test('the preset keeps only known providers and sizes, the same as the desktop app', () => {
  assert.deepEqual(createServerPreset({ provider: 'hetzner', size: 'rec' }), { provider: 'hetzner', size: 'rec' });
  assert.deepEqual(createServerPreset({ provider: 'taskdesk', size: 'xl' }), {});
  assert.deepEqual(createServerPreset({ provider: 1, size: null }), {});
  const cc = require('../electron/cloudcreate.cjs');
  assert.deepEqual([...CREATE_PROVIDERS], cc.ORDER);
  assert.deepEqual([...CREATE_SIZES], cc.TIERS.map((t: { id: string }) => t.id));
});
