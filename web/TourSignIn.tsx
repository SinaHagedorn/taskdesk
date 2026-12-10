import { CopySignInLink } from './CopySignInLink.tsx';
import { useEffect, useRef, useState } from 'react';
import { wsUrl } from './api.ts';
import { TerminalPane, type TermSpec } from './Terminal.tsx';
import { tourSignIn, type BrowserProvider } from './tourSignIn.ts';
import { useT } from './i18n.ts';
import { Button } from './ui.tsx';
import { buttonClass } from './ui/classes.ts';

export function TourSignIn({ provider, spec, tab, terminal, openAutomatically = true, cancel, onConnected, onRetry }: {
  provider: BrowserProvider;
  spec: TermSpec;
  tab: Window | null;
  terminal: boolean;
  openAutomatically?: boolean;
  cancel: React.RefObject<(() => void) | null>;
  onConnected: () => void;
  onRetry: () => void;
}) {
  const tr = useT();
  const [link, setLink] = useState<ReturnType<typeof tourSignIn>>(null);
  const [exit, setExit] = useState<number | null>(null);
  const [disconnected, setDisconnected] = useState(false);
  const [code, setCode] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const preferTerminal = useRef(terminal);
  preferTerminal.current = terminal;
  const socket = useRef<WebSocket | null>(null);

  useEffect(() => {
    if (!spec.id) return;
    let output = '';
    let opened = false;
    let finished = false;
    let deviceStarted = false;
    const ws = new WebSocket(wsUrl(`/pty/${spec.id}`));
    socket.current = ws;
    cancel.current = () => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'stop' }));
    };
    ws.onmessage = (e) => {
      const msg = JSON.parse(e.data);
      if (typeof msg.data === 'string') {
        output = (output + msg.data).slice(-20_000);
        const signin = tourSignIn(output, provider);
        if (signin) {
          setLink(signin);
          if (signin.startDevicePrompt && !deviceStarted && !preferTerminal.current) {
            deviceStarted = true;
            ws.send(JSON.stringify({ type: 'input', data: '\r' }));
          }
          if (openAutomatically && !opened && !preferTerminal.current && (tab || navigator.userAgent.includes('Electron'))) {
            opened = true;
            if (tab && !tab.closed) tab.location.href = signin.url;
            else if (!tab) window.open(signin.url, '_blank', 'noopener');
          }
        }
      }
      if (msg.type === 'exit') {
        finished = true;
        setExit(msg.code);
        if (msg.code === 0) onConnected();
        if (!opened) tab?.close();
      }
    };
    ws.onclose = () => {
      if (!finished) setDisconnected(true);
      if (!opened) tab?.close();
    };
    return () => {
      ws.onclose = null;
      ws.close();
      socket.current = null;
      cancel.current = null;
      if (!opened) tab?.close();
    };
  }, [provider, spec.id, tab, openAutomatically, cancel, onConnected]);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const value = code.trim();
    if (!value || /[\u0000-\u0020\u007f]/.test(value) || socket.current?.readyState !== WebSocket.OPEN) return;
    socket.current.send(JSON.stringify({ type: 'input', data: value + '\r' }));
    setCode('');
    setSubmitted(true);
  };

  return (
    <>
      {exit === 0 ? (
        <p className="tm-note" role="status">{tr('Sign-in complete. Checking your connection…')}</p>
      ) : exit !== null || disconnected ? (
        <div className="tm-actions">
          <p className="tm-note" role="alert">{tr('Sign-in didn’t finish. You can try again.')}</p>
          <Button size="sm" onClick={onRetry}>{tr('Try again')}</Button>
        </div>
      ) : link ? (
        <>
          <div className="tm-actions">
            <a className={buttonClass("primary")} href={link.url} target="_blank" rel="noreferrer" data-here="">{tr('Open sign-in page')}</a>
            <CopySignInLink key={link.url} url={link.url} />
            {link.code && <CopySignInLink key={link.code} code={link.code} />}
          </div>
          <p className="tm-note">{link.code ? tr('Enter this one-time code on the sign-in page.') : tr('Finish signing in in your browser. Taskdesk checks the connection automatically.')}</p>
          {link.pasteCode && (
            <details className="tm-alternatives">
              <summary>{tr('Use a sign-in code instead')}</summary>
              <form className="tm-row" onSubmit={submit}>
                <input aria-label={tr('Authorization code')} placeholder={tr('Code from the sign-in page')} autoComplete="off" spellCheck={false} type="password" value={code} onChange={(e) => setCode(e.target.value)} />
                <Button disabled={!code.trim()}>{submitted ? tr('Send again') : tr('Confirm code')}</Button>
              </form>
            </details>
          )}
        </>
      ) : (
        <p className="tm-note" role="status">{tr('Getting your sign-in link…')}</p>
      )}
      {terminal && spec.id && (
        <div className="tm-term"><TerminalPane key={spec.id} spec={spec} onClose={onRetry} /></div>
      )}
    </>
  );
}
