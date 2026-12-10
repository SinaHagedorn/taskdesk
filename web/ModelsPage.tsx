// ⇧A on a shared server: Models, a two-pane page. The head (Refresh, Add provider · A), then one short card with the
// general options (the preferred model, how Automatic leans, Your order or Most room left); below a list of the vendors
// on the left (Claude accounts, Google, OpenAI, open source; vendors.ts): only vendors with something in them. The
// vendors with a ready subscription come first, numbered in the order Automatic tries them, and are dragged there to
// change it (DragList.tsx); the rest follow below a divider, Claude first, then ready ones, then by name
// (`vendorOrder`), each with its count and a red dot while one of it is limited. The right side shows only the picked vendor (J/K or
// ↑/↓; below 720 px the list is a column of logos). Each provider and account there is a ProviderCard, the same card as
// on a computer (AccountSwitch): its status badge, plan, status line, usage bars and ⋯ menu (order, cap, sharing, key,
// edit, remove). Add provider opens the wizard (ProviderWizard.tsx), Claude among the others.
import { I } from './icons.tsx';
import { type KeyboardEvent, useCallback, useEffect, useRef, useState } from 'react';
import { record } from './undo.ts';
import { api, logoKey, signsIn, urlEditable, type Model, type ProviderKind, type ProviderStatus, type RouteMode, type TeamAccount, type Use } from './api.ts';
import { OrderChoice, TopLabel, useSubscriptionOrder } from './SubscriptionOrder.tsx';
import { DragList, RankMark } from './DragList.tsx';
import { roomOf } from './suborder.ts';
import { KIND_INFO, UsageBars, WinBars, resetText } from './dialogs.tsx';
import { ProviderCard } from './ProviderCard.tsx';
import { ProviderWizard } from './ProviderWizard.tsx';
import { Logo } from './Logo.tsx';
import { ModelPicker } from './ModelPicker.tsx';
import { AUTO_PICK, isAutoPick, modelName, modelsUseRev, refreshModels, seedModels, setCachedUse, useModels } from './Models.tsx';
import { AddAccount, Sharing, typing, useKeys } from './Team.tsx';
import { amAdmin, moveInOrder, myId, sortByRank } from './team.ts';
import { CloseButton, Embedded, Surface } from './surface.tsx';
import { rowMenuOpen, type Item } from './RowMenu.tsx';
import { t, useT } from './i18n.ts';
import { NO_PROVIDER, byVendor, providerGroups, providerLimit, providerWins, vendorOf, vendorOrder, type Section } from './vendors.ts';
import { Badge, Button, Chip, Dot, Notice, Segmented } from "./ui.tsx";
import { SetTitle } from './Settings.tsx';

/** Automatic's modes (server/modelroute.ts, RouteMode). */
const ROUTE_MODE_INFO: Record<RouteMode, { label: string; tip: string }> = {
  economy: { label: 'Economy', tip: 'More tasks on the fast model (Sonnet, the Codex default, Gemini Flash): only clearly hard work gets the strong one' }, // i18n-ignore: translated where shown
  balanced: { label: 'Balanced', tip: 'The fast model only when the router is sure the task is small; in doubt the strong one (Opus, the most capable GPT, Gemini Pro)' }, // i18n-ignore: translated where shown
  quality: { label: 'Quality', tip: 'Every task on the strong model (Opus, the most capable GPT, Gemini Pro)' }, // i18n-ignore: translated where shown
};

/** claude.ai's usage page: extra usage and, when the plan has them, free limit resets (no API has either). */
const CLAUDE_USAGE_URL = 'https://claude.ai/settings/usage';
/** Opens it in the person's default browser (the desktop app hands window.open to the system). */

// The picker opens under its button; on a narrow window it moves left just enough to stay on the page.
function keepOnScreen(el: HTMLElement | null) {
  if (!el) return;
  el.style.left = '';
  const r = el.getBoundingClientRect();
  const over = r.right - (window.innerWidth - 8);
  if (over > 0) el.style.left = `${-Math.min(over, Math.max(0, r.left - 8))}px`;
}

export const openClaudeUsage = () => void window.open(CLAUDE_USAGE_URL, '_blank', 'noreferrer');

/** Extra usage in words: "Extra usage: off", "Extra usage: $12.50 of $50.00 used", "Extra usage: on"; empty when not known. */
export function extraText(x: NonNullable<TeamAccount['usage']>['extra'] | undefined): string {
  if (!x) return '';
  if (!x.enabled) return t('Extra usage: off');
  if (x.usedMinor === null) return t('Extra usage: on');
  const money = (n: number) => {
    try {
      return new Intl.NumberFormat(undefined, { style: 'currency', currency: x.currency ?? 'USD' }).format(n / 100);
    } catch {
      return `$${(n / 100).toFixed(2)}`;
    }
  };
  return x.limitMinor !== null ? t('Extra usage: {used} of {limit} used', { used: money(x.usedMinor), limit: money(x.limitMinor) }) : t('Extra usage: {used} used', { used: money(x.usedMinor) });
}

