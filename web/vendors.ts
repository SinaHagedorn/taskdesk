// The providers on the Models page and ⇧A, grouped by who makes the models: Claude (its own list of accounts),
// Google, OpenAI and open source, all as equals (`vendorOrder`). One rule for both lists; pure, tested in vendors.test.ts.
import type { ProviderKind, ProviderStatus } from './api.ts';

export type Vendor = 'google' | 'openai' | 'open';

export const VENDORS: { id: Vendor; label: string }[] = [
  { id: 'google', label: 'Google' },
  { id: 'openai', label: 'OpenAI' },
  { id: 'open', label: 'Open source' }, // i18n-ignore: translated where shown
];

export const vendorOf = (kind: ProviderKind): Vendor => (kind === 'antigravity' ? 'google' : kind === 'codex' ? 'openai' : 'open');

/** The providers other than the Claude accounts (which have a list of their own) in sections, each in the order they were added; empty sections left out. */
export function byVendor<P extends Pick<ProviderStatus, 'kind'>>(providers: P[]): { vendor: (typeof VENDORS)[number]; providers: P[] }[] {
  return VENDORS.map((vendor) => ({ vendor, providers: providers.filter((p) => vendorOf(p.kind) === vendor.id) })).filter((s) => s.providers.length);
}

/** One section of the Models page or ⇧A: the Claude accounts (`claude`) or a vendor of providers. */
export type Section = { id: 'claude' | Vendor; label: string; ready: boolean };

/** The order of the sections: no provider comes first by itself. Sections with something ready to use first, then
 * the rest, each part by name. A section with nothing in it is not shown at all (the caller leaves it out). */
/** The name a section sorts by: lower case, no spaces, so every platform sorts the same ("OpenAI" before "Open source"). */
export const nameKey = (label: string) => label.toLowerCase().replace(/\s+/g, '');

export function vendorOrder<S extends Section>(sections: S[]): S[] {
  return [...sections].sort((a, b) => Number(b.ready) - Number(a.ready) || (nameKey(a.label) < nameKey(b.label) ? -1 : nameKey(a.label) > nameKey(b.label) ? 1 : 0));
}

/** The text a list shows while no AI provider is set up: every provider named, none first. */
export const NO_PROVIDER = 'No AI provider yet. Add one: Claude, Google Antigravity, OpenAI Codex, OpenRouter, Ollama, LM Studio or any endpoint.';

/** A plan window as the usage bar shows it: `name` "5 h", "day", "week" or "month", with the model group when flattened. */
export type Win = { name: string; pct: number; resetsAt: number | null };

/** One model group's usage windows (e.g. Antigravity's Gemini vs Claude and GPT), with whether it is at its limit. */
export type UsageGroup = { group: string; wins: Win[]; limited: boolean; limitedUntil: number | null };

export type ProviderUsageWindow = NonNullable<ProviderStatus['usage']>[number];

const WINDOW_LABELS: Record<ProviderUsageWindow['window'], string> = { '5h': '5 h', day: 'day', week: 'week', month: 'month' };
export const windowLabel = (w: ProviderUsageWindow['window']) => WINDOW_LABELS[w] ?? w;

export function providerWins(usage: ProviderStatus['usage']): Win[] {
  if (!usage?.length) return [];
  const groups = new Set(usage.map((u) => u.group)).size;
  return usage.map((u) => ({ name: `${groups > 1 ? `${u.group} ` : ''}${windowLabel(u.window)}`, pct: u.pct, resetsAt: u.resetsAt }));
}

/** The provider's usage grouped by model group (preserving order), each with its limit state and reset time. */
export function providerGroups(usage: ProviderStatus['usage'], now = Date.now()): UsageGroup[] {
  if (!usage?.length) return [];
  const order: string[] = [];
  const byGroup = new Map<string, Win[]>();
  for (const u of usage) {
    let list = byGroup.get(u.group);
    if (!list) {
      list = [];
      byGroup.set(u.group, list);
      order.push(u.group);
    }
    list.push({ name: windowLabel(u.window), pct: u.pct, resetsAt: u.resetsAt });
  }
  return order.map((group) => {
    const wins = byGroup.get(group)!;
    const full = wins.filter((w) => w.pct >= 100 && (w.resetsAt === null || w.resetsAt > now));
    const resets = full.map((w) => w.resetsAt).filter((t): t is number => t !== null && t > now);
    return { group, wins, limited: full.length > 0, limitedUntil: resets.length ? Math.max(...resets) : null };
  });
}

/** Whether the provider as a whole is limited now (runtime LimitBook, or every reported usage group at 100 %), and when it returns. */
export function providerLimit(p: Pick<ProviderStatus, 'usage' | 'limitedUntil'>, now = Date.now()): { resetsAt: number | null } | null {
  if (p.limitedUntil && p.limitedUntil > now) return { resetsAt: p.limitedUntil };
  const groups = providerGroups(p.usage, now);
  if (!groups.length || !groups.every((g) => g.limited)) return null;
  const resets = groups.map((g) => g.limitedUntil).filter((t): t is number => t !== null && t > now);
  return { resetsAt: resets.length === groups.length ? Math.min(...resets) : null };
}

/** The window that limits now: the fullest one (ties: the first). */
export const fullest = (wins: Win[]): Win | null => wins.reduce<Win | null>((best, w) => (!best || w.pct > best.pct ? w : best), null);
