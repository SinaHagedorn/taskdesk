// The tour's agent connection: pick a model account and connect it right here, without leaving the tour.
// Claude (sign in in the browser), Codex or Google Antigravity (sign in), OpenRouter (an API key) or a local model (Ollama, LM Studio).
// Sign-in opens in the browser. The terminal is an alternative, and keys go straight to the key store.
import { CopySignInLink } from './CopySignInLink.tsx';
import { useEffect, useRef, useState } from 'react';
import { api, type ProviderKind, type ProviderStatus } from './api.ts';
import { KIND_INFO } from './dialogs.tsx';
import { Logo } from './Logo.tsx';
import { TerminalPane, type TermSpec } from './Terminal.tsx';
import { TourSignIn } from './TourSignIn.tsx';
import { reserveLoginTab, type BrowserProvider } from './tourSignIn.ts';
import { AddAccount } from './Team.tsx';

/** Sent by the tour on Enter while the list of models is open. */
export const TOUR_MODEL_NEXT = 'tour-model-next';

type Pick = 'claude' | 'codex' | 'antigravity' | 'openrouter' | 'local';
const CHOICES: { id: Pick; label: string; note: string; kind: ProviderKind }[] = [
  { id: 'claude', label: 'Claude', note: 'Your Claude plan (Pro or Max): sign in in the browser.', kind: 'claude' },
  { id: 'codex', label: 'OpenAI Codex', note: 'Your ChatGPT plan: sign in in the browser.', kind: 'codex' },
  { id: 'antigravity', label: 'Google Antigravity', note: 'Your Google AI plan (Gemini): sign in with Google.', kind: 'antigravity' },
  { id: 'openrouter', label: 'OpenRouter', note: 'Sign in or use an API key. Models are billed per use.', kind: 'openrouter' },
  { id: 'local', label: 'Local model', note: 'Ollama or LM Studio on this computer. No account.', kind: 'ollama' },
];

const INSTALL_LINKS = {
  codex: 'https://learn.chatgpt.com/docs/cli',
  antigravity: 'https://antigravity.google/docs/cli/tutorial/',
};

/** The provider of this kind, added with its defaults when it is not there yet. */
async function ensure(kind: ProviderKind): Promise<ProviderStatus> {
  const { providers } = await api.providers();
  const have = providers.find((p) => p.kind === kind);
  if (have) return have;
  const info = KIND_INFO.find((k) => k.kind === kind);
  return api.addProvider({ kind, baseUrl: info?.baseUrl || undefined, key: info?.key });
}

