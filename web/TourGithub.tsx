// The tour's optional GitHub step (first start, after the model): the same device-code sign-in as the setup
// checklist's GitHub item (`POST /api/github/login`, a terminal in the card), so agents can clone, push and open pull
// requests as the person. Skippable: "Skip for now" marks the item Later on the checklist. A working `gh` login ticks
// the item by itself (the checklist's own check, server/routes/setup.ts); the step checks again every 3 s.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.ts';
import { I } from './icons.tsx';
import { StarTick } from './StarPrompt.tsx';
import type { TermSpec } from './Terminal.tsx';
import { TourSignIn } from './TourSignIn.tsx';
import { reserveLoginTab } from './tourSignIn.ts';

/** `onKeys`: true while the terminal has the keys (the tour's own keys rest). `onLogin`: the GitHub login once known. */
export function ConnectGithub({ onKeys, onLogin }: { onKeys: (on: boolean) => void; onLogin: (login: string | null) => void }) {
  const [login, setLogin] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  const [term, setTerm] = useState<TermSpec | null>(null);
  const [tab, setTab] = useState<Window | null>(null);
  const [showTerminal, setShowTerminal] = useState(false);
  const cancel = useRef<(() => void) | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [star, setStar] = useState(true);

  useEffect(() => onKeys(showTerminal && !!term && !login), [showTerminal, term, login, onKeys]);
  useEffect(() => onLogin(login), [login, onLogin]);

  // The checklist's GitHub item: done (and its detail, the login) once `gh` is signed in.
  const look = useCallback(() => {
    void api.setupItems()
      .then((c) => {
        const gh = c.items.find((i) => i.id === 'github');
        setLogin(gh?.state === 'done' ? gh.detail || 'Signed in' : null);
        setChecked(true);
      })
      .catch(() => setChecked(true));
  }, []);
  useEffect(() => {
    look();
    const t = setInterval(look, 3000);
    return () => clearInterval(t);
  }, [look]);

  // G signs in, like the button (the tour's own keys still go to Back, Skip and Continue).
  useEffect(() => {
    if (term || login || !checked) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'g' || e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement | null)?.tagName === 'INPUT') return;
      e.preventDefault();
      signIn();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  const signIn = (terminal = false) => {
    setNote(null);
    const nextTab = terminal ? null : reserveLoginTab();
    setTab(nextTab);
    setShowTerminal(terminal);
    setTerm({ id: '', label: 'GitHub: sign in' });
    api.githubLogin(star, false)
      .then((r) => setTerm({ id: r.terminalId, label: 'GitHub: sign in' }))
      .catch((e) => {
        nextTab?.close();
        setTerm(null);
        setNote((e as Error).message);
      });
  };

  const reset = () => {
    cancel.current?.();
    tab?.close();
    setTab(null);
    setTerm(null);
    setShowTerminal(false);
  };

  if (!checked) return <p className="muted">Checking…</p>;
  if (login)
    return (
      <ul className="tour-checks">
        <li className="tour-check ok">
          <span className="tour-check-mark">
            <I.check />
          </span>
          <span className="tour-check-text">
            <b>GitHub</b>
            <span>{login}</span>
          </span>
        </li>
      </ul>
    );
  return (
    <div className="tm-step">
      {!term ? (
        <div className="tm-actions">
          <button type="button" className="btn primary" onClick={() => signIn()} title="Sign in to GitHub (G)">
            Sign in to GitHub <kbd>G</kbd>
          </button>
        </div>
      ) : (
        <TourSignIn provider="github" spec={term} tab={tab} terminal={showTerminal} cancel={cancel} onConnected={look} onRetry={reset} />
      )}
      {!term && <StarTick on={star} onChange={setStar} />}
      <details className="tm-alternatives">
        <summary>Other ways to sign in</summary>
        <button type="button" className="btn sm" disabled={showTerminal} onClick={() => term ? setShowTerminal(true) : signIn(true)}>Use a terminal</button>
      </details>
      {note && <p className="tm-note">{note}</p>}
    </div>
  );
}
