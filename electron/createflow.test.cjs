// "Create my server": the flow behind the page with a fake provider (no network). The token must never show up in any
// model the page gets, and leaves memory on Back, Cancel and after the creation.
const test = require('node:test');
const assert = require('node:assert');
const cc = require('./cloudcreate.cjs');
const { createFlow } = require('./createflow.cjs');

// Made at run time, so the secret scan does not take a made-up token for a real one.
const TOKEN = ['dop', 'v1', 'fake' + 'x'.repeat(16) + 'SECRET'].join('_');

function fakeDO({ fail } = {}) {
  const calls = [];
  const http = async (method, path, body) => {
    calls.push({ method, path, body });
    if (fail && path.startsWith(fail.path)) throw fail.error;
    if (path.startsWith('/regions')) return { regions: [{ slug: 'nyc3', name: 'New York 3', available: true }, { slug: 'fra1', name: 'Frankfurt 1', available: true }] };
    if (path.startsWith('/sizes')) return { sizes: [{ slug: 's-4vcpu-8gb', vcpus: 4, memory: 8192, disk: 160, price_monthly: 48, regions: ['nyc3', 'fra1'], available: true }, { slug: 's-2vcpu-4gb', vcpus: 2, memory: 4096, disk: 80, price_monthly: 24, regions: ['fra1'], available: true }] };
    if (path === '/droplets') return { droplet: { id: 42 } };
    if (path === '/droplets/42') return { droplet: { status: 'new', networks: { v4: [{ type: 'public', ip_address: '192.0.2.7' }] } } };
    throw new Error(`no route ${method} ${path}`);
  };
  return { http, calls };
}

function setup(over = {}) {
  const models = [];
  const created = [];
  const prov = over.fake || fakeDO();
  const tokens = [];
  const flow = createFlow({
    emit: (m) => models.push(structuredClone(m)),
    makeToken: () => 'tdc1_CLAIM',
    userData: (claim, kind) => `${kind}:${claim}`,
    publicKeys: () => over.keys || [],
    tz: 'Europe/Berlin',
    http: (provider, token) => (tokens.push(token), prov.http),
    onCreated: (r) => created.push(r),
    wait: async () => {},
  });
  return { flow, models, created, prov, tokens, last: () => models.at(-1) };
}

const q = (s) => new URLSearchParams(s);

test('the whole way: provider, token, defaults, the exact price, create, hand-over', async () => {
  const { flow, models, created, prov, tokens, last } = setup();
  flow.start();
  assert.equal(last().step, 'provider');
  assert.equal(last().providers.length, 5);
  await flow.act('provider', q('id=digitalocean'));
  await flow.act('next');
  assert.equal(last().step, 'token');
  await flow.act('token', q(''), async () => `  ${TOKEN}\n`);
  assert.deepEqual(tokens, [TOKEN]);
  const plan = last();
  assert.equal(plan.step, 'plan');
  assert.equal(plan.region, 'fra1'); // nearest to Europe/Berlin
  assert.equal(plan.tier, 'rec');
  assert.equal(plan.price, '$48.00');
  assert.equal(plan.size, 's-4vcpu-8gb');
  assert.equal(plan.tokenMasked, 'dop_••••••••CRET');
  assert.deepEqual(plan.tiers.map((t) => [t.id, t.available, t.price]), [['small', true, '$24.00'], ['rec', true, '$48.00'], ['team', false, '']]);
  await flow.act('tier', q('id=small'));
  assert.equal(last().price, '$24.00');
  await flow.act('region', q('id=nyc3'));
  assert.equal(last().size, 's-4vcpu-8gb'); // no 2/4 in nyc3: the next bigger one
  await flow.act('tier', q('id=team'));
  assert.equal(last().price, ''); // no 8/16 at all
  await flow.act('create');
  assert.match(last().error, /not sold in this region/);
  await flow.act('tier', q('id=rec'));
  assert.ok(flow.hasToken());
  await flow.act('create');
  assert.equal(created.length, 1);
  assert.equal(created[0].claim, 'tdc1_CLAIM');
  assert.deepEqual({ ...created[0].server }, { provider: 'digitalocean', id: '42', name: 'taskdesk', ip: '192.0.2.7', consoleUrl: 'https://cloud.digitalocean.com/droplets/42', price: '$48.00', region: 'nyc3', size: 's-4vcpu-8gb' });
  assert.equal(prov.calls.find((c) => c.path === '/droplets').body.user_data, 'cloud:tdc1_CLAIM');
  assert.equal(flow.hasToken(), false);
  assert.equal(last().step, 'done');
  // The token is in no model the page ever got.
  assert.ok(!JSON.stringify(models).includes('SECRET'));
  assert.ok(!JSON.stringify(models).includes('0123456789'));
});

test('a refused token: plain words, the token dropped, the field asked again', async () => {
  const fake = fakeDO({ fail: { path: '/regions', error: cc.plainError('digitalocean', 401, { id: 'unauthorized', message: 'Unable to authenticate you' }) } });
  const { flow, last } = setup({ fake });
  flow.start();
  await flow.act('provider', q('id=digitalocean'));
  await flow.act('next');
  await flow.act('token', q(''), async () => TOKEN);
  assert.equal(last().step, 'token');
  assert.match(last().error, /did not accept this API token/);
  assert.equal(flow.hasToken(), false);
  await flow.act('token', q(''), async () => 'x');
  assert.match(last().error, /whole API token/);
});

