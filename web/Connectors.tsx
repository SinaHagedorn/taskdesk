// ⇧M: which connectors (MCP servers) the sessions in a folder get. Each session starts its own copy of every local
// connector, so a folder that gets only what it needs saves memory.
import { useEffect, useState } from 'react';
import { api, type ConnectorSettings, type McpRule } from './api.ts';
import { I } from './icons.tsx';
import { here } from './mode.ts';
import { isMultiplayer } from './team.ts';
import { CloseButton, Surface } from './surface.tsx';
import { ConnectorCatalog } from './ConnectorCatalog.tsx';
import type { CatalogEntry } from './connectorCatalog.ts';
import { Notice } from "./ui.tsx";

function Chips({ all, on, onToggle }: { all: ConnectorSettings['servers']; on: string[]; onToggle: (name: string) => void }) {
  const missing = on.filter((n) => !all.some((s) => s.name === n));
  return (
    <div className="mcp-chips">
      {all.map((s) => (
        <button
          type="button"
          key={s.name}
          className={`mcp-chip ${on.includes(s.name) ? 'on' : ''}`}
          title={s.local ? `${s.name}: runs on ${here()}, one process per session` : `${s.name}: remote, no process on ${here()}`}
          onClick={() => onToggle(s.name)}
        >
          {on.includes(s.name) && <I.check />}
          {s.name}
          {s.local && <span className="mcp-local">local</span>}
        </button>
      ))}
      {missing.map((n) => (
        <button type="button" key={n} className="mcp-chip on missing" title={`${n} is not in Claude Code any more`} onClick={() => onToggle(n)}>
          {n} <span className="mcp-local">gone</span>
        </button>
      ))}
    </div>
  );
}

const toggle = (list: string[], name: string) => (list.includes(name) ? list.filter((n) => n !== name) : [...list, name]);

/** Server mode: connectors that need a browser sign-in. The Connectors page (⇧L) signs in with one click; else
 * `taskdesk login <name>` runs in a terminal on the server, the browser (on the person's computer or phone) ends on a
 * localhost page that does not load there, and its address finishes the sign-in here. */
function ServerSignIn({ onTerminal }: { onTerminal: (terminalId: string, label: string) => void }) {
  const [url, setUrl] = useState('');
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const finish = () => {
    if (!url.trim() || busy) return;
    setBusy(true);
    api
      .oauthCallback(url)
      .then((r) => {
        setNote({ ok: r.ok, text: r.message });
        if (r.ok) setUrl('');
      })
      .catch((e) => setNote({ ok: false, text: (e as Error).message }))
      .finally(() => setBusy(false));
  };
  return (
    <div className="mcp-signin">
      <div className="mcp-rule-head">
        <span className="mcp-folder-label">Sign in to a connector</span>
      </div>
      {isMultiplayer() && (
        <p className="acct-note">
          Easiest: the Connectors page (<kbd>⇧L</kbd>), then Sign in or Sign in again on the connector. Or in a terminal:
        </p>
      )}
      <ol className="mcp-steps">
        <li>
          <span className="mcp-step-row">
            <button type="button" className="btn sm mcp-open" onClick={() => api.openTerminal('~').then((r) => onTerminal(r.terminalId, 'taskdesk login <name>. Keep it open; ⇧M again to paste the address'))}>
              <I.terminal /> Open a terminal on this server
            </button>
            <span>
              then run <code>taskdesk login &lt;name&gt;</code> with the connector's name.
            </span>
          </span>
        </li>
        <li>Open the link it shows on this device and sign in.</li>
        <li>
          The browser ends on a <code>localhost</code> page that does not load. Keep the terminal open, press <kbd>⇧M</kbd> again and paste that address:
          <span className="mcp-callback">
            <input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  finish();
                }
              }}
              placeholder="http://localhost:…/callback?code=…"
              spellCheck={false}
              aria-label="Address the browser ended on"
            />
            <button type="button" className="btn primary sm" disabled={!url.trim() || busy} onClick={finish}>
              {busy ? 'Finishing…' : 'Finish sign-in'}
            </button>
          </span>
        </li>
      </ol>
      {note && <Notice inline tone={note.ok ? 'neutral' : 'danger'}>{note.text}</Notice>}
    </div>
  );
}

