// Model picker for every provider: grouped by provider, with search and a typed model id (any OpenRouter or local model).
import { Logo } from './Logo.tsx';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, type EngineCaps, type Model, type ProviderStatus, type Task } from './api.ts';
import {
  AUTO_PICK,
  formatModelName,
  isAutoPick,
  parseSavedDefault,
  serializeSavedDefault,
  type ModelPick,
  type SavedDefault,
} from './defaultModel.ts';
import { I } from './icons.tsx';
import { getLang, translate, useT } from './i18n.ts';

export type Pick = ModelPick;
export { AUTO_PICK, isAutoPick };

const key = (p: Pick) => `${p.provider}\u0000${p.model}`;
const AUTO_ROW = { provider: 'auto', id: 'auto', label: 'Automatic', typed: false }; // i18n-ignore: translated where shown

/** "Opus 5.5", "qwen3-coder · OpenRouter": what a task runs on, short. */
export function modelName(models: Model[], providers: ProviderStatus[], p: Pick) {
  return formatModelName(models, providers, p);
}

export function ModelPicker({
  models,
  providers,
  current,
  onPick,
  onClose,
  only,
  auto,
  className = 'pick right',
}: {
  models: Model[];
  providers: ProviderStatus[];
  current: Pick;
  onPick: (p: Pick) => void;
  onClose: () => void;
  /** Show only this provider. */
  only?: string;
  /** Offer "Automatic" first (New task, New tasks use). */
  auto?: boolean;
  className?: string;
}) {
  const tr = useT();
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const name = (id: string) => providers.find((p) => p.id === id)?.name ?? id;
  const ready = (id: string) => providers.find((p) => p.id === id)?.ready !== false;

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = models.filter((m) => (!only || m.provider === only) && (!needle || `${m.label} ${m.id} ${name(m.provider)}`.toLowerCase().includes(needle)));
    // Only the first models of a big list (OpenRouter has hundreds) until the person searches.
    const per = new Map<string, number>();
    const shown = needle ? list.slice(0, 80) : list.filter((m) => (per.set(m.provider, (per.get(m.provider) ?? 0) + 1), per.get(m.provider)! <= (only ? 60 : 8)));
    // Every provider as an equal (vendors.ts): ready ones first, then by name; the service lists Claude first.
    const rank = (id: string) => (ready(id) ? 0 : 1);
    shown.sort((x, y) => rank(x.provider) - rank(y.provider) || name(x.provider).localeCompare(name(y.provider)));
    // A typed id the lists do not have: use it on the provider in view (or the one of the current model).
    const target = only ?? (current.provider && current.provider !== 'claude' ? current.provider : providers.find((p) => p.id !== 'claude')?.id);
    const typed =
      q.trim() && target && target !== 'claude' && !models.some((m) => m.provider === target && m.id === q.trim()) && /^[\w.:/@-]+$/.test(q.trim())
        ? [{ provider: target, id: q.trim(), label: tr('Use “{id}”', { id: q.trim() }), typed: true }]
        : [];
    const listed = [...(auto && !only && (!needle || 'automatic auto'.includes(needle)) ? [AUTO_ROW] : []), ...shown.map((m) => ({ ...m, typed: false }))];
    // The typed id first only when the lists have nothing like it.
    return listed.length ? [...listed, ...typed] : typed;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [models, providers, q, only, auto, current.provider, tr]);

  useEffect(() => {
    const i = rows.findIndex((r) => key({ provider: r.provider, model: r.id }) === key(current));
    setActive(q ? 0 : Math.max(0, i));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, rows.length]);
  useEffect(() => {
    listRef.current?.querySelector('.pick-row.on')?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  let last = '';
  return (
    <div className={className} role="dialog" aria-label={tr('Choose a model')} onMouseDown={(e) => e.stopPropagation()}>
      <input
        autoFocus
        className="pick-search"
        placeholder={only && only !== 'claude' ? tr('Search models, or type a model id') : tr('Search models')}
        value={q}
        spellCheck={false}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') setActive((a) => Math.min(rows.length - 1, a + 1));
          else if (e.key === 'ArrowUp') setActive((a) => Math.max(0, a - 1));
          else if (e.key === 'Enter') {
            const r = rows[active];
            if (r) onPick({ provider: r.provider, model: r.id });
          } else if (e.key === 'Escape') onClose();
          else return;
          e.preventDefault();
          e.stopPropagation();
          e.nativeEvent.stopImmediatePropagation();
        }}
      />
      <div className="pick-list" ref={listRef}>
        {rows.length === 0 && <div className="pick-empty">{tr('No model matches.')}</div>}
        {rows.map((r, i) => {
          const head = !only && !r.typed && r.provider !== 'auto' && r.provider !== last ? name(r.provider) : null;
          if (!r.typed) last = r.provider;
          return (
            <div key={`${r.typed ? 't' : ''}${r.provider}/${r.id}`}>
              {head && (
                <div className="pick-section">
                  {(() => { const kind = providers.find((x) => x.id === r.provider)?.kind ?? (r.provider === 'claude' ? 'claude' : undefined); return kind ? <Logo kind={kind} size={13} /> : null; })()}
                  {head}
                  {!ready(r.provider) && <span className="pick-warn"> · {tr('not ready')}</span>}
                </div>
              )}
              <button type="button" className={`pick-row ${i === active ? 'on' : ''}`} onMouseEnter={() => setActive(i)} onClick={() => onPick({ provider: r.provider, model: r.id })}>
                <span className="pick-name">{r.provider === 'auto' ? tr(r.label) : r.label}</span>
                {r.provider === 'auto' && <span className="pick-path">{tr('Your subscriptions, strong or fast model per task')}</span>}
                {!r.typed && r.label !== r.id && r.id && r.provider !== 'claude' && r.provider !== 'auto' && <span className="pick-path">{r.id}</span>}
                {key({ provider: r.provider, model: r.id }) === key(current) && (
                  <span className="pick-check">
                    <I.check />
                  </span>
                )}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// Models and providers, loaded once for NewSession, the chat, the panel and the footer (refresh() after a change).
const DEFAULT_KEY = 'default-model';
const readSaved = (): SavedDefault | null => {
  try {
    return parseSavedDefault(localStorage.getItem(DEFAULT_KEY));
  } catch {
    return null;
  }
};
const writeSaved = (s: SavedDefault) => {
  try {
    localStorage.setItem(DEFAULT_KEY, JSON.stringify(s));
  } catch {
    // storage blocked
  }
};

let saved: SavedDefault | null = readSaved();
let cache: { models: Model[]; providers: ProviderStatus[]; use: Pick | null; loaded: boolean } = {
  models: [],
  providers: [],
  use: saved?.use ?? null,
  loaded: false,
};
let useRev = 0;
let loading: Promise<void> | null = null;
const subs = new Set<() => void>();
const notify = () => subs.forEach((f) => f());

function persistUse(use: Pick) {
  saved = serializeSavedDefault(use, cache.models, cache.providers, saved);
  writeSaved(saved);
}

/** Update the cached default model immediately (when changed in ⇧A) so NewSession never flashes the old default. */
export function setCachedUse(use: Pick) {
  useRev++;
  cache = { ...cache, use };
  persistUse(use);
  notify();
}

/** Current revision of the cached default (for callers that fetch providers directly and want to seed the cache). */
export const modelsUseRev = () => useRev;

/** Share freshly loaded models/providers (e.g. from ModelsPage) into the global cache. */
export function seedModels(models: Model[], providers: ProviderStatus[], use?: Pick | null, rev?: number) {
  const nextUse = rev !== undefined && rev !== useRev ? cache.use : (use ?? cache.use);
  cache = { models, providers, use: nextUse, loaded: true };
  if (nextUse) persistUse(nextUse);
  notify();
}

/** Fast check of the person's default model via /api/settings (~2 ms, no live provider subprocesses). */
export function syncDefaultModel() {
  const rev = useRev;
  return api
    .settings()
    .then((s) => {
      if (rev !== useRev) return;
      const next = s.use ?? AUTO_PICK;
      const changed = !cache.use || cache.use.provider !== next.provider || cache.use.model !== next.model;
      cache = { ...cache, use: next };
      persistUse(next);
      if (changed) notify();
      if (!isAutoPick(next) && cache.providers.length > 0 && !cache.providers.some((p) => p.id === next.provider)) {
        void refreshModels();
      }
    })
    .catch(() => {});
}

export function refreshModels() {
  const rev = useRev;
  // Fast path on cold start: GET /api/settings returns `use` right away while GET /api/providers checks live status.
  void api
    .settings()
    .then((s) => {
      if (rev !== useRev) return;
      const next = s.use ?? AUTO_PICK;
      const changed = !cache.use || cache.use.provider !== next.provider || cache.use.model !== next.model;
      cache = { ...cache, use: next };
      persistUse(next);
      if (changed) notify();
    })
    .catch(() => {});
  loading = Promise.all([api.models(), api.providers()])
    .then(async ([models, r]) => {
      // On a fresh server start, providerStatus() populates Antigravity's model list and invalidates modelCache,
      // so the parallel api.models() call may have missed its model labels. Re-fetch once if needed.
      const needAgyModels = r.providers.some((p) => p.kind === 'antigravity' && p.ready && !models.some((m) => m.provider === p.id && m.id));
      const finalModels = needAgyModels ? await api.models().catch(() => models) : models;
      const nextUse = rev === useRev ? (r.use ?? AUTO_PICK) : cache.use;
      cache = { models: finalModels, providers: r.providers, use: nextUse, loaded: true };
      if (nextUse) persistUse(nextUse);
      notify();
    })
    .catch(() => {
      loading = null;
    });
  return loading;
}

/** Can the task's provider do this (its engine's caps, server/engines.ts)? Before the list loads, or from an older
 *  server: Claude can, others cannot. Not a hook: reads the cache the hook keeps fresh. */
export function providerCan(id: string | undefined, cap: Exclude<keyof EngineCaps, 'label'>): boolean {
  const p = cache.providers.find((x) => x.id === (id || 'claude'));
  if (!p) return (id || 'claude') === 'claude';
  return p.caps ? p.caps[cap] : p.engine === 'claude';
}

/** The cached models, providers, label helpers, and the default for new tasks (null only before first load). */
export function useModels() {
  const [, tick] = useState(0);
  useEffect(() => {
    const f = () => tick((n) => n + 1);
    subs.add(f);
    if (!loading) void refreshModels();
    return () => void subs.delete(f);
  }, []);
  return {
    models: cache.models,
    providers: cache.providers,
    use: cache.use,
    loaded: cache.loaded,
    providerKind: (id?: string) => cache.providers.find((p) => p.id === (id || 'claude'))?.kind ?? (saved && saved.use.provider === (id || 'claude') ? saved.providerKind : undefined),
    label: (p: Pick) => formatModelName(cache.models, cache.providers, p, saved),
    taskLabel: (t: { provider?: string; model: string; route?: { pick: string } | null }) => {
      const name = formatModelName(cache.models, cache.providers, { provider: t.provider || 'claude', model: t.model }, saved);
      // Automatic: the model it runs on now, always ("Sonnet 5.5 · Auto"); "Automatic · picking…" for the 2 s before.
      if (!t.route || (t.provider && t.provider !== 'claude')) return name;
      return t.route.pick === 'pending' ? translate(getLang(), 'Automatic · picking…') : `${name} · Auto`;
    },
  };
}

/** What the task runs on; a click opens "Model of this task" (⌘K → Model). */
export function ModelLabel({ task, button }: { task: Task; button?: boolean }) {
  const tr = useT();
  const { taskLabel, providerKind } = useModels();
  const text = taskLabel(task);
  // The provider's small logo in front of the name, so Claude, Codex, Gemini … tell apart at a glance.
  const logo = <Logo kind={providerKind(task.provider) ?? (task.provider || 'claude')} size={12} />;
  if (!button) return <span className="model-label">{logo}{text}</span>;
  return (
    <button type="button" className="link-btn model-btn" data-tip={tr('Change the model of this task · ⌘K → Model')} onClick={() => window.dispatchEvent(new CustomEvent('taskdesk:cmd', { detail: 'model' }))}>
      {logo}
      {text}
    </button>
  );
}
