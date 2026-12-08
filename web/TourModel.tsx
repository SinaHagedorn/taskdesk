// The tour's agent connection: pick a model account and connect it right here, without leaving the tour.
// Claude (sign in in the browser), Codex or Google Antigravity (sign in), OpenRouter (an API key) or a local model (Ollama, LM Studio).
// Sign-ins and keys run in a terminal inside the card (keys go into the Keychain with a hidden prompt; on a shared
// server into the person's own key store). The tour checks again every few seconds and goes on when a model is ready.
import { useEffect, useState } from 'react';
import { api, type ProviderKind, type ProviderStatus } from './api.ts';
import { KIND_INFO } from './dialogs.tsx';
import { Logo } from './Logo.tsx';
import { TerminalPane, type TermSpec } from './Terminal.tsx';
import { AddAccount } from './Team.tsx';

type Pick = 'claude' | 'codex' | 'antigravity' | 'openrouter' | 'local';
const CHOICES: { id: Pick; label: string; note: string; kind: ProviderKind }[] = [
  { id: 'claude', label: 'Claude', note: 'Your Claude plan (Pro or Max): sign in in the browser.', kind: 'claude' },
  { id: 'codex', label: 'OpenAI Codex', note: 'Your ChatGPT plan: sign in in the browser.', kind: 'codex' },
  { id: 'antigravity', label: 'Google Antigravity', note: 'Your Google AI plan (Gemini): sign in with Google.', kind: 'antigravity' },
  { id: 'openrouter', label: 'OpenRouter', note: 'Any model, pay per token: paste an API key.', kind: 'openrouter' },
  { id: 'local', label: 'Local model', note: 'Ollama or LM Studio on this computer. No account.', kind: 'ollama' },
];

/** The provider of this kind, added with its defaults when it is not there yet. */
async function ensure(kind: ProviderKind): Promise<ProviderStatus> {
  const { providers } = await api.providers();
  const have = providers.find((p) => p.kind === kind);
  if (have) return have;
  const info = KIND_INFO.find((k) => k.kind === kind);
  return api.addProvider({ kind, baseUrl: info?.baseUrl || undefined, key: info?.key });
}