/** The text of an account's usage cap, e.g. "5 h 80 % · week 90 %"; empty when it has none. */
const capText = (cap: TeamAccount['cap']) =>
  [cap?.fiveHour ? `5 h ${cap.fiveHour} %` : '', cap?.sevenDay ? t('week {pct} %', { pct: cap.sevenDay }) : ''].filter(Boolean).join(' · ');

/** The usage cap of a Claude account: up to how much of each window its tasks use; then they go on with the next account. */
function CapForm({ a, onSave, onCancel }: { a: TeamAccount; onSave: (cap: { fiveHour: number | null; sevenDay: number | null }) => void; onCancel: () => void }) {
  const tr = useT();
  const [five, setFive] = useState(a.cap?.fiveHour ? String(a.cap.fiveHour) : '');
  const [week, setWeek] = useState(a.cap?.sevenDay ? String(a.cap.sevenDay) : '');
  const num = (v: string) => (v.trim() ? Number(v) : null);
  const bad = (v: string) => !!v.trim() && !(/^\d{1,2}$/.test(v.trim()) && Number(v) >= 1);
  const invalid = bad(five) || bad(week);
  const save = () => !invalid && onSave({ fiveHour: num(five), sevenDay: num(week) });
  const keys = (e: KeyboardEvent) => {
    if (e.key === 'Enter') (e.preventDefault(), save());
    if (e.key === 'Escape') (e.preventDefault(), e.stopPropagation(), onCancel());
  };
  return (
    <div className="mrow-form cap-form">
      <span className="muted small">{tr("Stop using this account at")}</span>
      <label>
        <input className="plain" inputMode="numeric" autoFocus value={five} onChange={(e) => setFive(e.target.value)} onKeyDown={keys} placeholder="–" aria-label={tr("5-hour cap in percent")} />
        {tr("% of 5 h")}
      </label>
      <label>
        <input className="plain" inputMode="numeric" value={week} onChange={(e) => setWeek(e.target.value)} onKeyDown={keys} placeholder="–" aria-label={tr("Weekly cap in percent")} />
        {tr("% of the week")}
      </label>
      <span className="mrow-fill" />
      <Button variant="ghost" size="sm" onClick={onCancel}>
        {tr("Cancel")}
      </Button>
      <Button variant="primary" size="sm" disabled={invalid} onClick={save} tip={tr("Empty: no cap, up to the limit")}>
        {tr("Save")}
      </Button>
    </div>
  );
}

function accountState(a: TeamAccount): { text: string; tone: '' | 'now' | 'bad' } | null {
  if (a.expired) return { text: t('Sign-in expired'), tone: 'bad' };
  if (!a.hasToken) return { text: t('No token'), tone: 'bad' };
  if (a.problem) return { text: t('Skipped'), tone: 'bad' };
  if (a.limitedUntil) return { text: t('Limited · {reset}', { reset: resetText(a.limitedUntil) }), tone: 'bad' };
  if (a.capped) return { text: a.capped.until ? t('At its cap · {reset}', { reset: resetText(a.capped.until) }) : t('At its cap'), tone: 'bad' };
  if (a.active) return { text: t('In use'), tone: 'now' };
  return null;
}

function providerState(p: ProviderStatus, limit: { resetsAt: number | null } | null): { text: string; tone: 'ok' | 'bad' } {
  if (!p.ready) return { text: t('Not ready'), tone: 'bad' };
  if (limit) return { text: limit.resetsAt ? t('Limited · {reset}', { reset: resetText(limit.resetsAt) }) : t('Limited'), tone: 'bad' };
  return { text: t('Ready'), tone: 'ok' };
}

/** `onSignIn`: opens a provider's own sign-in (Codex: ChatGPT, Antigravity: Google) in the app's terminal; it runs as
 * the person on a shared server. */
