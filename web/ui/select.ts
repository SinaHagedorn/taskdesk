// Where the highlight of our dropdown (Select in web/ui.tsx) goes for a key, and the ids that tell a screen reader
// which option that is. Pure, so the rules are tested without a browser (select.test.ts).

/** What the rules need of an option: whether it can be picked, and its text for typing a letter. */
export type SelectRow = { disabled?: boolean; short?: string; label?: unknown };

/** The id of the list, for the button's aria-controls. */
export const listId = (uid: string) => `${uid}l`;
/** The id of option `i`, for the button's aria-activedescendant. */
export const optionId = (uid: string, i: number) => `${uid}o${i}`;

/** The indexes of the options that can be picked, in order. */
export const enabledOf = (options: SelectRow[]) => options.map((o, i) => (o.disabled ? -1 : i)).filter((i) => i >= 0);

/** ↑ ↓: the next option that can be picked, stopping at the ends. From a highlight that cannot be picked, the first one. */
export function stepHi(options: SelectRow[], hi: number, d: 1 | -1): number {
  const enabled = enabledOf(options);
  const k = enabled.indexOf(hi);
  return enabled[Math.min(enabled.length - 1, Math.max(0, (k < 0 ? -1 : k) + d))] ?? hi;
}

/** Home and End: the first or last option that can be picked; the highlight stays when none can. */
export function edgeHi(options: SelectRow[], hi: number, edge: "first" | "last"): number {
  const enabled = enabledOf(options);
  return (edge === "first" ? enabled[0] : enabled[enabled.length - 1]) ?? hi;
}

/** A typed letter: the next option after the highlight that starts with it (wrapping around), else the highlight stays. */
export function typeHi(options: SelectRow[], hi: number, key: string): number {
  const n = options.length;
  for (let j = 1; j <= n; j++) {
    const i = (hi + j) % n;
    const o = options[i];
    const t = o.short ?? (typeof o.label === "string" ? o.label : "");
    if (!o.disabled && t.toLowerCase().startsWith(key.toLowerCase())) return i;
  }
  return hi;
}
