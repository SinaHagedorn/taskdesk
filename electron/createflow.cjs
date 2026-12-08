// "Create my server": the flow behind the page (createpage.cjs), no Electron. main.cjs gives it the page's actions and
// draws every model it emits; this file keeps the provider token in memory only (never in the model, a file or a log),
// asks the provider (cloudcreate.cjs) and, once the machine exists, hands over to the setup watcher (onCreated).
// Tested in createflow.test.cjs with a fake provider.
'use strict';

const cc = require('./cloudcreate.cjs');

/** One line per provider on the picker: what it does here, and what to know first. */
const NOTES = {
  hetzner: 'Germany, Finland, the US and Singapore. Prices in euros.',
  digitalocean: 'North America, Europe, Asia and Australia.',
  vultr: 'Worldwide. Its API key works only from IP addresses you allow.',
  linode: 'North America, Europe, Asia and South America.',
  hostinger: 'Sets up a VPS you already bought. Buying stays in hPanel.',
};

/** Shown on the picker but not pickable yet. TODO: Taskdesk hosting (a server Taskdesk runs for you, a future plan):
 *  once it exists it becomes a provider of its own in cloudcreate.cjs and leaves this list. */
const SOON = [{ id: 'taskdesk', name: 'Taskdesk hosting', note: 'Coming soon: a server Taskdesk runs for you, no cloud account needed.' }];

/** A preset from the app (`openCreateServer`, POST /api/setup/create-server): a known provider and a size tier
 *  ('small' | 'rec' | 'team'), else nothing. Anything else is dropped, never shown. */
function presetOf(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  if (typeof r.provider === 'string' && Object.prototype.hasOwnProperty.call(cc.PROVIDERS, r.provider)) out.provider = r.provider;
  if (typeof r.size === 'string' && cc.TIERS.some((t) => t.id === r.size)) out.size = r.size;
  return out;
}

/**
 * deps: {emit(model), makeToken(), userData(claim, kind), publicKeys() → [{name,text}], tz, fetchImpl?, http?
 * (provider, token) → http (tests), onCreated({claim, server}), wait?}
 */
