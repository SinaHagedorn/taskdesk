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

test('Taskdesk Cloud shows as coming soon: no click, no number key', () => {
  const page = html(createPage({ step: 'provider', providers: [{ id: 'hetzner', name: 'Hetzner Cloud', note: '', kind: 'create' }], soon: [{ id: 'taskdesk', name: 'Taskdesk Cloud', note: 'Coming soon' }], provider: 'hetzner' }));
  assert.ok(page.includes("'Coming soon', null, true"));
  assert.ok(page.includes('Taskdesk Cloud'));
});

test('one click per Create; Forget it asks twice; a failed hand-over shows its error, not done', () => {
  const page = html(createPage({ step: 'plan', providers: [], provider: 'hetzner' }));
  // The button turns off at the first click, before the action goes out.
  assert.ok(page.includes("$('create').onclick = () => { if ($('create').disabled) return; $('create').disabled = true; go('create'); }"));
  // Off while a Create runs, and while an earlier try elsewhere or a gone server waits for Forget it.
  assert.ok(page.includes("!!m.creating || !!(m.pending && (!m.pending.same || m.pending.blocked))"));
  assert.ok(page.includes("go('forget?sure=1')"));
  assert.ok(page.includes("$('pfsure').hidden = !m.confirmForget"));
  assert.ok(page.includes("m.step === 'failed' ? 'The server exists, its setup did not open'"));
});