export function Connectors({
  onClose,
  onSaved,
  server = false,
  onTerminal,
  onConnect,
}: {
  onClose: () => void;
  onSaved: (message: string) => void;
  server?: boolean;
  onTerminal?: (terminalId: string, label: string) => void;
  /** Connect a service from the list: here a short agent task does it (a Mac or a server for one person). */
  onConnect?: (e: CatalogEntry) => Promise<void>;
}) {
  const [connecting, setConnecting] = useState<string | null>(null);
  const [data, setData] = useState<ConnectorSettings | null>(null);
  const [rules, setRules] = useState<McpRule[]>([]);
  const [def, setDef] = useState<string[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api
      .connectors()
      .then((d) => {
        setData(d);
        setRules(d.rules);
        setDef(d.default);
      })
      .catch((e) => setError((e as Error).message));
  }, []);

  // Instant: closes and says so at once; the save runs in the background, a failure is flashed.
  const save = () => {
    onSaved('Connectors saved. Sessions use them from their next turn.');
    api
      .saveConnectors({ rules: rules.filter((r) => r.folder.trim()), default: def })
      .catch((e) => onSaved(`Could not save the connectors: ${(e as Error).message}`));
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) save();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const all = data?.servers ?? [];
  const local = (names: string[] | null) => (names ? names : all.map((s) => s.name)).filter((n) => all.some((s) => s.name === n && s.local)).length;
  const setRule = (i: number, r: Partial<McpRule>) => setRules((rs) => rs.map((x, j) => (j === i ? { ...x, ...r } : x)));

  return (
      <Surface onClose={onClose} className="mcp-dialog">
        <div className="mpage-head">
          <h2>{onConnect ? "Connectors" : "Connectors per folder"}</h2>
          <span className="mrow-fill" />
          <button type="button" className="btn sm ghost" onClick={() => setRules((rs) => [...rs, { folder: '', servers: [] }])} data-tip="Give a folder only the connectors it needs; the longest matching folder wins">
            <I.plus /> Add folder
          </button>
        </div>
        {error && <Notice tone="danger" inline>{error}</Notice>}
        {onConnect && (
          <ConnectorCatalog
            connected={(data?.servers ?? []).map((s) => s.name)}
            busy={connecting}
            onConnect={(e) => {
              setConnecting(e.id);
              void onConnect(e).finally(() => setConnecting(null));
            }}
          />
        )}
        <div className="mgroup-head">Per folder</div>
        <div className="mgroup">
          {rules.map((r, i) => (
            <div className="mrow" key={i}>
              <div className="mrow-main">
                <I.folder />
                <input
                  className="mcp-folder"
                  value={r.folder}
                  placeholder="~/Code/project (and every folder in it)"
                  autoFocus={!r.folder}
                  onChange={(e) => setRule(i, { folder: e.target.value })}
                />
                <span className="mrow-usage">
                  {r.servers.length} on · {local(r.servers)} local
                </span>
                <button type="button" className="icon-btn sm" data-tip="Remove this folder" aria-label="Remove this folder" onClick={() => setRules((rs) => rs.filter((_, j) => j !== i))}>
                  <I.close />
                </button>
              </div>
              <Chips all={all} on={r.servers} onToggle={(n) => setRule(i, { servers: toggle(r.servers, n) })} />
            </div>
          ))}
          <div className="mrow">
            <div className="mrow-main">
              <span className="set-label">Every other folder</span>
              <span className="mrow-usage">{def ? `${def.length} on · ${local(def)} local` : `all ${all.length} · ${local(null)} local`}</span>
              <label className="mcp-all">
                <input type="checkbox" checked={!def} onChange={(e) => setDef(e.target.checked ? null : all.map((s) => s.name))} />
                All
              </label>
            </div>
            {def && <Chips all={all} on={def} onToggle={(n) => setDef(toggle(def, n))} />}
          </div>
        </div>
        {server && data && all.length === 0 && (
          <p className="acct-note">
            No connectors on this server yet. Add them with <code>taskdesk add &lt;name&gt;</code> in a terminal on the server (<code>taskdesk search</code> lists them); they show here after that.
          </p>
        )}
        {server && onTerminal && <ServerSignIn onTerminal={onTerminal} />}
        <div className="dialog-bar">
          <span style={{ flex: 1 }} />
          <button type="button" className="btn ghost" onClick={onClose}>
            Cancel <kbd>esc</kbd>
          </button>
          <button type="button" className="btn primary" disabled={!data} onClick={save}>
            Save <kbd>⌘↵</kbd>
          </button>
        </div>
    </Surface>
  );
}
