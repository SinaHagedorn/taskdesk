// Subscriptions are equals: Claude, ChatGPT (Codex signed in with a plan) and Google (Antigravity). When the one a task
// runs on is out of quota (or signed out), the task moves to the next subscription that is ready, in the person's own
// order or to the one with the most room left (their choice, Settings › Models), and goes back when its own has room
// again. Pay-per-use providers (OpenRouter, an API key, a custom endpoint) and local models never take over by
// themselves: only when the person picks them. A limited provider is skipped until its reset (or an hour).
// Pure, tested in fallback.test.ts.
import type { Kind } from './providers.ts';

/** How the next subscription is picked: the person's own order, or the one with the most room left. */
export type FallbackBy = 'order' | 'room';
export type FallbackSettings = { by: FallbackBy; order: string[] };
export const fallbackOf = (v: unknown): FallbackSettings => {
  const o = (v && typeof v === 'object' ? v : {}) as { by?: unknown; order?: unknown };
  return {
    by: o.by === 'room' ? 'room' : 'order',
    order: Array.isArray(o.order) ? [...new Set(o.order.filter((x): x is string => typeof x === 'string' && !!x.trim()).map((x) => x.trim()))].slice(0, 50) : [],
  };
};

/**
 * A subscription: a plan paid by the month, not per use. Claude (its accounts), Antigravity (a Google sign-in) and
 * Codex signed in with a ChatGPT plan (no API key, no own endpoint). `hasKey`: the provider has an API key.
 */
export function isSubscription(p: { kind: Kind; baseUrl?: string }, hasKey: boolean): boolean {
  if (p.kind === 'claude' || p.kind === 'antigravity') return true;
  if (p.kind === 'codex') return !hasKey && !p.baseUrl;
  return false;
}

/**
 * The person's order of their subscriptions: the saved order first, then their default provider (⇧A), then the rest by
 * name. Never a fixed vendor ranking.
 */
export function orderSubscriptions<T extends { id: string; name: string }>(subs: T[], saved: string[], first?: string | null): T[] {
  const rank = (s: T) => {
    const i = saved.indexOf(s.id);
    if (i >= 0) return i;
    return s.id === first ? saved.length : saved.length + 1;
  };
  const key = (s: string) => s.toLowerCase().replace(/\s+/g, '');
  return [...subs].sort((a, b) => rank(a) - rank(b) || key(a.name).localeCompare(key(b.name)));
}

/** Room left of a plan in percent (100 minus its fullest window that has not reset yet); null when unknown. */
export function roomOf(windows: { pct: number; resetsAt?: number | null }[] | null | undefined, now = Date.now()): number | null {
  const live = (windows ?? []).filter((w) => typeof w.pct === 'number' && !(w.resetsAt && w.resetsAt <= now));
  if (!live.length) return windows?.length ? 100 : null;
  return Math.max(0, 100 - Math.max(...live.map((w) => w.pct)));
}

/** Most room first; unknown room after the known ones; ties keep the given order. */
export function byRoom(ids: string[], room: (id: string) => number | null): string[] {
  const r = (id: string) => room(id) ?? -1;
  return ids.map((id, i) => ({ id, i })).sort((a, b) => r(b.id) - r(a.id) || a.i - b.i).map((x) => x.id);
}

export type Candidate = { id: string; ready: boolean };

/** The subscriptions a limited task may move to, in the given order: ready, not `from`, not limited. */
export function rankFallbacks(from: string, ordered: Candidate[], limited: (id: string) => boolean): string[] {
  return ordered.filter((c) => c.id !== from && c.ready && !limited(c.id)).map((c) => c.id);
}

/** The first of them. Null when none fits. */
export const pickFallback = (from: string, ordered: Candidate[], limited: (id: string) => boolean): string | null => rankFallbacks(from, ordered, limited)[0] ?? null;

/** A model as a provider lists it (Codex's model/list gives a description and its default). */
export type TierModel = { id: string; label?: string; description?: string; isDefault?: boolean };

/**
 * Automatic's two models of a subscription: `strong` for hard work, `fast` for the rest. Claude: Opus and Sonnet.
 * Others from their own model list: strong = the model that says it is the most capable (or a Pro/Ultra one), fast =
 * the provider's default (or a Flash/Mini one). Old generations ("previous", "legacy") never count. '' = the
 * provider's own default model.
 */
