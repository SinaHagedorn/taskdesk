// "Create my server" page: its actions, and that nothing from a provider can break out of its model.
const test = require('node:test');
const assert = require('node:assert');
const vm = require('node:vm');
const { createPage, parseAction, readTokenScript, ACTION } = require('./createpage.cjs');

const html = (url) => decodeURIComponent(url.replace(/^data:text\/html;charset=utf-8,/, ''));

test('actions: only taskdesk-create:// addresses', () => {
  const a = parseAction(`${ACTION}region?id=fsn1`);
  assert.equal(a.action, 'region');
  assert.equal(a.params.get('id'), 'fsn1');
  assert.equal(parseAction(`${ACTION}token`).action, 'token');
  assert.equal(parseAction('https://example.com/'), null);
  assert.equal(parseAction('taskdesk-setup://new'), null);
});

test('a provider’s text cannot end the page’s script', () => {
  const page = html(createPage({ step: 'plan', providers: [], provider: 'hetzner', error: '</script><script>alert(1)</script>' }));
  assert.equal(page.split('</script>').length, 2); // only the page's own closing tag
  assert.ok(page.includes('\\u003c/script>'));
});

test('the token is read from the field and the field emptied, never through an address', () => {
  const el = { value: 'secret-token' };
  const got = vm.runInNewContext(readTokenScript, { document: { getElementById: (id) => (id === 'tok' ? el : null) } });
  assert.equal(got, 'secret-token');
  assert.equal(el.value, '');
  const page = html(createPage({ step: 'token', providers: [], provider: 'hetzner' }));
  assert.ok(page.includes("go('token')"));
  assert.ok(!/go\('token\?/.test(page));
});

test('Taskdesk hosting shows as coming soon: no click, no number key', () => {
  const page = html(createPage({ step: 'provider', providers: [{ id: 'hetzner', name: 'Hetzner Cloud', note: '', kind: 'create' }], soon: [{ id: 'taskdesk', name: 'Taskdesk hosting', note: 'Coming soon' }], provider: 'hetzner' }));
  assert.ok(page.includes("'Coming soon', null, true"));
  assert.ok(page.includes('Taskdesk hosting'));
});