export function ModelsPage({ onClose, onSaved, onSignIn }: { onClose: () => void; onSaved: (message: string) => void; onSignIn?: (label: string, call: () => Promise<{ terminalId: string }>) => void }) {
  const tr = useT();
  const cached = useModels();
  const [accounts, setAccounts] = useState<TeamAccount[] | null>(null);
  const [providers, setProviders] = useState<ProviderStatus[]>(() => cached.providers);
  const [models, setModels] = useState<Model[]>(() => cached.models);
  const [use, setUse] = useState<Use>(() => cached.use);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [sharing, setSharing] = useState<string | null>(null);
  const [capFor, setCapFor] = useState<string | null>(null);
  const [adding, setAdding] = useState<{ again?: TeamAccount } | null>(null);
  const [addKind, setAddKind] = useState<ProviderKind | 'any' | null>(null);
  const [picker, setPicker] = useState(false);
  const pickerWrap = useRef<HTMLSpanElement>(null);
  // A click or tap anywhere outside the picker (and its button) closes it.
  useEffect(() => {
    if (!picker) return;
    const away = (e: PointerEvent) => !pickerWrap.current?.contains(e.target as Node) && setPicker(false);
    document.addEventListener('pointerdown', away, true);
    return () => document.removeEventListener('pointerdown', away, true);
  }, [picker]);
  const [keyFor, setKeyFor] = useState<string | null>(null);
  const [keyValue, setKeyValue] = useState('');
  const [edit, setEdit] = useState<{ id: string; name: string; baseUrl: string; key: string; keyless: boolean; models: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<RouteMode>('balanced');
  // The vendor shown on the right; kept on this device.
  const [picked, setPicked] = useState<string | null>(() => localStorage.getItem('models-vendor'));
  const admin = amAdmin();
  const me = myId();

  const loadProviders = useCallback(() => {
    const rev = modelsUseRev();
    Promise.all([api.providers(), api.models()])
      .then(([r, m]) => {
        setProviders(r.providers);
        setModels(m);
        if (rev === modelsUseRev()) setUse(r.use);
        seedModels(m, r.providers, r.use, rev);
      })
      .catch((e) => setError((e as Error).message));
  }, []);
  const load = useCallback(
    (refresh?: unknown) => {
      setLoading(true);
      api
        .teamAccounts(refresh === true)
        .then((a) => (setAccounts(a), setError('')))
        .catch((e) => setError((e as Error).message))
        .finally(() => setLoading(false));
      loadProviders();
    },
    [loadProviders],
  );
  useEffect(load, [load]);
  useEffect(() => {
    api.settings().then((s) => setMode(s.routeMode ?? 'balanced'), () => {});
  }, []);
  const pickMode = (m: RouteMode) => {
    if (m === mode) return;
    const was = mode;
    setMode(m);
    record(tr('Automatic: {mode}', { mode: tr(ROUTE_MODE_INFO[m].label) }), () => {
      setMode(was);
      return api.saveSettings({ routeMode: was });
    });
    api.saveSettings({ routeMode: m }).then(() => onSaved(tr('Automatic: {mode}.', { mode: tr(ROUTE_MODE_INFO[m].label) })), (e) => (setMode(was), fail(e)));
  };
  const usable = sortByRank((accounts ?? []).filter((a) => a.mayUse));
  const notShared = (accounts ?? []).filter((a) => !a.mayUse);
  const others = providers.filter((p) => p.id !== 'claude');
  // Room left on the account new tasks use (the one in use, else the first with room), for "Most room left".
  const inUse = usable.find((a) => a.active) ?? usable.find((a) => !a.limitedUntil && !a.problem) ?? null;
  const claudeRoom = inUse?.usage ? roomOf([inUse.usage.fiveHour, inUse.usage.sevenDay].filter((w): w is NonNullable<typeof w> => !!w)) : null;
  // Claude first among the vendors Automatic does not rank (vendors.ts); the Claude accounts only once there is one.
  type Shown = Section & { list: ProviderStatus[] };
  const unordered: Shown[] = vendorOrder([
    ...((accounts ?? []).length ? [{ id: 'claude' as const, label: 'Claude', ready: usable.length > 0, list: [] }] : []),
    ...byVendor(others).map(({ vendor, providers: list }) => ({ id: vendor.id, label: tr(vendor.label), ready: list.some((p) => p.ready), list })),
  ]);
  const fail = (e: unknown) => setError((e as Error).message);
  // The subscription order lives in the provider list: the vendors with a ready subscription first, in the order
  // Automatic tries them (dragged there), then the rest, which run only when picked.
  const order = useSubscriptionOrder({ providers, claudeReady: usable.length > 0, rev: providers, claudeRoom, onSaved, onError: fail });
  const vendorOfSub = (id: string) => (id === 'claude' ? 'claude' : (() => { const p = providers.find((x) => x.id === id); return p ? vendorOf(p.kind, p.agent) : null; })());
  const ordered = order.ready.length > 1;
  const ranked: string[] = ordered ? [...new Set(order.shown.map(vendorOfSub))].filter((v): v is NonNullable<typeof v> => !!v && unordered.some((x) => x.id === v)) : [];
  const sections: Shown[] = [...ranked.map((v) => unordered.find((x) => x.id === v)!), ...unordered.filter((x) => !ranked.includes(x.id))];
  const rest = sections.slice(ranked.length);
  /** A dragged vendor order back to subscription ids: each vendor's subscriptions keep their order among themselves. */
  const reorderVendors = (vendors: string[]) => order.reorder(vendors.flatMap((v) => order.ready.filter((id) => vendorOfSub(id) === v)));
  const sel = sections.find((x) => x.id === picked) ?? sections[0] ?? null;
  /** A vendor in the list; `place`: its place in the subscription order (numbered, dragged), none for the rest. */
  const vendorItem = (sec: Shown, place?: number) => {
    const st = vendorStatus(sec);
    const logo = sec.id === 'claude' ? 'claude' : logoKey(sec.list[0]);
    const on = sec.id === sel?.id;
    const tip = place ? `${sec.label} · ${st.tip} · ${order.auto ? tr('Most room left: the order follows the usage left') : tr('Drag to reorder · ⌥↑ ⌥↓')} · J/K` : `${sec.label} · ${st.tip} · J/K`;
    return (
      <Chip key={sec.id} tab on={on} className={`mside-item ${place ? 'ranked' : ''}`} data-vendor={sec.id} aria-controls="mpane" aria-label={place ? `${place}. ${sec.label}` : sec.label} data-tip={tip} onClick={() => pickVendor(sec.id)}>
        {place ? <RankMark n={place} auto={order.auto} /> : null}
        <Logo kind={logo} size={15} />
        <span className="mside-name">{sec.label}</span>
        {st.off > 0 && <Dot tone="bad" size="sm" label={tr('{n} limited or not ready', { n: st.off })} />}
        <span className="mside-n">{st.n}</span>
      </Chip>
    );
  };
  const pickVendor = (id: string) => (setPicked(id), localStorage.setItem('models-vendor', id));
  const stepVendor = (d: number) => {
    if (!sections.length) return;
    const i = sel ? sections.indexOf(sel) : -1;
    const next = sections[Math.max(0, Math.min(sections.length - 1, i + d))];
    pickVendor(next.id);
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`.mside [data-vendor="${next.id}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
  };
  /** A vendor's line in the list: how many accounts or providers, and how many of them are limited or not ready. */
  const vendorStatus = (sec: Shown) => {
    const claude = sec.id === 'claude';
    const all = accounts ?? [];
    const n = claude ? all.length : sec.list.length;
    const off = claude
      ? all.filter((a) => a.expired || !a.hasToken || a.problem || a.limitedUntil || a.capped).length
      : sec.list.filter((p) => !p.ready || providerLimit(p) || providerGroups(p.usage).some((g) => g.limited)).length;
    const count = claude ? (n === 1 ? tr('1 account') : tr('{n} accounts', { n })) : n === 1 ? tr('1 provider') : tr('{n} providers', { n });
    return { n, off, tip: off ? `${count} · ${tr('{n} limited or not ready', { n: off })}` : count };
  };
  const current = use ?? cached.use;
  const providersChanged = () => (loadProviders(), void refreshModels());
  const reorder = (id: string, delta: number) => {
    const ids = moveInOrder(
      usable.map((a) => a.id),
      id,
      delta,
    );
    if (ids.join() === usable.map((a) => a.id).join()) return;
    const before = usable.map((a) => a.id);
    record(tr('Changed the order of the Claude accounts'), () => api.accountOrder(before).then(() => load()));
    setAccounts((all) => all && all.map((a) => (ids.includes(a.id) ? { ...a, rank: ids.indexOf(a.id) } : a)));
    api.accountOrder(ids).then(() => load(), fail);
  };
  const removeAccount = (a: TeamAccount) => {
    // Instant: the row goes at once; a failure reloads the list with the error.
    setAccounts((l) => l?.filter((x) => x.id !== a.id) ?? l);
    api.accountRemove(a.id).then(() => onSaved(tr('{name} removed.', { name: a.name })), fail).finally(() => load());
  };
  const removeProvider = (p: ProviderStatus) => {
    setProviders((l) => l.filter((x) => x.id !== p.id));
    api.removeProvider(p.id).then(() => onSaved(tr('{name} removed.', { name: p.name })), fail).finally(providersChanged);
  };
  const pickDefault = (p: { provider: string; model: string }) => {
    setPicker(false);
    setUse(p);
    setCachedUse(p);
    api
      .use(p.provider, p.model)
      .then((r) => (void refreshModels(), onSaved(`${tr('New tasks run on {model}.', { model: modelName(models, providers, p) })}${r.resumed ? ` ${r.resumed > 1 ? tr('{n} waiting tasks go on.', { n: r.resumed }) : tr('{n} waiting task goes on.', { n: r.resumed })}` : ''}`)))
      .catch((e) => (void refreshModels(), fail(e)));
  };
  const saveKey = (p: ProviderStatus) => {
    if (!keyValue.trim() || busy) return;
    setBusy(true);
    api
      .setProviderKey(p.id, keyValue.trim())
      .then((st) => (setKeyFor(null), setKeyValue(''), st.ready ? onSaved(tr('{name}: key saved.', { name: st.name })) : setError(`${st.name}: ${st.status}`), providersChanged()))
      .catch(fail)
      .finally(() => setBusy(false));
  };
  const saveEdit = () => {
    if (!edit || busy) return;
    const p = providers.find((x) => x.id === edit.id);
    setBusy(true);
    api
      .updateProvider(edit.id, {
        name: edit.name.trim() || undefined,
        ...(p && urlEditable(p) ? { baseUrl: edit.baseUrl.trim() } : {}),
        // The key name only when it changed: the default one comes from the address and is not saved.
        ...(p?.kind === 'anthropic' ? { keyless: edit.keyless, ...(edit.keyless || edit.key.trim() === (p.key ?? '') ? {} : { key: edit.key.trim() }) } : {}),
        models: edit.models.split(/[\s,]+/).filter(Boolean),
      })
      .then(() => (setEdit(null), providersChanged()))
      .catch(fail)
      .finally(() => setBusy(false));
  };

  useKeys((e) => {
    if (adding || addKind) return false;
    // An open ⋯ menu takes its own Esc (RowMenu); the page stays.
    if (e.key === 'Escape' && rowMenuOpen()) return false;
    if (e.key === 'Escape') return (typing() ? (document.activeElement as HTMLElement).blur() : onClose(), true);
    if (typing()) return false;
    // A (and N, its old key for a provider) opens the add-provider wizard (Claude among the others).
    if (e.key === 'a' || e.key === 'n') return (setAddKind('any'), true);
    if (e.key === 'm') return (setPicker(true), true);
    if (e.key === 'o') return (order.toggle(), true);
    if (e.key === 'r') return (load(true), true);
    if (picker) return false;
    if (e.key === 'j' || e.key === 'ArrowDown') return (stepVendor(1), true);
    if (e.key === 'k' || e.key === 'ArrowUp') return (stepVendor(-1), true);
    return false;
  });

  const saveCap = (a: TeamAccount, cap: { fiveHour: number | null; sevenDay: number | null }) => {
    setCapFor(null);
    api
      .accountCap(a.id, cap)
      .then((r) => {
        load();
        onSaved(r.cap ? tr('{name}: tasks stop using it at {cap}', { name: a.name, cap: capText(r.cap) }) : tr('{name}: no usage cap', { name: a.name }));
      }, fail);
  };

  const accountRow = (a: TeamAccount, pos: number) => {
    const canManage = admin || a.owner === me;
    const st = accountState(a);
    const extra = extraText(a.usage?.extra);
    const items: Item[] = [
      ...(pos >= 0 && usable.length > 1
        ? [
            { label: tr('Move up'), icon: '↑', disabled: pos === 0, run: () => reorder(a.id, -1) },
            { label: tr('Move down'), icon: '↓', disabled: pos === usable.length - 1, run: () => reorder(a.id, 1) },
          ]
        : []),
      ...(canManage && a.problem ? [{ label: tr('Check again'), run: () => api.accountCheck(a.id).then(() => load(), fail) }] : []),
      ...(canManage && (a.expired || !a.hasToken) ? [{ label: tr('Sign in again'), run: () => setAdding({ again: a }) }] : []),
      ...(canManage ? [{ label: a.cap ? tr('Usage cap ({cap})', { cap: capText(a.cap) }) : tr('Usage cap'), run: () => setCapFor((s) => (s === a.id ? null : a.id)) }] : []),
      ...(admin ? [{ label: tr('Sharing'), run: () => setSharing((s) => (s === a.id ? null : a.id)) }] : []),
      ...(canManage && a.hasToken ? [{ label: extra ? tr('Get more usage… ({extra})', { extra }) : tr('Get more usage…'), run: openClaudeUsage }] : []),
      ...(canManage ? [{ label: tr('Remove'), danger: true, confirm: tr('Click again to remove'), run: () => removeAccount(a) }] : []),
    ];
    return (
      <ProviderCard
        key={a.id}
        off={!a.mayUse}
        current={!!a.active}
        logo={<Logo kind="claude" />}
        name={a.name}
        badges={st ? <Badge tone={st.tone || undefined}>{st.text}</Badge> : a.mayUse ? <Badge tone="ok">{tr('Ready')}</Badge> : null}
        sub={[a.org, a.plan, a.cap ? tr('Usage cap ({cap})', { cap: capText(a.cap) }) : ''].filter(Boolean).join(' · ')}
        note={a.problem ?? (a.mayUse && !a.usage && a.hasToken ? tr('not checked yet') : undefined)}
        noteBad={!!a.problem}
        bars={a.mayUse && !a.problem && a.usage ? <UsageBars usage={a.usage} /> : undefined}
        items={items}
      >
        {capFor === a.id && <CapForm a={a} onCancel={() => setCapFor(null)} onSave={(cap) => saveCap(a, cap)} />}
        {admin && sharing === a.id && <Sharing a={a} onSaved={() => load()} onError={setError} onChange={(c) => setAccounts((l) => l?.map((x) => (x.id === a.id ? { ...x, ...c } : x)) ?? l)} />}
      </ProviderCard>
    );
  };

  const signIn = (p: ProviderStatus) => onSignIn?.(p.signIn ? tr('{name}: sign in with {with}', { name: p.name, with: p.signIn }) : tr('{name}: sign in', { name: p.name }), () => api.providerLogin(p.id));

  const providerRow = (p: ProviderStatus) => {
    const kindLabel = KIND_INFO.find((k) => k.kind === p.kind)?.label;
    const editing = edit?.id === p.id;
    const groups = p.ready ? providerGroups(p.usage) : [];
    const limit = p.ready ? providerLimit(p) : null;
    const st = providerState(p, limit);
    // The providers are shared by everyone of a server: only an admin edits or removes one; each person's key is their own.
    const items: Item[] = [
      // A provider with a sign-in of its own (Codex, Antigravity): sign in with the person's own subscription, no key.
      ...(onSignIn && p.loginCommand && signsIn(p) ? [{ label: p.ready ? tr('Sign in again') : p.signIn ? tr('Sign in with {with}', { with: p.signIn }) : tr('Sign in'), run: () => signIn(p) }] : []),
      ...(admin ? [{ label: tr('Edit'), run: () => setEdit({ id: p.id, name: p.name, baseUrl: p.baseUrl ?? '', key: p.key ?? '', keyless: !!p.keyless, models: p.models.join(' ') }) }] : []),
      ...(p.key ? [{ label: p.ready ? tr('Replace key') : tr('Enter key'), run: () => (setKeyFor(p.id), setKeyValue('')) }] : []),
      ...(admin ? [{ label: tr('Remove'), danger: true, confirm: tr('Click again to remove'), run: () => removeProvider(p) }] : []),
    ];
    const count = models.filter((m) => m.provider === p.id).length;
    const statusLine = [p.status, count && !/\bmodels?\b/i.test(p.status) ? (count === 1 ? tr('1 model') : tr('{n} models', { n: count })) : ''].filter(Boolean).join(' · ');
    return (
      <ProviderCard
        key={p.id}
        current={use?.provider === p.id}
        logo={<Logo kind={logoKey(p)} />}
        name={p.name}
        badges={
          <>
            <Badge tone={st.tone}>{st.text}</Badge>
            {groups.length > 1 && groups.filter((g) => g.limited).map((g) => <Badge key={g.group} tone="bad">{g.group} · {g.limitedUntil ? tr('Limited · {reset}', { reset: resetText(g.limitedUntil) }) : tr('Limited')}</Badge>)}
          </>
        }
        sub={p.name !== kindLabel && kindLabel ? tr(kindLabel) : undefined}
        note={statusLine}
        noteBad={!p.ready}
        bars={p.ready ? <WinBars wins={providerWins(p.usage)} /> : undefined}
        items={items}
      >
        {keyFor === p.id && (
          <div className="mrow-form team-keyform">
            <input
              className="plain"
              type="password"
              autoFocus
              value={keyValue}
              onChange={(e) => setKeyValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') (e.preventDefault(), saveKey(p));
                if (e.key === 'Escape') (e.preventDefault(), e.stopPropagation(), setKeyFor(null));
              }}
              placeholder={tr('Your {name} key', { name: p.name })}
              autoComplete="off"
              aria-label={tr('Your key for {name}', { name: p.name })}
            />
            <Button variant="ghost" size="sm" onClick={() => setKeyFor(null)}>
              {tr('Cancel')}
            </Button>
            <Button variant="primary" size="sm" disabled={!keyValue.trim() || busy} onClick={() => saveKey(p)}>
              {tr('Save')}
            </Button>
          </div>
        )}
        {editing && (
          <div className="mrow-form models-edit">
            <label>
              {tr('Name')}
              <input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} spellCheck={false} />
            </label>
            {urlEditable(p) && (
              <label>
                {tr('Address')}
                <input value={edit.baseUrl} onChange={(e) => setEdit({ ...edit, baseUrl: e.target.value })} placeholder="https://…" spellCheck={false} />
              </label>
            )}
            {/* A custom endpoint's key name (issue #874): an address on the internet always gets one; Enter key then stores the key. */}
            {p.kind === 'anthropic' && !edit.keyless && (
              <label>
                {tr('Key name')}
                <input value={edit.key} onChange={(e) => setEdit({ ...edit, key: e.target.value.toUpperCase() })} placeholder="MY_GATEWAY_KEY" /* i18n-ignore */ spellCheck={false} />
              </label>
            )}
            {p.kind === 'anthropic' && (
              <label className="models-check">
                <input type="checkbox" checked={edit.keyless} onChange={(e) => setEdit({ ...edit, keyless: e.target.checked })} /> {tr('No key (keyless server)')}
              </label>
            )}
            <label>
              {tr('Models shown first in the model picker (space-separated)')}
              <textarea rows={3} value={edit.models} onChange={(e) => setEdit({ ...edit, models: e.target.value })} spellCheck={false} />
            </label>
            <div className="mrow-actions">
              <Button variant="ghost" size="sm" onClick={() => setEdit(null)}>
                {tr('Cancel')}
              </Button>
              <Button variant="primary" size="sm" disabled={busy} onClick={saveEdit}>
                {tr('Save')}
              </Button>
            </div>
          </div>
        )}
      </ProviderCard>
    );
  };

  return (
    <Surface onClose={onClose} className="acct-dialog models-page pcards-page">
      {/* The head like T3 Code's provider settings: title and what the page does on the left, Refresh and the one
          primary action, Add provider (A), on the right; it wraps under the text on a narrow window. */}
      <SetTitle title={tr('AI models')} sub={tr('New tasks run on the account or provider you pick.')}>
        <span className="pcards-head-acts">
          <Button variant="ghost" size="sm" className={loading ? 'busy' : undefined} icon={loading ? <span className="spin sm" /> : <I.refresh />} onClick={() => !loading && load(true)} tip={tr('Check the usage again · R')}>
            {tr('Refresh')}
          </Button>
          <Button variant="primary" size="sm" icon={<I.plus />} kbd="A" onClick={() => setAddKind('any')} tip={tr('Add an AI provider or agent · A')}>
            {tr('Add provider')}
          </Button>
        </span>
      </SetTitle>

      <div className="mtop">
        <div className="mtop-line">
          <TopLabel label={tr('Preferred AI model')} info={tr('The model new tasks start on. Automatic picks one for each task by how hard it looks. A model you pick in a task wins there.')} />
          <span className="mtop-ctl">
            <span className="rowmenu" ref={pickerWrap}>
              <button type="button" className="models-select" onClick={() => setPicker((o) => !o)} data-tip={tr('Change the preferred model · M')} aria-haspopup="dialog">
                {current && (() => {
                  const prov = providers.find((p) => p.id === current.provider);
                  const kind = prov ? logoKey(prov) : cached.providerKind(current.provider);
                  return kind ? <Logo kind={kind} size={14} /> : null;
                })()}
                {current ? (models.length || providers.length ? modelName(models, providers, current) : cached.label(current)) : tr('Model')} <span className="muted">▾</span>
              </button>
              {picker && (
                <span className="mpicker" ref={keepOnScreen}>
                  <ModelPicker className="pick" auto models={models} providers={providers.filter((p) => p.ready || p.id === 'claude')} current={current ?? AUTO_PICK} onClose={() => setPicker(false)} onPick={pickDefault} />
                </span>
              )}
            </span>
          </span>
        </div>
        {isAutoPick(current) && (
          <div className="mtop-line">
            <TopLabel label={tr('Automatic leans to')} info={tr('How often Automatic takes the strong model. Economy saves usage, Quality runs every task on the strong model.')} />
            <span className="mtop-ctl">
              <Segmented as="span" label={tr('Automatic leans to')} value={mode} onChange={pickMode} options={(Object.keys(ROUTE_MODE_INFO) as RouteMode[]).map((m) => ({ value: m, label: tr(ROUTE_MODE_INFO[m].label), tip: tr(ROUTE_MODE_INFO[m].tip) }))} />
            </span>
          </div>
        )}
        {ordered && (
          <div className="mtop-line">
            <TopLabel label={tr('Priority of usage of subscriptions')} info={order.auto ? tr('Automatic starts on the subscription with the most usage left, and at a limit the one with the most left takes over. The list below shows the order now. Pay-per-use providers and local models only run when you pick them.') : tr('Automatic starts on the first subscription with room, and at a limit the next one takes over. Drag the providers in the list below to change the order (or ⌥↑ ⌥↓). Pay-per-use providers and local models only run when you pick them.')} />
            <span className="mtop-ctl">
              <OrderChoice value={order.fb.by} onChange={order.pick} />
            </span>
          </div>
        )}
      </div>

      {error && <Notice tone="danger" inline>{error}</Notice>}

      {!accounts && !error && (
        <div className="mgroup">
          <div className="mrow skel"><span className="skel-line w40" /></div>
        </div>
      )}
      {sel && (
        <div className="msplit">
          <div className="mside-col">
          {ranked.length > 0 && (
            <div className="mside-cap" data-tip={order.auto ? tr('Automatic starts on the subscription with the most usage left. Switch to Your order above to set the order yourself.') : tr('Automatic starts on number 1, and at a limit the next one takes over. Drag a provider, or ⌥↑ ⌥↓.')}>
              <span>{order.auto ? tr('Sorted by usage left: the most first') : tr('Drag the providers into your preferred priority of usage')}</span>
            </div>
          )}
          <div className="mside" role="tablist" aria-label={tr('AI providers')} aria-orientation="vertical">
            {ranked.length > 0 && (
              <DragList
                ids={ranked}
                auto={order.auto}
                onOrder={reorderVendors}
                label={tr('Priority of usage of subscriptions')}
                className="mside-ranked"
                render={(id, place) => vendorItem(sections.find((x) => x.id === id)!, place)}
              />
            )}
            {ranked.length > 0 && rest.length > 0 && <div className="mside-sep">{tr('Only when you pick them')}</div>}
            {rest.map((sec) => vendorItem(sec))}
          </div>
          </div>
          <div className="mpane" id="mpane" role="tabpanel" aria-label={sel.label}>
            {sel.id === 'claude' ? (
              <div className="pcards">
                <div className="acct-section pcards-vendor">
                  <span>
                    Claude <span className="muted">· {tr('tasks use the first account with room')}</span>
                  </span>
                </div>
                <div className="mcards">
                  {usable.map((a, i) => accountRow(a, i))}
                  {notShared.map((a) => accountRow(a, -1))}
                </div>
              </div>
            ) : (
              <div className="pcards">
                <div className="acct-section pcards-vendor">{sel.label}</div>
                <div className="mcards">{sel.list.map(providerRow)}</div>
                {sel.list.some((p) => p.kind === 'openrouter') && <p className="acct-note">{tr("Hosted open models run on other companies' servers. Keep customer data out of tasks on them.")}</p>}
              </div>
            )}
          </div>
        </div>
      )}
      {accounts && !sections.length && (
        <div className="pcard pcard-empty">
          <span className="acct-note">{tr(NO_PROVIDER)}</span>
          <Button variant="primary" size="sm" icon={<I.plus />} kbd="A" onClick={() => setAddKind('any')}>
            {tr('Add provider')}
          </Button>
        </div>
      )}
      {adding && (
        <AddAccount
          dialog
          again={adding.again}
          onCancel={() => setAdding(null)}
          onDone={(m) => {
            setAdding(null);
            onSaved(m);
            load();
          }}
        />
      )}


      {/* The wizard opens as its own dialog over the page, also inside Settings (not at the page's end). */}
      {addKind && (
        <Embedded.Provider value={false}>
          <ProviderWizard
            initialKind={addKind === 'any' ? undefined : addKind}
            onClose={() => {
              setAddKind(null);
              providersChanged();
            }}
            onAdded={providersChanged}
          />
        </Embedded.Provider>
      )}

      <div className="dialog-bar">
        <span className="composer-hint">
          <span className="hint-item"><kbd>A</kbd> {tr('add')}</span>
          <span className="hint-item"><kbd>M</kbd> {tr('default')}</span>
          <span className="hint-item"><kbd>O</kbd> {tr('next subscription')}</span>
          <span className="hint-item"><kbd>J</kbd><kbd>K</kbd> {tr('provider')}</span>
        </span>
        <span className="mrow-fill" />
        <CloseButton onClose={onClose} />
      </div>
    </Surface>
  );
}
