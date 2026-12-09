// The relays and the bug-report receiver moved to taskdesk.dev (08.12.2026): the clients' defaults name the new custom
// domains. Each relay Worker keeps its old linedesk.ai route until it goes on 2026-12-10 (Janik's call: two days, not the
// usual three months), so servers and apps from before the move still reach it until then.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const OLD_UNTIL = Date.parse('2026-12-09T23:59:59Z');

for (const [kind, defaults] of [
  ['push', ['server/pushrelay.ts']],
  ['setup', ['electron/setupclaim.cjs', 'scripts/server/setup-report.mjs']],
]) {
  test(`${kind} relay: defaults on taskdesk.dev, the Worker serves the new and (until ${new Date(OLD_UNTIL).toISOString().slice(0, 10)}) the old address`, () => {
    const host = `${kind}-relay.taskdesk.dev`;
    for (const f of defaults) {
      assert.match(read(f), new RegExp(`'https://${host.replace(/\./g, '\\.')}/api/taskdesk-${kind}/v1'`), f);
      assert.doesNotMatch(read(f), /linedesk\.ai/, f);
    }
    const toml = read(`${kind}-relay/wrangler.toml`);
    assert.match(toml, new RegExp(`pattern = "${host.replace(/\./g, '\\.')}", custom_domain = true`));
    if (Date.now() <= OLD_UNTIL) assert.match(toml, new RegExp(`pattern = "linedesk\\.ai/api/taskdesk-${kind}/\\*"`));
  });
}

test('bug reports: the default receiver is on taskdesk.dev', () => {
  const f = read('server/bugreport.ts');
  assert.match(f, /'https:\/\/reports\.taskdesk\.dev\/api\/taskdesk-reports'/);
  assert.doesNotMatch(f, /linedesk\.ai/);
});
