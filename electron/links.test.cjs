const test = require('node:test');
const assert = require('node:assert/strict');
const { externalAllowed } = require('./links.cjs');

test('only http, https and mailto links go to the system', () => {
  for (const ok of ['https://claude.ai/oauth/authorize?x=1', 'http://127.0.0.1:5270/', 'mailto:someone@example.com', 'HTTPS://EXAMPLE.COM']) assert.equal(externalAllowed(ok), true, ok);
  for (const no of ['file:///etc/passwd', 'smb://192.0.2.1/share', 'javascript:alert(1)', 'vscode://file/x', 'taskdesk://join?x', 'ms-msdt:/id', 'data:text/html,hi', 'not a url', '', null, undefined, 42]) assert.equal(externalAllowed(no), false, String(no));
});
