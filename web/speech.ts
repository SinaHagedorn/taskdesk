// The pure parts of Settings › Voice (web/VoiceSettings.tsx): which models show, in which order, and the short facts
// on each card. Tested in speech.test.ts.
import type { SpeechModelRow } from "./api.ts";

export type ModelSort = "recommended" | "accurate" | "fastest" | "smallest";
const ROLE_ORDER = { recommended: 0, faster: 1, accurate: 2 } as const;

/** The mean error of a model over the languages (null: not measured for one of them). */
export function meanError(m: Pick<SpeechModelRow, "benchmark">, languages: readonly string[]): number | null {
  if (!languages.length || !m.benchmark) return null;
  const errors = languages.map((l) => m.benchmark?.accuracy[l]?.errorPercent);
  if (errors.some((e) => e === undefined)) return null;
  return (errors as number[]).reduce((s, e) => s + e, 0) / errors.length;
}

/** Seconds a model needs for 30 s of speech on this hardware tier (null: not measured). */
export function waitOf(m: Pick<SpeechModelRow, "benchmark">, tier: "cpu" | "accelerated" | undefined): number | null {
  const w = m.benchmark?.secondsPer30s[tier ?? "cpu"];
  return typeof w === "number" && Number.isFinite(w) ? w : null;
}

/** The models to list: they speak every chosen language, match the search words, and (optionally) are downloaded. The
 *  model in use always stays. */
export function filterModels(models: readonly SpeechModelRow[], opts: { q: string; languages: readonly string[]; downloadedOnly: boolean }): SpeechModelRow[] {
  const words = opts.q.toLowerCase().split(/\s+/).filter(Boolean);
  return models.filter((m) => {
    if (m.active) return true;
    if (opts.downloadedOnly && m.state !== "installed") return false;
    if (opts.languages.length && !opts.languages.every((l) => m.languages.includes(l))) return false;
    const hay = `${m.name} ${m.description} ${m.id}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

const nullsLast = (a: number | null, b: number | null) => (a === null ? (b === null ? 0 : 1) : b === null ? -1 : a - b);

/** The order of the list: the model in use first, then by the chosen sort. */
export function sortModels(models: readonly SpeechModelRow[], sort: ModelSort, languages: readonly string[], tier: "cpu" | "accelerated" | undefined): SpeechModelRow[] {
  const by: Record<ModelSort, (a: SpeechModelRow, b: SpeechModelRow) => number> = {
    recommended: (a, b) => (a.role ? ROLE_ORDER[a.role] : 9) - (b.role ? ROLE_ORDER[b.role] : 9) || (a.state === "installed" ? 0 : 1) - (b.state === "installed" ? 0 : 1) || nullsLast(meanError(a, languages), meanError(b, languages)),
    accurate: (a, b) => nullsLast(meanError(a, languages), meanError(b, languages)),
    fastest: (a, b) => nullsLast(waitOf(a, tier), waitOf(b, tier)),
    smallest: (a, b) => a.size - b.size,
  };
  return [...models].sort((a, b) => (a.active ? -1 : b.active ? 1 : 0) || by[sort](a, b) || a.name.localeCompare(b.name));
}

/** "731 MB", "2.4 GB". */
export function formatSize(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  return `${Math.max(1, Math.round(bytes / 1e6))} MB`;
}

/** Every language some model speaks, the person's own first. */
export function modelLanguages(models: readonly SpeechModelRow[], mine: readonly string[]): string[] {
  const all = new Set<string>();
  for (const m of models) for (const l of m.languages) all.add(l);
  return [...mine.filter((l) => all.has(l)), ...[...all].filter((l) => !mine.includes(l)).sort()];
}

/** A language's name in the UI's language ("de" → "German"); the code when the browser cannot name it. */
export function languageName(code: string, locale?: string): string {
  try {
    return new Intl.DisplayNames(locale ? [locale] : undefined, { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** The person's languages from the browser (navigator.languages), for a first visit with none picked. */
export function browserLanguages(list: readonly string[]): string[] {
  return [...new Set(list.map((l) => l.toLowerCase().split("-")[0]).filter((l) => /^[a-z]{2,3}$/.test(l)))].slice(0, 4);
}

/** Download progress in whole percent; 100 only once checked. */
export const downloadPercent = (downloaded: number, size: number) => Math.min(99, Math.floor((downloaded * 100) / size));

/** Languages most speech engines know, offered in Settings › Voice besides the local models' own. */
const COMMON_LANGUAGES = ["en", "de", "fr", "es", "it", "pt", "nl", "pl", "tr", "sv", "da", "no", "fi", "cs", "ru", "uk", "ja", "zh", "ko", "ar", "hi"];

/** The languages to offer for adding: the common ones and every local model's, without the ones already picked. */
export function speechLanguageChoices(models: readonly Pick<SpeechModelRow, "languages">[], mine: readonly string[]): string[] {
  const all = new Set(COMMON_LANGUAGES);
  for (const m of models) for (const l of m.languages) if (/^[a-z]{2,3}$/.test(l)) all.add(l);
  return [...all].filter((l) => !mine.includes(l));
}
