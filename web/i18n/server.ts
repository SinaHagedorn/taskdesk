// Texts the server makes at run time (activity rows, status and error rows, orchestrator reasons, closed-card reasons,
// Now lines, default task titles, provider statuses, push notifications), translated where they are shown.
// The table is web/i18n/de/server.ts: a key without {placeholders} matches the whole text exactly; a key with them is
// a template, matched against the whole text, and its variable parts stay as they are (names, places, models). Some
// parts are server texts themselves (a reason, a status): those are translated again (DEEP). English passes through
// untouched, and so does any text the table does not know (an agent's own words, an error message).
// Pure (no React, no app state): the web calls it through serverText() in web/i18n.ts, the server's push texts
// (server/push.ts) with the person's language.
import { DE } from './de.ts';
import { DE_SERVER } from './de/server.ts';

type Lang = 'en' | 'de';

/** The placeholders whose value is itself a server text (or a list of them, "a, b"), translated again. */
const DEEP = new Set(['reason', 'why', 'text', 'what', 'scopes', 'status', 'priority', 'connector']);

type Template = { key: string; re: RegExp; names: string[] };

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The regular expression of a template key: each {name} is a non-empty part; the whole text must match. */
export function templateOf(key: string): Template | null {
  const names: string[] = [];
  let re = '';
  let last = 0;
  for (const m of key.matchAll(/\{(\w+)\}/g)) {
    re += escape(key.slice(last, m.index)) + '(.+?)';
    names.push(m[1]);
    last = m.index! + m[0].length;
  }
  if (!names.length) return null;
  re += escape(key.slice(last));
  return { key, re: new RegExp(`^${re}$`, 's'), names };
}

let templates: Template[] | null = null;
/** The templates in the order they are tried: first the ones that wrap another server text ("{text} by the agent
 *  of"), then the longest fixed start ("Moved to …" before "{name} is closing the computer"), then the most fixed
 *  text ("Moved to {place}: {reason}" before "Moved to {place}"). */
function allTemplates(): Template[] {
  if (templates) return templates;
  const wraps = (t: Template) => (t.key.startsWith(`{${t.names[0]}}`) && DEEP.has(t.names[0]) ? 0 : 1);
  const start = (k: string) => k.indexOf('{');
  const fixed = (k: string) => k.replace(/\{\w+\}/g, '').length;
  templates = Object.keys(DE_SERVER)
    .map(templateOf)
    .filter((t): t is Template => !!t)
    .sort((a, b) => wraps(a) - wraps(b) || start(b.key) - start(a.key) || fixed(b.key) - fixed(a.key));
  return templates;
}

const fill = (text: string, vars: Record<string, string>) => text.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? vars[k] : m));

/** A part that is itself a server text: the table, else any UI word of the same text (a status name), else a list. */
function deep(dict: Record<string, string>, s: string, depth: number): string {
  const whole = translateIn(dict, s, depth + 1, true);
  if (whole !== null) return whole;
  if (s.includes(', ')) {
    const parts = s.split(', ').map((p) => translateIn(dict, p, depth + 1, true));
    if (parts.every((p) => p !== null)) return parts.join(', ');
  }
  return s;
}

const cache = new Map<string, string>();

function translateIn(dict: Record<string, string>, s: string, depth: number, nested: boolean): string | null {
  if (s in DE_SERVER) return dict[s] ?? s;
  if (nested && s in DE) return DE[s];
  if (depth > 3) return null;
  for (const tpl of allTemplates()) {
    const m = tpl.re.exec(s);
    if (!m) continue;
    const vars: Record<string, string> = {};
    tpl.names.forEach((n, i) => (vars[n] = DEEP.has(n) ? deep(dict, m[i + 1], depth) : m[i + 1]));
    return fill(dict[tpl.key] ?? tpl.key, vars);
  }
  return null;
}

/** A server text in `lang`: German from the table, else the text as it came. */
export function serverTextIn(lang: Lang, s: string): string {
  if (lang === 'en' || !s) return s;
  const hit = cache.get(s);
  if (hit !== undefined) return hit;
  const out = translateIn(DE_SERVER, s, 0, false) ?? s;
  if (cache.size > 2000) cache.clear();
  cache.set(s, out);
  return out;
}
