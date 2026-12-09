// "Install what Taskdesk needs" (the welcome tour's install step, server/installer.ts): one calm list instead of a
// terminal. Each item shows a spinner while it installs and a tick when it is there; items already there are ticked at
// once. A progress bar and one line say what happens now; the installers' own output stays behind "Details". An item
// that failed says why, with Retry. A fresh computer has nothing installed: without this step the tester did not know
// Claude Code was being installed, and the sign-in failed because it was not there yet.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type InstallItem, type InstallStatus } from './api.ts';
import { I } from './icons.tsx';
import { Button, Spinner } from './ui/parts.tsx';

/** `only`: just these items (the model step installs Claude Code alone). `onStatus`: every status, for the tour.
 *  `onReady`: once, when the items shown turn ready (never again on every poll).
 *  `enterStarts`: Enter installs too (the install step, where Install is the screen's main action). */
export function InstallList({ only, onStatus, onReady, autoStart = false, enterStarts = false }: { only?: InstallItem['id'][]; onStatus?: (s: InstallStatus) => void; onReady?: () => void; autoStart?: boolean; enterStarts?: boolean }) {
  const [st, setSt] = useState<InstallStatus | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [asked, setAsked] = useState(false);
  const shown = st ? { ...st, items: st.items.filter((i) => !only || only.includes(i.id)) } : null;
  const ready = !!shown && shown.items.every((i) => i.state === 'present' || i.state === 'done');

  const look = useCallback(() => {
    api.installStatus().then((s) => {
      setSt(s);
      setErr(null);
    }).catch((e) => setErr((e as Error).message));
  }, []);
  useEffect(look, [look]);
  // While it runs: every second, so the ticks come in as they happen; else every 5 s (an outside agent may install).
  useEffect(() => {
    const t = setInterval(look, st?.running ? 1000 : 5000);
    return () => clearInterval(t);
  }, [look, st?.running]);
  useEffect(() => {
    if (shown) onStatus?.(shown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st]);
  const wasReady = useRef(false);
  useEffect(() => {
    if (ready && !wasReady.current) onReady?.();
    wasReady.current = ready;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  const start = useCallback(() => {
    setAsked(true);
    setErr(null);
    api.install(only).then(setSt).catch((e) => setErr((e as Error).message));
  }, [only]);
  useEffect(() => {
    if (autoStart && shown && !ready && !shown.running && !asked) start();
  }, [autoStart, shown, ready, asked, start]);

  // I installs, as the button (R retries after a failure; Enter too with `enterStarts`); the tour's own keys do the rest.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement | null)?.tagName === 'INPUT') return;
      const k = e.key.toLowerCase();
      if ((k === 'i' || k === 'r' || (enterStarts && k === 'enter' && !e.shiftKey)) && shown && !ready) {
        e.preventDefault();
        // Before the tour's own handler on the same window (it would go on to the next screen).
        e.stopImmediatePropagation();
        if (!shown.running) start();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [shown, ready, start, enterStarts]);

  if (!shown) return err ? <p className="tm-note" role="alert">{err}</p> : <p className="muted">Checking this computer…</p>;
  const failed = shown.items.some((i) => i.state === 'failed');
  const missing = shown.items.filter((i) => i.state === 'missing' || i.state === 'failed').length;
  const pct = Math.round(progressOf(shown.items) * 100);
  return (
    <div className="ti">
      <ul className="tour-checks" aria-label="What Taskdesk needs">
        {shown.items.map((i) => (
          <li key={i.id} className={`tour-check ${markOf(i)}`}>
            <span className="tour-check-mark">
              {i.state === 'running' ? <Spinner size="sm" label={`Installing ${i.title}`} /> : i.state === 'present' || i.state === 'done' ? <I.check /> : i.state === 'failed' ? '!' : null}
            </span>
            <span className="tour-check-text">
              <b>{i.title}</b>
              <span>{lineOf(i)}</span>
            </span>
          </li>
        ))}
      </ul>
      <div className="ti-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Install progress">
        <div className="coach-bar">
          <div style={{ width: `${pct}%` }} />
        </div>
        <p className="tm-note" role="status">{ready ? 'Everything is installed.' : shown.running ? `${nowOf(shown.items)} This takes a minute or two.` : failed ? 'Something did not install. Check the internet connection, then try again.' : `${missing} of ${shown.items.length} to install. Nothing needs an admin password.`}</p>
      </div>
      {!ready && !shown.running && (
        <div className="tm-actions">
          <Button variant="primary" kbd={enterStarts ? '↵' : failed ? 'R' : 'I'} onClick={start} tip={failed ? 'Try again (R)' : 'Install what is missing (I)'}>
            {failed ? 'Retry' : missing === shown.items.length ? 'Install' : 'Install the rest'}
          </Button>
        </div>
      )}
      {err && <p className="tm-note" role="alert">{err}</p>}
      {shown.log && (
        <details className="tm-alternatives">
          <summary>Details</summary>
          <pre className="ti-log">{shown.log.trim()}</pre>
        </details>
      )}
    </div>
  );
}

const markOf = (i: InstallItem) => (i.state === 'present' || i.state === 'done' ? 'ok' : i.state === 'failed' ? 'bad' : 'warn');
function lineOf(i: InstallItem): string {
  if (i.state === 'present') return 'Already on this computer';
  if (i.state === 'done') return 'Installed';
  if (i.state === 'running') return 'Installing now…';
  if (i.state === 'waiting') return 'Next in line';
  if (i.state === 'failed') return i.error || 'Did not install.';
  return i.about;
}
/** The same rule as the server's progressOf (server/installer.ts), for the items shown. */
function progressOf(items: InstallItem[]): number {
  if (!items.length) return 1;
  return items.reduce((s, i) => s + (i.state === 'present' || i.state === 'done' ? 1 : i.state === 'running' ? 0.5 : 0), 0) / items.length;
}
function nowOf(items: InstallItem[]): string {
  const run = items.find((i) => i.state === 'running');
  return run ? `Installing ${run.title}.` : 'Starting.';
}