export function tierModels(kind: Kind, models: TierModel[]): { strong: string; fast: string } {
  if (kind === 'claude') return { strong: 'opus', fast: 'sonnet' };
  const list = models.filter((m) => m.id && !/previous|legacy|deprecated/i.test(m.description ?? ''));
  const text = (m: TierModel) => `${m.id} ${m.label ?? ''} ${m.description ?? ''}`;
  const strong =
    list.find((m) => /most capable|strongest|complex/i.test(m.description ?? '')) ??
    list.find((m) => /\b(pro|ultra|neon|max)\b/i.test(text(m)) && !/flash|\bmini\b|\blite\b|\bfast\b/i.test(`${m.id} ${m.label ?? ''}`));
  const def = list.find((m) => m.isDefault);
  const fast = (def && def.id !== strong?.id ? def : undefined) ?? list.find((m) => /flash|\bmini\b|\blite\b/i.test(`${m.id} ${m.label ?? ''}`) && m.id !== strong?.id);
  return { strong: strong?.id ?? def?.id ?? '', fast: fast?.id ?? def?.id ?? strong?.id ?? '' };
}

/**
 * The first of the ranked providers whose live check passes (signed in, server running): `check` is the provider's
 * status (providerStatus); a check that throws or does not answer within `ms` counts as not ready.
 */
export async function firstLive(ids: string[], check: (id: string) => Promise<boolean> | boolean, ms = 40_000): Promise<string | null> {
  for (const id of ids) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ok = await Promise.race([
      Promise.resolve().then(() => check(id)).catch(() => false),
      new Promise<boolean>((r) => (timer = setTimeout(() => r(false), ms))),
    ]);
    clearTimeout(timer);
    if (ok) return id;
  }
  return null;
}

/** "Resets in 4h55m16s" (Antigravity) or "try again in 2 hours 15 minutes" (Codex / APIs) → ms from now. */
export function resetsIn(text: string): number | null {
  const m = text.match(/(?:resets?|try again|retry|available(?: again)?)\s+in\s+((?:\d+\s*(?:days?|hours?|hrs?|minutes?|mins?|seconds?|secs?|[dhms])\s*)+)/i);
  if (!m) return null;
  let ms = 0;
  for (const [, n, u] of m[1].matchAll(/(\d+)\s*(days?|hours?|hrs?|minutes?|mins?|seconds?|secs?|[dhms])/gi)) {
    const unit = u[0].toLowerCase() as 'd' | 'h' | 'm' | 's';
    ms += Number(n) * { d: 86_400_000, h: 3_600_000, m: 60_000, s: 1000 }[unit];
  }
  return ms || null;
}

/**
 * An agent engine (Antigravity, Codex) that says its quota is gone as the turn's last text instead of an error
 * ("⚠ Third-party quota reached. … Resets in 4h55m16s."). Only a short last text counts, not the agent's work.
 */
export function quotaText(text: string | undefined): boolean {
  const t = (text ?? '').trim();
  return t.length > 0 && t.length < 500 && /quota (reached|exceeded|exhausted)|out of (credits|quota)|upgrade your (subscription|plan) to increase|RESOURCE_EXHAUSTED/i.test(t);
}

/**
 * The turn failed because the task's provider (Antigravity, Codex) is signed out for its owner (agySignedOut,
 * codexSignedOut in runner.ts). Like a quota hit, the task then moves on to the next ready subscription.
 */
export const signedOutError = (error: string | null | undefined): boolean => !!error && / is not signed in for /.test(error);

/** Providers that hit their limit, per person, until when (ms). */
export class LimitBook {
  private map = new Map<string, number>();
  private key = (person: string | null, provider: string) => `${person ?? ''}\u0000${provider}`;
  mark(person: string | null, provider: string, until: number) {
    this.map.set(this.key(person, provider), until);
  }
  clear(person: string | null, provider: string) {
    this.map.delete(this.key(person, provider));
  }
  until(person: string | null, provider: string, now = Date.now()): number | null {
    const u = this.map.get(this.key(person, provider));
    return u !== undefined && u > now ? u : null;
  }
  limited(person: string | null, provider: string, now = Date.now()): boolean {
    return this.until(person, provider, now) !== null;
  }
}
