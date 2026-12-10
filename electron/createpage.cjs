// The desktop app's "Create my server" page (docs/deploy.md, "Create it from the desktop app"): a data: page like the
// setup page (setuppage.cjs) that main.cjs updates through window.tdCreate(model) without a reload. Its buttons navigate
// to taskdesk-create://<action>, which main.cjs catches (only from the app's own data: pages) and hands to createflow.cjs.
// The API token is never put into an address: on Continue the page navigates to taskdesk-create://token, and main.cjs
// reads the field's value itself (readTokenScript) and empties it. The model holds only its masked form.
// Picker design: a numbered list (version A of three mocks, see the PR); keyboard first: 1–5, ↑ ↓, ↵, Esc, ?.

const ACTION = 'taskdesk-create://';

/** Read and clear the token field (run by main.cjs with executeJavaScript). */
const readTokenScript = `(() => { const el = document.getElementById('tok'); const v = el ? el.value : ''; if (el) el.value = ''; return v; })()`;

function createPage(model) {
  const json = JSON.stringify(model).replace(/</g, '\\u003c');
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Taskdesk · Create my server</title><style>
  :root { --bg:#fafaf8; --ink:#2b2724; --muted:#857d76; --line:#e7e3de; --soft:#f1eeea; --accent:#d97757; --ok:#5b9a6b; --bad:#c2554a; --btn:#2b2724; --btnink:#fafaf8; }
  @media (prefers-color-scheme: dark) { :root { --bg:#1d1b1a; --ink:#ece8e3; --muted:#9a928b; --line:#36322f; --soft:#262321; --btn:#ece8e3; --btnink:#1d1b1a; } }
  * { box-sizing:border-box } [hidden] { display:none !important }
  html,body { margin:0; min-height:100% }
  body { font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI","Helvetica Neue",Ubuntu,sans-serif; background:var(--bg); color:var(--ink); }
  .drag { position:fixed; inset:0 0 auto 0; height:28px; -webkit-app-region:drag }
  main { width:min(600px,90vw); margin:44px auto 40px }
  h1 { font-size:18px; font-weight:600; margin:0 0 6px } p { margin:0 0 10px; color:var(--muted) }
  a { color:var(--accent); cursor:pointer }
  button { font:inherit; font-weight:550; padding:7px 16px; border-radius:8px; border:0; background:var(--btn); color:var(--btnink); cursor:pointer }
  button.alt { background:transparent; color:var(--ink); border:1px solid var(--line) }
  button:disabled { opacity:.45; cursor:default }
  button:focus-visible, .it:focus-visible, select:focus-visible, input:focus-visible { outline:2px solid var(--accent); outline-offset:2px }
  .it:focus-visible { outline-offset:-2px } /* inside the row: the list's rounded box clips an outer ring to one stray line */
  button kbd, .k { font:11px ui-monospace,Menlo,Consolas,monospace; opacity:.65 } button kbd { margin-left:8px }
  .row { display:flex; gap:8px; align-items:center; flex-wrap:wrap; margin:14px 0 }
  .fine { font-size:12px; color:var(--muted) }
  .err { color:var(--bad); font-size:13px; margin:10px 0 } .busy { color:var(--muted); font-size:13px; margin:10px 0 }
  .busy::before { content:''; display:inline-block; width:10px; height:10px; margin-right:8px; border-radius:50%; border:1.5px solid var(--accent); border-right-color:transparent; animation:spin .8s linear infinite; vertical-align:-1px }
  @keyframes spin { to { transform:rotate(360deg) } }
  .list { border:1px solid var(--line); border-radius:10px; margin:16px 0; overflow:hidden }
  .it { display:grid; grid-template-columns:22px 1fr auto; gap:12px; align-items:center; padding:11px 14px; border-top:1px solid var(--line); cursor:pointer; outline:none }
  .it:first-child { border-top:0 } .it.sel { background:var(--soft); box-shadow:inset 3px 0 var(--accent) }
  .it b { font-weight:600 } .it small { display:block; color:var(--muted); font-size:12px }
  .it .k { border:1px solid var(--line); border-radius:4px; text-align:center; color:var(--muted) }
  .it .r { text-align:right; font-size:12.5px; color:var(--muted) } .it .r strong { display:block; color:var(--ink); font-weight:600; font-size:13.5px }
  .it.off { cursor:default; opacity:.5 }
  label.f { display:block; font-weight:550; margin:16px 0 6px; font-size:13px }
  input[type=password], select { width:100%; font:13px ui-monospace,Menlo,Consolas,monospace; padding:8px 10px; border-radius:8px; border:1px solid var(--line); background:var(--bg); color:var(--ink) }
  .masked { font:13px ui-monospace,Menlo,Consolas,monospace; padding:8px 10px; border-radius:8px; border:1px dashed var(--line); color:var(--muted) }
  .chk { display:flex; gap:10px; align-items:flex-start; margin:14px 0 } .chk input { margin-top:3px }
  .sum { border:1px solid var(--line); border-radius:10px; padding:12px 14px; margin:16px 0; background:var(--soft) }
  .sum b { font-weight:600 }
  ol.prog { list-style:none; padding:0; margin:16px 0; border:1px solid var(--line); border-radius:10px }
  ol.prog li { padding:8px 12px; border-top:1px solid var(--line) } ol.prog li:first-child { border-top:0 }
  ol.prog li::before { content:'✓'; color:var(--ok); display:inline-block; width:16px; margin-right:8px } /* one width for ✓ and …: the step texts line up */ ol.prog li:last-child::before { content:'…'; color:var(--accent) }
  #help { position:fixed; inset:0; background:rgba(0,0,0,.35); display:grid; place-items:center }
  #help div { background:var(--bg); border:1px solid var(--line); border-radius:12px; padding:18px 22px; min-width:320px }
  #help table { border-collapse:collapse; font-size:13px } #help td { padding:3px 10px 3px 0 } #help td:first-child { font:12px ui-monospace,Menlo,monospace; color:var(--muted) }
</style></head><body>
<div class="drag"></div>
<main role="main" aria-live="polite">
  <div class="sum" id="pend" hidden><p id="pendt" style="margin:0"></p>
    <div class="row" style="margin:10px 0 0" id="pfrow"><button id="pforget" type="button" class="alt" title="I checked the provider’s console: forget the earlier try (F)">Forget it<kbd>F</kbd></button></div>
    <div class="row" style="margin:10px 0 0" id="pfsure" hidden><button id="pyes" type="button" title="Forget the earlier try for good (Y)">Yes, forget it<kbd>Y</kbd></button><button id="pno" type="button" class="alt" title="Keep it (N)">Keep it<kbd>N</kbd></button></div></div>
  <section id="s-provider" hidden>
    <h1>Create my server</h1>
    <p>Taskdesk creates the machine in your own cloud account and sets itself up on it, no SSH. You pay the provider; you see the exact monthly price before anything is created.</p>
    <div class="list" id="plist" role="listbox" aria-label="Cloud provider"></div>
    <p class="fine">Another provider? <a id="other" title="Make a setup token and paste the user data yourself (O)">Make a setup token</a> and paste the user data yourself.</p>
    <div class="row"><button id="pnext" type="button" title="Continue (↵)">Continue<kbd>↵</kbd></button><button id="pback" type="button" class="alt" title="Back (Esc)">Back<kbd>Esc</kbd></button><span class="fine">1–5 or ↑ ↓ to pick · ? all keys</span></div>
  </section>

  <section id="s-token" hidden>
    <h1 id="tt"></h1>
    <p id="th"></p>
    <div class="row"><button id="mk" type="button" class="alt" title="Open the page where you make the token (O)">Make a token at <span id="tn"></span><kbd>O</kbd></button></div>
    <form id="tf">
      <label class="f" for="tok">API token</label>
      <input id="tok" type="password" autocomplete="off" spellcheck="false" placeholder="Paste it here">
      <p class="fine" style="margin-top:6px">It stays on this computer: the app uses it only to talk to <span id="tn2"></span> for this one server, keeps it in memory only, and forgets it when the server is created or you leave.</p>
      <div class="busy" id="tbusy" hidden></div><div class="err" id="terr" hidden></div>
      <div class="row"><button id="tgo" type="submit" title="Read the account (↵)">Continue<kbd>↵</kbd></button><button id="tback" type="button" class="alt" title="Back (Esc)">Back<kbd>Esc</kbd></button></div>
    </form>
  </section>

  <section id="s-plan" hidden>
    <h1 id="pt"></h1>
    <p>Token <span class="masked" id="pm"></span></p>
    <div id="cloud">
      <label class="f" for="reg">Region <span class="fine">(R)</span></label>
      <select id="reg"></select>
      <label class="f">Size <span class="fine">(1–3)</span></label>
      <div class="list" id="tlist" role="listbox" aria-label="Size"></div>
    </div>
    <div id="host">
      <div class="list" id="vlist" role="listbox" aria-label="VPS to set up"></div>
      <div id="novps" hidden><p>No VPS in this account waits for its setup. Buy one in hPanel (Ubuntu or no operating system picked yet is fine), then check again.</p>
        <div class="row"><button id="buy" type="button" class="alt" title="Open Hostinger's VPS plans (B)">Buy a VPS at Hostinger<kbd>B</kbd></button><button id="reload" type="button" class="alt" title="Check again (G)">Check again<kbd>G</kbd></button></div></div>
      <p class="fine" id="hwarn">This installs Ubuntu 24.04 with Taskdesk on that VPS. No purchase: you already pay Hostinger for it.</p>
    </div>
    <label class="chk" id="keyrow"><input type="checkbox" id="key"><span>Add my SSH key <span class="fine" id="keyname"></span><br><span class="fine">Optional: lets you log in with SSH later. Taskdesk itself never needs it. (K)</span></span></label>
    <div class="sum" id="sum"></div>
    <div class="err" id="perr" hidden></div>
    <div class="row"><button id="create" type="button"></button><button id="plback" type="button" class="alt" title="Back (Esc)">Back<kbd>Esc</kbd></button></div>
    <p class="fine">Tab to the button, then ↵ or a click: Enter elsewhere never creates anything.</p>
  </section>

  <section id="s-creating" hidden>
    <h1 id="ct"></h1>
    <p>Do not close the app until the server exists; this takes up to a minute. After that the setup page shows the install.</p>
    <ol class="prog" id="prog"></ol>
    <div class="err" id="cerr" hidden></div>
  </section>
</main>
<div id="help" hidden><div><h1>Keys</h1><table id="keys"></table><div class="row"><button id="hclose" type="button" class="alt">Close<kbd>Esc</kbd></button></div></div></div>
<script>
  let m = ${json};
  const $ = (id) => document.getElementById(id);
  const go = (a) => { location.href = ${JSON.stringify(ACTION)} + a; };
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const KEYS = {
    provider: [['1–5, ↑ ↓', 'Pick a provider'], ['↵', 'Continue'], ['O', 'Make a setup token instead'], ['Esc', 'Back'], ['?', 'These keys']],
    token: [['O', 'Open the page to make a token'], ['↵', 'Continue (in the field)'], ['Esc', 'Back']],
    plan: [['R', 'Region'], ['1–3', 'Size (or the VPS)'], ['K', 'Add my SSH key or not'], ['Tab, ↵', 'Create (only on the button)'], ['G', 'Check again (Hostinger)'], ['F', 'Forget an unfinished earlier try'], ['Esc', 'Back']],
    creating: [],
  };
  function row(i, sel, title, note, right, strong, onpick, off) {
    const r = el('div', 'it' + (sel ? ' sel' : '') + (off ? ' off' : ''));
    r.setAttribute('role', 'option'); r.setAttribute('aria-selected', String(sel)); r.tabIndex = sel ? 0 : -1;
    r.append(el('span', 'k', String(i + 1)));
    const d = el('div'); d.append(el('b', '', title)); if (note) d.append(el('small', '', note)); r.append(d);
    const rr = el('div', 'r'); if (strong) rr.append(el('strong', '', strong)); if (right) rr.append(document.createTextNode(right)); r.append(rr);
    if (!off) r.onclick = onpick;
    return r;
  }
  function render() {
    for (const s of ['provider', 'token', 'plan', 'creating']) $('s-' + s).hidden = m.step !== s && !(s === 'creating' && (m.step === 'done' || m.step === 'failed'));
    // An earlier Create that may have made a server (createflow.cjs pending record): said on every step before Create.
    const pd = m.pending && !m.creating && m.step !== 'creating' && m.step !== 'done' && m.step !== 'failed' ? m.pending : null;
    $('pend').hidden = !pd;
    $('pfrow').hidden = !!m.confirmForget; $('pfsure').hidden = !m.confirmForget;
    if (pd && m.confirmForget) {
      $('pendt').textContent = 'Forget the earlier try at ' + pd.providerName + '? Only when you checked its console and no server from it is left (or you deleted it): Taskdesk may then create a new one, which ' + pd.providerName + ' bills too.';
    } else if (pd) {
      const when = new Date(pd.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
      $('pendt').textContent = 'A server creation at ' + pd.providerName + ' from ' + when + ' did not finish' + (pd.sent ? ' and may have made a server' + (pd.server ? ' (' + (pd.server.name || 'id ' + pd.server.id) + ')' : '') : '') + '. ' +
        (pd.blocked ? pd.providerName + ' does not show it any more with the token you used. Check its console, then choose Forget it.' : pd.same ? 'Create looks for that server first and uses it: no second server.' : 'Create it at ' + pd.providerName + ' again to pick that server up, or check your ' + pd.providerName + ' console and choose Forget it.');
    }
    if (m.step === 'provider') {
      $('plist').innerHTML = '';
      m.providers.forEach((p, i) => $('plist').append(row(i, p.id === m.provider, p.name, p.note, p.kind === 'setup' ? 'your VPS' : 'new server', p.kind === 'setup' ? 'Sets up' : 'Creates', () => go('provider?id=' + p.id))));
      // Not pickable yet (createflow.cjs SOON): no number key, no click, never selected.
      for (const p of m.soon || []) { const r = row(0, false, p.name, p.note, '', 'Coming soon', null, true); r.querySelector('.k').textContent = ''; r.setAttribute('aria-disabled', 'true'); $('plist').append(r); }
    }
    if (m.step === 'token') {
      $('tt').textContent = 'Your ' + m.providerName + ' API token';
      $('th').textContent = m.tokenHelp || '';
      $('tn').textContent = m.providerName; $('tn2').textContent = m.providerName;
      $('tbusy').hidden = !m.busy; $('tbusy').textContent = m.busy || '';
      $('terr').hidden = !m.error; $('terr').textContent = m.error || '';
      $('tgo').disabled = !!m.busy; $('tok').disabled = !!m.busy;
    }
    if (m.step === 'plan') {
      const setup = m.kind === 'setup';
      $('pt').textContent = setup ? 'Set up your VPS at ' + m.providerName : 'Your server at ' + m.providerName;
      $('pm').textContent = m.tokenMasked || '';
      $('cloud').hidden = setup; $('host').hidden = !setup;
      if (!setup) {
        const reg = $('reg');
        if (reg.options.length !== (m.regions || []).length) { reg.innerHTML = ''; for (const r of m.regions || []) { const o = el('option', '', r.label + '  (' + r.id + ')'); o.value = r.id; reg.append(o); } }
        reg.value = m.region || '';
        $('tlist').innerHTML = '';
        (m.tiers || []).forEach((t, i) => $('tlist').append(row(i, t.id === m.tier, t.label, t.available ? t.note + ' · ' + t.size : 'Not sold in this region', t.available ? 'a month' : '', t.price, () => go('tier?id=' + t.id), !t.available)));
      } else {
        $('vlist').innerHTML = '';
        (m.vps || []).forEach((v, i) => $('vlist').append(row(i, v.id === m.vpsId, v.hostname || 'VPS ' + v.id, v.spec, v.ip || '', v.plan, () => go('vps?id=' + v.id))));
        $('vlist').hidden = !(m.vps || []).length; $('novps').hidden = !!(m.vps || []).length; $('hwarn').hidden = !(m.vps || []).length;
      }
      $('keyrow').hidden = !m.sshKey; $('key').checked = !!m.useKey;
      $('keyname').textContent = m.sshKey ? '(' + m.sshKey.file + ')' : '';
      const tier = (m.tiers || []).find((t) => t.id === m.tier);
      const reg = (m.regions || []).find((r) => r.id === m.region);
      const vps = (m.vps || []).find((v) => v.id === m.vpsId);
      $('sum').textContent = '';
      if (setup && vps) { $('sum').append('Ubuntu 24.04 with Taskdesk on '); $('sum').append(el('b', '', vps.hostname || 'VPS ' + vps.id)); $('sum').append(' (' + vps.plan + '), named taskdesk. Everything on it now is replaced.'); }
      else if (!setup && tier && tier.available) { $('sum').append('A server named taskdesk, ' + tier.label + ' (' + tier.size + ') in ' + (reg ? reg.label : m.region) + ', Ubuntu 24.04: '); $('sum').append(el('b', '', tier.price + ' a month')); $('sum').append(' at ' + m.providerName + ', billed by them until you delete it.'); }
      $('sum').hidden = !$('sum').textContent;
      const ok = setup ? !!vps : !!(tier && tier.available);
      $('create').textContent = setup ? 'Set up ' + (vps ? vps.hostname || 'this VPS' : 'the VPS') : ok ? 'Create server for ' + m.price + '/month' : 'Create server';
      $('create').disabled = !ok || !!m.busy || !!m.creating || !!(m.pending && (!m.pending.same || m.pending.blocked));
      $('create').title = 'Creates it now at ' + m.providerName + ' (focus it with Tab, then ↵)';
      $('perr').hidden = !m.error; $('perr').textContent = m.error || '';
    }
    if (m.step === 'creating' || m.step === 'done' || m.step === 'failed') {
      $('ct').textContent = m.step === 'failed' ? 'The server exists, its setup did not open' : m.kind === 'setup' ? 'Setting up your VPS' : 'Creating your server';
      $('cerr').hidden = m.step !== 'failed'; $('cerr').textContent = m.step === 'failed' ? m.error || '' : '';
      $('prog').innerHTML = '';
      for (const s of m.progress && m.progress.length ? m.progress : [m.busy || 'Starting']) $('prog').append(el('li', '', s));
    }
    $('keys').innerHTML = '';
    for (const [k, t] of KEYS[m.step] || []) { const tr = el('tr'); tr.append(el('td', '', k), el('td', '', t)); $('keys').append(tr); }
  }
  let lastStep = '';
  window.tdCreate = (next) => { m = next; render(); focus(); };
  function focus() {
    if (m.step === lastStep) return;
    lastStep = m.step;
    if (m.step === 'token') $('tok').focus();
    if (m.step === 'provider') { const s = document.querySelector('#plist .sel'); if (s) s.focus(); }
    if (m.step === 'plan') { const s = m.kind === 'setup' ? document.querySelector('#vlist .sel') : $('reg'); if (s) s.focus(); }
  }
  const help = (on) => { $('help').hidden = !on; };
  $('pnext').onclick = () => go('next');
  $('pback').onclick = () => go('cancel');
  $('other').onclick = () => go('other');
  $('mk').onclick = () => go('opentoken');
  $('tf').onsubmit = (e) => { e.preventDefault(); if (!m.busy && $('tok').value.trim()) go('token'); };
  $('tback').onclick = () => go('back');
  $('reg').onchange = () => go('region?id=' + encodeURIComponent($('reg').value));
  $('key').onchange = () => go('key?on=' + ($('key').checked ? '1' : '0'));
  // Once per click: the button is off at once (createflow.cjs refuses an overlapping Create too).
  $('create').onclick = () => { if ($('create').disabled) return; $('create').disabled = true; go('create'); };
  $('pforget').onclick = () => go('forget');
  $('pyes').onclick = () => go('forget?sure=1');
  $('pno').onclick = () => go('unforget');
  $('plback').onclick = () => go('back');
  $('buy').onclick = () => go('buy');
  $('reload').onclick = () => go('reload');
  $('hclose').onclick = () => help(false);
  addEventListener('keydown', (e) => {
    if (!$('help').hidden) { if (e.key === 'Escape' || e.key === '?') { e.preventDefault(); help(false); } return; }
    if (e.key === 'Escape') { e.preventDefault(); if (m.step === 'creating' || m.step === 'done') return; return go(m.step === 'provider' ? 'cancel' : 'back'); }
    const typing = e.target.tagName === 'INPUT' && e.target.type === 'password';
    if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === '?') return help(true);
    if (e.key === 'f' && !$('pend').hidden && !m.confirmForget) return go('forget');
    if (m.confirmForget && !$('pend').hidden && e.key === 'y') return go('forget?sure=1');
    if (m.confirmForget && !$('pend').hidden && e.key === 'n') return go('unforget');
    if (m.step === 'provider') {
      const i = m.providers.findIndex((p) => p.id === m.provider);
      const to = (j) => { const p = m.providers[(j + m.providers.length) % m.providers.length]; go('provider?id=' + p.id); };
      if (/^[1-9]$/.test(e.key) && m.providers[+e.key - 1]) return to(+e.key - 1);
      if (e.key === 'ArrowDown') { e.preventDefault(); return to(i + 1); }
      if (e.key === 'ArrowUp') { e.preventDefault(); return to(i - 1); }
      if (e.key === 'Enter') { e.preventDefault(); return go('next'); }
      if (e.key === 'o') return go('other');
    }
    if (m.step === 'token' && e.key === 'o') return go('opentoken');
    if (m.step === 'plan') {
      // Enter only works through the focused button itself (the browser's own button behavior), never as a page key.
      if (e.key === 'Enter' && e.target.id !== 'create') { e.preventDefault(); return; }
      if (e.target.tagName === 'SELECT') return;
      if (e.key === 'r' && m.kind !== 'setup') return $('reg').focus();
      if (e.key === 'k' && m.sshKey) return go('key?on=' + (m.useKey ? '0' : '1'));
      if (e.key === 'g' && m.kind === 'setup') return go('reload');
      if (e.key === 'b' && m.kind === 'setup') return go('buy');
      if (/^[1-9]$/.test(e.key)) {
        const list = m.kind === 'setup' ? m.vps || [] : m.tiers || [];
        const it = list[+e.key - 1];
        if (it && m.kind === 'setup') return go('vps?id=' + it.id);
        if (it && it.available) return go('tier?id=' + it.id);
      }
    }
  });
  render();
  focus();
</script></body></html>`;
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
}

/** An action the page navigated to: {action, params}, or null when the address is not one. */
function parseAction(url) {
  if (!String(url).startsWith(ACTION)) return null;
  const rest = String(url).slice(ACTION.length);
  const [action, query = ''] = rest.split('?');
  return { action: action.replace(/\/+$/, ''), params: new URLSearchParams(query) };
}

module.exports = { ACTION, createPage, parseAction, readTokenScript };