/** `admin`: on a shared server, may add a Claude account here (Claude's sign-in page and its code, like ⇧A). */
export function ConnectModel({ server, shared, admin = false, claudeInstalled, onKeys, onBack, onConnected }: { server: boolean; shared: boolean; admin?: boolean; claudeInstalled: boolean; onKeys: (on: boolean) => void; onBack: () => void; onConnected: () => void }) {
  // `sel`: the card marked on the list (Claude to start with); `pick`: the one that was confirmed with Next and now shows its sign-in.
  const [sel, setSel] = useState<Pick>('claude');
  const [pick, setPick] = useState<Pick | null>(null);
  const [key, setKey] = useState('');
  const [term, setTerm] = useState<TermSpec | null>(null);
  const [login, setLogin] = useState<{ provider: Exclude<BrowserProvider, 'github'>; spec: TermSpec; tab: Window | null } | null>(null);
  const [showTerminal, setShowTerminal] = useState(false);
  const [keyForm, setKeyForm] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [missingEngine, setMissingEngine] = useState<Exclude<BrowserProvider, 'github'> | null>(null);
  const [busy, setBusy] = useState(false);
  const [local, setLocal] = useState<ProviderStatus | null>(null);
  const [teamClaude, setTeamClaude] = useState(false);
  const [openRouterUrl, setOpenRouterUrl] = useState<string | null>(null);
  const cancelLogin = useRef<(() => void) | null>(null);
  const canAuthorizeOpenRouter = !server || window.location.protocol === 'https:';

  useEffect(() => onKeys(!!pick), [pick, onKeys]);

  const reset = () => {
    cancelLogin.current?.();
    login?.tab?.close();
    setLogin(null);
    setTerm(null);
    setKey('');
    setKeyForm(false);
    setShowTerminal(false);
    setMissingEngine(null);
    setTeamClaude(false);
    setOpenRouterUrl(null);
    setLocal(null);
    setNote(null);
  };
  const choose = (c: Pick) => {
    reset();
    setPick(c);
  };

  // Enter on the list is Next (the tour's key handler sends it here while a card is marked).
  useEffect(() => {
    if (pick) return;
    const go = () => choose(sel);
    window.addEventListener(TOUR_MODEL_NEXT, go);
    return () => window.removeEventListener(TOUR_MODEL_NEXT, go);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pick, sel]);

  useEffect(() => {
    if (pick !== 'local' || !local) return;
    const t = setInterval(() => {
      api.providers()
        .then(({ providers }) => setLocal(providers.find((p) => p.id === local.id) ?? local))
        .catch(() => {});
    }, 3000);
    return () => clearInterval(t);
  }, [pick, local]);

  const begin = async (
    provider: Exclude<BrowserProvider, 'github'>,
    method: 'subscription' | 'console' | 'sso' = 'subscription',
    terminal = false,
  ) => {
    if (busy) return;
    reset();
    const tab = terminal ? null : reserveLoginTab();
    const label = `${CHOICES.find((c) => c.id === provider)?.label}: sign in`;
    setShowTerminal(terminal);
    setBusy(true);
    setLogin({ provider, spec: { id: '', label }, tab });
    try {
      let result: { terminalId: string };
      if (provider === 'claude') {
        result = await api.loginAccount('', method);
      } else {
        const configured = await ensure(provider);
        if (!configured.loginCommand && /not installed/i.test(configured.status)) throw new Error(configured.status);
        result = await api.providerLogin(configured.id);
      }
      setLogin({ provider, spec: { id: result.terminalId, label }, tab });
    } catch (e) {
      tab?.close();
      setLogin(null);
      const message = (e as Error).message;
      if (!server && /not installed|not found|missing.*(?:cli|binary)/i.test(message)) setMissingEngine(provider);
      else setNote(message);
    } finally {
      setBusy(false);
    }
  };

  const authorizeOpenRouter = async () => {
    if (busy) return;
    const tab = reserveLoginTab();
    setBusy(true);
    setNote(null);
    try {
      const result = await api.authorizeOpenRouter((await ensure('openrouter')).id);
      setOpenRouterUrl(result.url);
      if (tab && !tab.closed) tab.location.href = result.url;
      else if (navigator.userAgent.includes('Electron')) window.open(result.url, '_blank', 'noopener');
    } catch (e) {
      tab?.close();
      setNote((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const saveKey = async (kind: 'openrouter' | 'codex') => {
    if (busy || !key.trim()) return;
    setBusy(true);
    setNote(null);
    try {
      const p = await ensure(kind);
      const st = await api.setProviderKey(p.id, key.trim());
      setNote(st.ready ? 'Key saved. Checking your connection…' : st.status);
    } catch (e) {
      setNote((e as Error).message);
    } finally {
      setKey('');
      setBusy(false);
    }
  };

  const connectLocal = async (provider: 'ollama' | 'lmstudio') => {
    setBusy(true);
    setNote(null);
    try {
      setLocal(await ensure(provider));
    } catch (e) {
      setNote((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const chooseAnother = () => {
    reset();
    setPick(null);
  };

  const enterKeyInTerminal = async () => {
    setBusy(true);
    setNote(null);
    try {
      const r = await api.providerKey((await ensure('openrouter')).id);
      setTerm({ id: r.terminalId, label: 'OpenRouter: enter your key' });
    } catch (e) {
      setNote((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!pick)
    return (
      <>
        <div className="tm-grid" role="radiogroup" aria-label="Model">
          {CHOICES.map((c, i) => (
            <button type="button" key={c.id} role="radio" aria-checked={sel === c.id} className={`tm-card ${sel === c.id ? 'sel' : ''}`} onClick={() => setSel(c.id)}>
              <Logo kind={c.kind} size={22} />
              <span className="tm-text">
                <b>
                  {c.label}
                  {i === 0 && <span className="tm-rec">Recommended</span>}
                </b>
                <span>{c.note}</span>
              </span>
              <span className="tm-radio" aria-hidden />
            </button>
          ))}
        </div>
        <div className="tour-foot">
          <button type="button" className="btn ghost" onClick={onBack}>
            Back <kbd>←</kbd>
          </button>
          <button type="button" className="btn primary" onClick={() => choose(sel)}>
            Next <kbd>↵</kbd>
          </button>
        </div>
      </>
    );

  const c = CHOICES.find((x) => x.id === pick)!;
  // OpenRouter and local models run on Claude Code too, so they need it installed as well.
  const needsInstall = missingEngine ?? (pick !== 'codex' && pick !== 'antigravity' && !claudeInstalled ? 'claude' : null);
  return (
    <div className="tm-step">
      <div className="tm-head">
        <Logo kind={c.kind} size={18} />
        <b>{c.label}</b>
        <button type="button" className="btn ghost sm" disabled={busy} onClick={() => chooseAnother()}>
          Other choice
        </button>
      </div>

      {pick === 'claude' && server && (
        shared && admin ? (
          teamClaude ? <AddAccount openBrowser onDone={(m) => { setNote(m); onConnected(); }} onCancel={() => setTeamClaude(false)} /> : (
            <button type="button" className="btn primary" onClick={() => setTeamClaude(true)}>Sign in with Claude</button>
          )
        ) : <p className="tm-note">An admin can connect Claude for this server. You can connect another provider here.</p>
      )}

      {needsInstall && !server && (
        <>
          {needsInstall === 'claude' ? (
            <InstallClaude engineFor={pick === 'claude' ? null : pick === 'local' ? 'local models' : c.label} />
          ) : (
            <>
              <p className="tm-note">Install {c.label} on this computer, then return here to sign in.</p>
              <a className="btn sm" href={INSTALL_LINKS[needsInstall]} target="_blank" rel="noreferrer" data-here="">Installation instructions</a>
            </>
          )}
        </>
      )}

      {((pick === 'claude' && !server) || pick === 'codex' || pick === 'antigravity') && (
        <>
          {!login && !keyForm && (
            <div className="tm-actions">
              <button type="button" className="btn primary" disabled={busy} onClick={() => void begin(pick)}>
                {pick === 'claude' ? 'Open claude.com' : pick === 'codex' ? 'Sign in with ChatGPT' : 'Sign in with Google'}
              </button>
            </div>
          )}
          {pick === 'codex' && server && !keyForm && (
            // A server signs in to Codex with a device code (`codex login --device-auth`), which ChatGPT refuses until
            // the person allows it once in their ChatGPT security settings.
            <p className="tm-note">
              First allow device code sign-in once: ChatGPT › Settings › Security › "Enable device code sign-in for Codex" (
              <a href="https://chatgpt.com/#settings/Security" target="_blank" rel="noreferrer" data-here="">open it</a>
              ). Without it, ChatGPT stops at the code.
            </p>
          )}
          {login && (
            <TourSignIn
              provider={login.provider}
              spec={login.spec}
              tab={login.tab}
              terminal={showTerminal}
              // Claude and Codex already open the local computer's browser from their login commands.
              openAutomatically={server || login.provider === 'antigravity' || !navigator.userAgent.includes('Electron')}
              cancel={cancelLogin}
              onConnected={onConnected}
              onRetry={reset}
            />
          )}
          <details className="tm-alternatives">
            <summary>Other ways to sign in</summary>
            <div className="tm-actions">
              {pick === 'claude' && (
                <>
                  <button type="button" className="btn sm" disabled={busy} onClick={() => void begin('claude', 'console')}>Anthropic Console</button>
                  <button type="button" className="btn sm" disabled={busy} onClick={() => void begin('claude', 'sso')}>Single sign-on</button>
                </>
              )}
              {pick === 'codex' && (!server || shared) && (
                <button type="button" className="btn sm" disabled={busy} onClick={() => { reset(); setKeyForm(true); }}>Use an API key</button>
              )}
              <button type="button" className="btn sm" disabled={busy || showTerminal} onClick={() => login ? setShowTerminal(true) : void begin(pick, 'subscription', true)}>
                Use a terminal
              </button>
            </div>
          </details>
        </>
      )}

      {pick === 'openrouter' && canAuthorizeOpenRouter && (
        <div className="tm-actions">
          {openRouterUrl ? (
            <a className="btn primary" href={openRouterUrl} target="_blank" rel="noreferrer" data-here="">Open sign-in page</a>
          ) : (
            <button type="button" className="btn primary" disabled={busy} onClick={() => void authorizeOpenRouter()}>Sign in with OpenRouter</button>
          )}
          {openRouterUrl && <CopySignInLink key={openRouterUrl} url={openRouterUrl} />}
          {openRouterUrl && <button type="button" className="btn sm" disabled={busy} onClick={() => void authorizeOpenRouter()}>Start again</button>}
        </div>
      )}

      {pick === 'openrouter' && (
        <details className="tm-alternatives" open={!canAuthorizeOpenRouter || undefined}>
          <summary>{canAuthorizeOpenRouter ? 'Other ways to sign in' : 'Connect an API key'}</summary>
          <div className="tm-actions">
            <a className="btn sm" href="https://openrouter.ai/settings/keys" target="_blank" rel="noreferrer" data-here="">Get an API key</a>
            {server && !shared && <button type="button" className="btn sm" disabled={busy || !!term} onClick={enterKeyInTerminal}>Use a terminal</button>}
          </div>
          {(!server || shared) && (
            <form className="tm-row" onSubmit={(e) => { e.preventDefault(); void saveKey('openrouter'); }}>
              <input type="password" value={key} onChange={(e) => setKey(e.target.value)} aria-label="API key" placeholder="OpenRouter API key" spellCheck={false} autoComplete="off" />
              <button type="submit" className="btn" disabled={busy || !key.trim()}>Save key</button>
            </form>
          )}
        </details>
      )}

      {pick === 'codex' && keyForm && (
        <form className="tm-row" onSubmit={(e) => { e.preventDefault(); void saveKey('codex'); }}>
          <input type="password" value={key} onChange={(e) => setKey(e.target.value)} aria-label="API key" placeholder="OpenAI API key" spellCheck={false} autoComplete="off" />
          <button type="submit" className="btn" disabled={busy || !key.trim()}>Save key</button>
        </form>
      )}

      {pick === 'local' && (
        <>
          <p className="tm-note">Start Ollama or LM Studio and load a model before connecting.</p>
          <div className="tm-actions">
            <button type="button" className="btn" disabled={busy} onClick={() => void connectLocal('ollama')}>Connect Ollama</button>
            <button type="button" className="btn" disabled={busy} onClick={() => void connectLocal('lmstudio')}>Connect LM Studio</button>
          </div>
          {local && <p className="tm-note" role="status">{local.status}</p>}
        </>
      )}

      {term && <div className="tm-term"><TerminalPane key={term.id} spec={term} onClose={() => setTerm(null)} /></div>}
      {note && <p className="tm-note" role="status">{note}</p>}
    </div>
  );
}

/**
 * Claude Code is missing on this computer (the desktop app brings everything else): one button runs Anthropic's
 * installer in a terminal right here. The tour checks every 3 s and hides this once `claude` is there.
 */
function InstallClaude({ engineFor }: { engineFor: string | null }) {
  const [term, setTerm] = useState<TermSpec | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const install = () => {
    setNote(null);
    setTerm({ id: '', label: 'Installing Claude Code' });
    api
      .installClaude()
      .then((r) => setTerm({ id: r.terminalId, label: 'Installing Claude Code' }))
      .catch((e) => {
        setTerm(null);
        setNote((e as Error).message);
      });
  };
  return (
    <div className="tm-note">
      <p>{engineFor ? `Taskdesk runs ${engineFor} through Claude Code. Install it on this computer first.` : 'Install Claude Code on this computer to sign in with Claude.'}</p>
      {!term && (
        <button type="button" className="btn primary" onClick={install}>
          Install Claude Code
        </button>
      )}
      {term && term.id && (
        <details className="tm-alternatives">
          <summary>Show installation progress</summary>
          <div className="tm-term">
            <TerminalPane spec={term} onClose={() => setTerm(null)} />
          </div>
        </details>
      )}
      {note && <p>{note}</p>}
    </div>
  );
}

