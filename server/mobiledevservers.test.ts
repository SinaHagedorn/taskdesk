// The phone's allowlist (mobile.ts `allowed`): the Previews list's dev servers. The list and Start, Restart and Stop
// pass; their logs and every other dev server path stay on the computer. Who may run them is the route's own check
// (routes/devservers.ts: `can(…, 'terminal')`, the task's owner).
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { allowed } = await import('./mobile.ts');
const ok = (method: string, path: string) => allowed(method, path.split('/').filter(Boolean));

test('the phone may list a task\'s dev servers and start, restart or stop one', () => {
  assert.equal(ok('GET', '/api/tasks/t1/devservers'), true);
  assert.equal(ok('POST', '/api/tasks/t1/devservers/web/start'), true);
  assert.equal(ok('POST', '/api/tasks/t1/devservers/web/restart'), true);
  assert.equal(ok('POST', '/api/tasks/t1/devservers/my%20app/stop'), true);
});

test('the rest of the dev servers API stays off the phone', () => {
  for (const [m, p] of [
    ['GET', '/api/tasks/t1/devservers/web/logs'],
    ['POST', '/api/tasks/t1/devservers/web/logs'],
    ['GET', '/api/tasks/t1/devservers/web/start'],
    ['DELETE', '/api/tasks/t1/devservers/web/stop'],
    ['POST', '/api/tasks/t1/devservers'],
    ['DELETE', '/api/tasks/t1/devservers'],
    ['GET', '/api/tasks/t1/devservers/web'],
    ['POST', '/api/tasks/t1/devservers/web'],
    ['POST', '/api/tasks/t1/devservers/web/kill'],
    ['POST', '/api/tasks/t1/devservers/web/start/x'],
    ['GET', '/api/tasks/t1/devservers/web/start/x'],
    ['GET', '/api/devservers'],
    // As the listener reads it (new URL resolves dot segments first): traversal ends on another path.
    ['POST', new URL('http://x/api/tasks/t1/devservers/%2e%2e/start').pathname],
    ['POST', new URL('http://x/api/tasks/t1/devservers/../../x').pathname],
  ] as const) assert.equal(ok(m, p), false, `${m} ${p}`);
});
