// The servers "Create my server" made and this computer did not join yet: a file of its own, 600, no tokens.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createdList, memoryList } = require('./createdlist.cjs');

test('add, update, remove; one entry per server; junk and token-looking fields dropped', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'td-created-')), 'created-servers.json');
  for (const list of [createdList(file), memoryList()]) {
    list.add({ provider: 'hetzner', id: 5, name: 'taskdesk', consoleUrl: 'https://console.hetzner.com/projects', at: 1, token: 'secret', claim: 'tdc1_x' });
    list.add({ provider: 'hetzner', id: '5', ip: '192.0.2.5', at: 9 });
    list.add({ provider: '', id: 1 });
    list.add({ provider: 'vultr', id: 'v', consoleUrl: 'javascript:alert(1)' });
    assert.deepEqual(list.read(), [
      { provider: 'hetzner', id: '5', name: 'taskdesk', consoleUrl: 'https://console.hetzner.com/projects', at: 1, ip: '192.0.2.5' },
      { provider: 'vultr', id: 'v' },
    ]);
    list.update('hetzner', '5', { scriptId: 3, scriptDropped: true });
    assert.equal(list.read()[0].scriptId, '3');
    list.remove('vultr', 'v');
    list.remove('hetzner', 5);
    assert.deepEqual(list.read(), []);
  }
  assert.equal(fs.existsSync(file), false);
  createdList(file).add({ provider: 'linode', id: 1 });
  assert.equal((fs.statSync(file).mode & 0o777).toString(8), '600');
});