test('a failed creation stays on the plan with the reason; Back and Cancel forget the token', async () => {
  const fake = fakeDO({ fail: { path: '/droplets', error: cc.plainError('digitalocean', 422, { id: 'unprocessable_entity', message: 'You have reached the droplet limit' }) } });
  const { flow, last, created } = setup({ fake });
  flow.start();
  await flow.act('provider', q('id=digitalocean'));
  await flow.act('next');
  await flow.act('token', q(''), async () => TOKEN);
  await flow.act('create');
  assert.equal(created.length, 0);
  assert.equal(last().step, 'plan');
  assert.match(last().error, /limit/);
  assert.ok(flow.hasToken());
  await flow.act('back');
  assert.equal(last().step, 'token');
  assert.equal(flow.hasToken(), false);
  await flow.act('back');
  assert.equal(last().step, 'provider');
  assert.equal(await flow.act('back'), 'leave');
  assert.equal(await flow.act('cancel'), 'leave');
});

test('the SSH key: offered when ~/.ssh has one, on by default, can be turned off', async () => {
  const pub = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl demo@example.com';
  const fake = fakeDO();
  const base = fake.http;
  fake.http = async (m, p, b) => (p === '/account/keys' ? { ssh_key: { id: 9 } } : base(m, p, b));
  const { flow, last } = setup({ fake, keys: [{ name: 'id_ed25519.pub', text: pub }] });
  flow.start();
  await flow.act('provider', q('id=digitalocean'));
  await flow.act('next');
  await flow.act('token', q(''), async () => TOKEN);
  assert.equal(last().sshKey.file, 'id_ed25519.pub');
  assert.equal(last().useKey, true);
  await flow.act('key', q('on=0'));
  assert.equal(last().useKey, false);
  await flow.act('create');
  assert.equal(fake.calls.find((c) => c.path === '/droplets')?.body?.ssh_keys, undefined);
});

test('Hostinger: no VPS waiting shows the way to buy one; a waiting VPS gets the script, never a purchase', async () => {
  let vms = [];
  const calls = [];
  const fake = {
    http: async (method, path, body) => {
      calls.push({ method, path, body });
      if (path === '/api/vps/v1/virtual-machines' && method === 'GET') return vms;
      if (path === '/api/vps/v1/templates') return [{ id: 7, name: 'Ubuntu 24.04 LTS' }];
      if (path === '/api/vps/v1/post-install-scripts') return { id: 3 };
      if (path.endsWith('/setup')) return { id: 1 };
      if (method === 'DELETE') return {};
      throw new Error(`no route ${path}`);
    },
  };
  const { flow, last, created } = setup({ fake });
  flow.start();
  await flow.act('provider', q('id=hostinger'));
  await flow.act('next');
  await flow.act('token', q(''), async () => 'hostinger-token-123456');
  assert.equal(last().step, 'plan');
  assert.deepEqual(last().vps, []);
  assert.equal(last().buyUrl, 'https://www.hostinger.com/vps-hosting');
  vms = [{ id: 1, hostname: 'srv1.example.com', state: 'initial', plan: 'KVM 2', cpus: 2, memory: 8192, disk: 102400, data_center_id: 9, ipv4: [{ address: '192.0.2.9' }] }];
  await flow.act('reload');
  assert.equal(last().vpsId, '1');
  await flow.act('create');
  assert.equal(created[0].server.ip, '192.0.2.9');
  assert.equal(calls.find((c) => c.path === '/api/vps/v1/post-install-scripts').body.content, 'bash:tdc1_CLAIM');
  assert.equal(calls.find((c) => c.path.endsWith('/setup')).body.data_center_id, 9);
  assert.ok(!calls.some((c) => c.method === 'POST' && c.path === '/api/vps/v1/virtual-machines'));
  await created[0].dropScript();
  assert.ok(calls.some((c) => c.method === 'DELETE' && c.path === '/api/vps/v1/post-install-scripts/3'));
});

test('a preset from the app: the provider opens at its token step, the size is picked ahead, junk is dropped', async () => {
  const { presetOf } = require('./createflow.cjs');
  assert.deepEqual(presetOf({ provider: 'digitalocean', size: 'small' }), { provider: 'digitalocean', size: 'small' });
  assert.deepEqual(presetOf({ provider: 'aws', size: 'huge' }), {});
  assert.deepEqual(presetOf({ provider: '__proto__', size: 'toString' }), {});
  assert.deepEqual(presetOf(null), {});
  const { flow, last } = setup();
  flow.start({ provider: 'digitalocean', size: 'small' });
  assert.equal(last().step, 'token');
  assert.equal(last().provider, 'digitalocean');
  await flow.act('token', q(''), async () => TOKEN);
  assert.equal(last().tier, 'small');
  assert.equal(last().size, 's-2vcpu-4gb');
  await flow.act('back');
  await flow.act('back');
  assert.equal(last().step, 'provider');
  flow.leave();
  flow.start();
  assert.equal(last().step, 'provider');
  assert.equal(last().soon[0].name, 'Taskdesk hosting');
});
