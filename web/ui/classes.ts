// Class names of the shared parts (docs/ui.md, docs/design-system.md). Pure, so node --test can check them
// (web/ui/classes.test.ts); the React parts in this folder only put them on their element. The CSS is the block
// "Shared parts in the shadcn style" in web/styles.css: these names must stay the ones it styles.

export type ButtonVariant = "outline" | "primary" | "ghost" | "danger" | "danger-solid";
export type ButtonSize = "sm" | "md" | "lg";
export type BadgeTone = "neutral" | "outline" | "ok" | "bad" | "warn" | "now";
export type NoticeTone = "neutral" | "info" | "warn" | "danger";

const join = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(" ");

/** `.btn` plus its kind and size. Outline is the plain `.btn`; md is the default height (36 px). */
export function buttonClass(variant: ButtonVariant = "outline", size: ButtonSize = "md", extra?: string) {
  const kind = variant === "outline" ? "" : variant === "danger-solid" ? "danger solid" : variant;
  return join("btn", kind, size !== "md" && size, extra);
}

/** `.icon-btn`: 30 px square (sm: 26 px), `on` for a pressed toggle, `danger` for a destructive one. */
export function iconButtonClass(size: "sm" | "md" = "md", opts: { on?: boolean; danger?: boolean } = {}, extra?: string) {
  return join("icon-btn", size === "sm" && "sm", opts.on && "on", opts.danger && "danger", extra);
}

/** `.badge` with a tone: neutral (grey), outline, ok (green: live, connected), bad (red: failed), warn, now (dark). */
export function badgeClass(tone: BadgeTone = "neutral", extra?: string) {
  return join("badge", tone !== "neutral" && tone, extra);
}

/** `.notice` with a tone: a box with a soft background (neutral grey, info blue, warn amber, danger red), or `inline`:
 *  the text alone in the tone's color (an error under a field, a line in a row). */
export function noticeClass(tone: NoticeTone = "neutral", inline = false, extra?: string) {
  return join("notice", tone, inline && "inline", extra);
}

/** Every variant a part has, for the gallery (#/design) and the tests. */
export const BUTTON_VARIANTS: ButtonVariant[] = ["primary", "outline", "ghost", "danger", "danger-solid"];
export const BUTTON_SIZES: ButtonSize[] = ["sm", "md", "lg"];
export const BADGE_TONES: BadgeTone[] = ["neutral", "outline", "ok", "bad", "warn", "now"];
export const NOTICE_TONES: NoticeTone[] = ["neutral", "info", "warn", "danger"];