/** `admin`: on a shared server, may add a Claude account here (Claude's sign-in page and its code, like ⇧A). */
export function ConnectModel({ server, shared, admin = false, onKeys }: { server: boolean; shared: boolean; admin?: boolean; onKeys: (on: boolean) => void }) {
  const [pick, setPick] = useState<Pick | null>(null);
  const [email, setEmail] = useState('');
  const [key, setKey] = useState('');
  const [term, setTerm] = useState<TermSpec | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [local, setLocal] = useState<ProviderStatus | null>(null);

  // While a field or the terminal has the keys, the tour's own keys (Enter, ←, Esc) rest.
  useEffect(() => onKeys(!!pick), [pick, onKeys]);

  const run = (label: string, call: () => Promise<{ terminalId: string }>) => {
    setBusy(true);
    setNote(null);
    setTerm({ id: '', label });
    call()
      .then((r) => setTerm({ id: r.terminalId, label }))
      .catch((e) => {
        setTerm(null);
        setNote((e as Error).message);
      })
      .finally(() => setBusy(false));
  };

  const choose = (c: Pick) => {
    setPick(c);
    setNote(null);
    setTerm(null);
    if (c === 'codex') {
      run('Codex: sign in', async () => api.providerLogin((await ensure('codex')).id));
    }
    // Codex and Antigravity sign in as each person (their own ~/.codex, ~/.gemini), also on a shared server: the terminal runs as them.
    if (c === 'antigravity') run('Antigravity: sign in', async () => api.providerLogin((await ensure('antigravity')).id));
    if (c === 'local') {
      setBusy(true);
      ensure('ollama')
        .then(setLocal)
        .catch((e) => setNote((e as Error).message))
        .finally(() => setBusy(false));
    }
  };

  // A local model: show what the provider says until it is ready (the tour moves on by itself then).
  useEffect(() => {
    if (pick !== 'local' || !local) return;
    const t = setInterval(() => {
      api
        .providers()
        .then(({ providers }) => setLocal(providers.find((p) => p.id === local.id) ?? local))
        .catch(() => {});
    }, 3000);
    return () => clearInterval(t);
  }, [pick, local]);

  const signInClaude = () => {
    if (!email.trim() || busy) return;
    run(`Claude: sign in as ${email.trim()}`, () => api.loginAccount(email.trim()));
  };
  const saveKey = () => {
    if (busy) return;
    if (!shared) return run('OpenRouter: paste the key (hidden)', async () => api.providerKey((await ensure('openrouter')).id));
    if (!key.trim()) return;
    setBusy(true);
    ensure('openrouter')
      .then((p) => api.setProviderKey(p.id, key.trim()))
      .then((st) => setNote(st.ready ? null : st.status))
      .catch((e) => setNote((e as Error).message))
      .finally(() => {
        setKey('');
        setBusy(false);
      });
  };

  if (!pick)
    return (
      <div className="tm-grid">
        {CHOICES.map((c, i) => (
          <button type="button" key={c.id} className={`tm-card ${i === 0 ? 'rec' : ''}`} onClick={() => choose(c.id)}>
            <Logo kind={c.kind} size={22} />
            <span className="tm-text">
              <b>
                {c.label}
                {i === 0 && <span className="tm-rec">Recommended</span>}
              </b>
              <span>{c.note}</span>
            </span>
          </button>
        ))}
      </div>
    );

  const c = CHOICES.find((x) => x.id === pick)!;
  return (
    <div className="tm-step">
      <div className="tm-head">
        <Logo kind={c.kind} size={18} />
        <b>{c.label}</b>
        <button type="button" className="btn ghost sm" onClick={() => (setPick(null), setTerm(null), setNote(null))}>
          Other choice
        </button>
      </div>

      {pick === 'claude' &&
        (server && shared && admin ? (
          !note && <AddAccount onDone={(m) => setNote(`${m} The tour goes on by itself in a moment.`)} onCancel={() => setPick(null)} />
        ) : server ? (
          <p className="tm-note">On a server, Claude accounts come from the admin of the server (a token per account in its settings). Pick another model here, or ask the admin to add one.</p>
        ) : (
          !term && (
            <div className="tm-row">
              <input autoFocus type="email" value={email} onChange={(e) => setEmail(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && signInClaude()} placeholder="Email of your Claude account" spellCheck={false} />
              <button type="button" className="btn primary" disabled={busy || !email.trim()} onClick={signInClaude}>
                Sign in <kbd>↵</kbd>
              </button>
            </div>
          )
        ))}

      {pick === 'openrouter' &&
        !term &&
        (shared ? (
          <div className="tm-row">
            <input autoFocus type="password" value={key} onChange={(e) => setKey(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && saveKey()} placeholder="OpenRouter API key (sk-or-…)" spellCheck={false} autoComplete="off" />
            <button type="button" className="btn primary" disabled={busy || !key.trim()} onClick={saveKey}>
              Save <kbd>↵</kbd>
            </button>
          </div>
        ) : (
          <div className="tm-row">
            <span className="tm-note">Get a key at openrouter.ai/keys. You paste it into a hidden prompt; it goes into the key store, never into Taskdesk.</span>
            <button type="button" className="btn primary" disabled={busy} onClick={saveKey}>
              Paste the key
            </button>
          </div>
        ))}

      {pick === 'local' && <p className="tm-note">{local ? (local.ready ? 'Ready.' : `${local.status}. Start Ollama (ollama serve) and pull a model; this checks again by itself.`) : 'Adding Ollama…'}</p>}

      {term && (
        <div className="tm-term">
          <TerminalPane spec={term} onClose={() => setTerm(null)} />
        </div>
      )}
      {term && <p className="tm-note">Press Open sign-in page when it shows (it opens in your own browser, also when Taskdesk runs on a server) and enter the code there if one is shown. The tour goes on by itself when the model is ready.</p>}
      {note && <p className="tm-note">{note}</p>}
    </div>
  );
}
