const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { nextDevice, preferredDevice, firstMic } = require('./micpick.cjs');

const dev = (deviceId, kind = 'audioinput', label = '') => ({ deviceId, kind, label });

test('skips the aliases, outputs and inputs already tried', () => {
  const all = [dev('default'), dev('communications'), dev('spk', 'audiooutput'), dev('usb'), dev('builtin')];
  assert.equal(nextDevice(all, ['usb']).deviceId, 'builtin');
  assert.equal(nextDevice(all, []).deviceId, 'usb');
});

test('nothing left to try', () => {
  assert.equal(nextDevice([dev('default'), dev('usb')], ['usb']), null);
  assert.equal(nextDevice([], []), null);
  assert.equal(nextDevice([dev('')], []), null);
});

test('AirPods as the default input: the built-in microphone instead', () => {
  const mac = [
    dev('default', 'audioinput', 'Default - AirPods Pro (Bluetooth)'),
    dev('air', 'audioinput', 'AirPods Pro (Bluetooth)'),
    dev('mbp', 'audioinput', 'MacBook Pro Microphone (Built-in)'),
    dev('spk', 'audiooutput', 'MacBook Pro Speakers (Built-in)'),
  ];
  assert.equal(preferredDevice(mac).deviceId, 'mbp');
  const win = [
    dev('default', 'audioinput', 'Default - Headset (WF-1000XM5 Hands-Free AG Audio)'),
    dev('communications', 'audioinput', 'Communications - Headset (WF-1000XM5 Hands-Free AG Audio)'),
    dev('bt', 'audioinput', 'Headset (WF-1000XM5 Hands-Free AG Audio)'),
    dev('arr', 'audioinput', 'Microphone Array (Realtek(R) Audio)'),
  ];
  assert.equal(preferredDevice(win).deviceId, 'arr');
});

test('no built-in one: any wired microphone; none: the default', () => {
  const desk = [dev('default', 'audioinput', 'Default - AirPods (Bluetooth)'), dev('air', 'audioinput', 'AirPods (Bluetooth)'), dev('usb', 'audioinput', 'Yeti Stereo Microphone')];
  assert.equal(preferredDevice(desk).deviceId, 'usb');
  assert.equal(preferredDevice([dev('default', 'audioinput', 'Default - AirPods (Bluetooth)'), dev('air', 'audioinput', 'AirPods (Bluetooth)')]), null);
});

test('a wired default, or no labels yet: the default stays', () => {
  const usb = [dev('default', 'audioinput', 'Default - Yeti Stereo Microphone'), dev('usb', 'audioinput', 'Yeti Stereo Microphone'), dev('mbp', 'audioinput', 'MacBook Pro Microphone')];
  assert.equal(preferredDevice(usb), null);
  assert.equal(preferredDevice([dev('default', 'audioinput', 'Default - USB Headset'), dev('mbp', 'audioinput', 'MacBook Pro Microphone')]), null);
  assert.equal(preferredDevice([dev('default'), dev('a'), dev('b')]), null);
  assert.equal(preferredDevice([]), null);
});

test('the menu lists the real inputs by name; a picked one is found by name', () => {
  const { inputLabels, chosenDevice } = require('./micpick.cjs');
  const mac = [
    dev('default', 'audioinput', 'Default - AirPods Pro (Bluetooth)'),
    dev('air', 'audioinput', 'AirPods Pro (Bluetooth)'),
    dev('mbp', 'audioinput', 'MacBook Pro Microphone (Built-in)'),
    dev('mbp2', 'audioinput', 'MacBook Pro Microphone (Built-in)'),
    dev('x', 'audioinput', ''),
    dev('spk', 'audiooutput', 'MacBook Pro Speakers (Built-in)'),
  ];
  assert.deepEqual(inputLabels(mac), ['AirPods Pro (Bluetooth)', 'MacBook Pro Microphone (Built-in)']);
  assert.equal(chosenDevice(mac, 'AirPods Pro (Bluetooth)').deviceId, 'air');
  assert.equal(chosenDevice(mac, 'Yeti Stereo Microphone'), null);
  assert.equal(chosenDevice(mac, ''), null);
  assert.equal(chosenDevice(mac, 'Default - AirPods Pro (Bluetooth)'), null);
});

// The same cases as web/mics.ts (Settings › Voice › Microphone).
for (const c of JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'web', 'mics.cases.json'), 'utf8'))) {
  test(`firstMic: ${c.name}`, () => {
    assert.equal(firstMic(c.order, c.devices.map(([deviceId, label]) => ({ deviceId, label, kind: 'audioinput' }))), c.want);
  });
}

test('micProblem sorts the microphone errors like web/voice.ts (#1180)', () => {
  const { micProblem } = require('./micpick.cjs');
  assert.equal(micProblem('NotFoundError'), 'none');
  assert.equal(micProblem('OverconstrainedError'), 'none');
  assert.equal(micProblem('NotAllowedError'), 'blocked');
  assert.equal(micProblem('NotReadableError'), 'busy');
  assert.equal(micProblem('Requested device not found'), 'other');
  assert.equal(micProblem(undefined), 'other');
});