function createFlow(deps) {
  const makeHttp = deps.http || ((provider, token) => cc.makeHttp(provider, token, { fetchImpl: deps.fetchImpl }));
  let secret = ''; // the provider token: memory only, dropped on leave() and after the creation
  let http = null;
  let catalog = null;
  let vpsRaw = []; // Hostinger: the VPS waiting for setup, with their data center (the page shows less)
  let gen = 0; // a newer action wins over an older answer
  let preset = {}; // presetOf(): the size picked for the person ahead (they can still change it)
  let m = base();

  function base() {
    return {
      step: 'provider',
      providers: cc.ORDER.map((id) => ({ id, name: cc.PROVIDERS[id].name, note: NOTES[id], kind: cc.PROVIDERS[id].kind })),
      soon: SOON,
      provider: cc.ORDER[0],
      error: '',
      busy: '',
    };
  }
  const emit = () => deps.emit(view());
  const set = (patch) => {
    m = { ...m, ...patch };
    emit();
  };
  const p = () => cc.PROVIDERS[m.provider];

  /** The model the page draws (no token: only its masked form). */
  function view() {
    const prov = p();
    const out = { ...m, providerName: prov.name, kind: prov.kind, tokenUrl: prov.tokenUrl, tokenHelp: prov.tokenHelp, buyUrl: prov.buyUrl || '' };
    if (m.step === 'plan' && catalog) {
      out.regions = catalog.regions.map((r) => ({ id: r.id, label: r.label }));
      out.tiers = cc.tiersIn(catalog.sizes, m.region).map((t) => ({ id: t.id, label: t.label, note: t.note, available: !!t.size, price: t.price == null ? '' : cc.formatPrice(t.price, catalog.currency), size: t.size ? t.size.id : '' }));
      const tier = out.tiers.find((t) => t.id === m.tier);
      out.price = tier && tier.available ? tier.price : '';
      out.size = tier && tier.available ? tier.size : '';
    }
    return out;
  }

  function sshKey() {
    try {
      return cc.pickPublicKey(deps.publicKeys ? deps.publicKeys() : []);
    } catch {
      return null;
    }
  }

  async function useToken(token) {
    const t = String(token || '').trim();
    if (t.length < 8) return set({ error: 'Paste the whole API token.' });
    const my = ++gen;
    secret = t;
    http = makeHttp(m.provider, secret);
    set({ tokenMasked: cc.maskToken(t), busy: `Reading your ${p().name} account…`, error: '' });
    try {
      const key = sshKey();
      if (p().kind === 'setup') {
        const vps = await p().waiting(http);
        if (my !== gen) return;
        vpsRaw = vps;
        return set({ step: 'plan', busy: '', vps: vps.map((v) => ({ id: v.id, hostname: v.hostname, plan: v.plan, spec: `${v.vcpus} vCPU · ${v.memGb} GB · ${v.diskGb} GB disk`, ip: v.ip })), vpsId: vps[0]?.id || '', sshKey: key ? { file: key.file, md5: key.md5 } : null, useKey: !!key });
      }
      catalog = await p().catalog(http);
      if (my !== gen) return;
      if (!catalog.regions.length) throw new cc.ProviderError('stock', `${p().name} offers no region with a fitting size to this account right now.`);
      const region = cc.pickRegion(catalog.regions, catalog.sizes, deps.tz);
      const want = preset.size && cc.pickSize(catalog.sizes, region, preset.size) ? preset.size : '';
      const tier = want || (cc.pickSize(catalog.sizes, region, 'rec') ? 'rec' : 'small');
      set({ step: 'plan', busy: '', region, tier, sshKey: key ? { file: key.file, md5: key.md5 } : null, useKey: !!key });
    } catch (err) {
      if (my !== gen) return;
      secret = '';
      http = null;
      set({ busy: '', error: err?.message || String(err), tokenMasked: '' });
    }
  }

  async function create() {
    if (m.busy || m.step !== 'plan') return;
    const v = view();
    let vps = null;
    if (p().kind === 'setup') {
      vps = vpsRaw.find((x) => x.id === m.vpsId);
      if (!vps) return set({ error: 'Pick the VPS to set up.' });
    } else if (!v.size) {
      return set({ error: 'This size is not sold in this region. Pick another one.' });
    }
    const my = ++gen;
    const claim = await deps.makeToken();
    const key = m.useKey ? sshKey() : null;
    set({ step: 'creating', busy: 'Starting', progress: [], error: '' });
    try {
      const server = await cc.createServer({
        provider: m.provider,
        http,
        region: m.region,
        size: v.size,
        vps,
        // Hostinger runs a post-install script (a shell script); the others take cloud-config.
        userData: deps.userData(claim, p().kind === 'setup' ? 'bash' : 'cloud'),
        key,
        onStep: (s) => my === gen && set({ busy: s, progress: [...new Set([...(m.progress || []), s])] }),
        wait: deps.wait,
      });
      if (my !== gen) return;
      const keepHttp = http; // Hostinger: the script with the setup token goes once the server reported (dropScript)
      const keepProvider = m.provider;
      secret = '';
      http = null;
      set({ step: 'done', busy: '' });
      deps.onCreated({ claim, server: { ...server, price: v.price || '', region: m.region || '', size: v.size || '' }, dropScript: server.scriptId ? () => cc.PROVIDERS[keepProvider].dropScript(keepHttp, server.scriptId) : null });
    } catch (err) {
      if (my !== gen) return;
      set({ step: 'plan', busy: '', error: err?.message || String(err) });
    }
  }


  function back() {
    gen++;
    if (m.step === 'plan' || m.step === 'token') {
      secret = '';
      http = null;
      catalog = null;
      return set({ step: m.step === 'plan' ? 'token' : 'provider', error: '', busy: '', tokenMasked: '' });
    }
    return 'leave';
  }

  return {
    view,
    /** Opens the picker; with a preset provider (presetOf) it goes straight to its token step (Back returns to the list). */
    start(raw) {
      preset = presetOf(raw);
      m = base();
      if (preset.provider) m = { ...m, provider: preset.provider, step: 'token', tokenMasked: '' };
      emit();
    },
    /** One action of the page; 'leave' when the person leaves the flow (main.cjs goes back). */
    async act(action, params = new URLSearchParams(), readToken = async () => '') {
      if (action === 'provider') {
        const id = params.get('id');
        if (!cc.PROVIDERS[id]) return;
        if (m.step !== 'provider') return;
        return set({ provider: id, error: '' });
      }
      if (action === 'next' && m.step === 'provider') return set({ step: 'token', error: '', tokenMasked: '' });
      if (action === 'token' && m.step === 'token') return useToken(await readToken());
      if (action === 'region' && m.step === 'plan' && catalog && catalog.regions.some((r) => r.id === params.get('id'))) return set({ region: params.get('id'), error: '' });
      if (action === 'tier' && m.step === 'plan' && cc.TIERS.some((t) => t.id === params.get('id'))) return set({ tier: params.get('id'), error: '' });
      if (action === 'vps' && m.step === 'plan' && (m.vps || []).some((v) => v.id === params.get('id'))) return set({ vpsId: params.get('id'), error: '' });
      if (action === 'key' && m.step === 'plan' && m.sshKey) return set({ useKey: params.get('on') === '1' });
      if (action === 'reload' && m.step === 'plan' && p().kind === 'setup' && secret) return useToken(secret);
      if (action === 'create') return create();
      if (action === 'back') return back();
      if (action === 'cancel') {
        gen++;
        secret = '';
        http = null;
        catalog = null;
        return 'leave';
      }
    },
    /** Drop everything (the window closed, or the person left the flow). */
    leave() {
      gen++;
      secret = '';
      http = null;
      catalog = null;
      vpsRaw = [];
      preset = {};
      m = base();
    },
    hasToken: () => Boolean(secret),
  };
}

module.exports = { createFlow, NOTES, SOON, presetOf };
