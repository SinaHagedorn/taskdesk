// Class names of the shared parts (docs/ui.md, docs/design-system.md). Pure, so node --test can check them
// (web/ui/classes.test.ts); the React parts in this folder only put them on their element. The CSS is the block
// "Shared parts in the shadcn style" in web/styles.css: these names must stay the ones it styles.

export type ButtonVariant = "outline" | "primary" | "ghost" | "danger" | "danger-solid";
export type ButtonSize = "sm" | "md" | "lg";
export type BadgeTone = "neutral" | "outline" | "ok" | "bad" | "warn" | "now";
export type IconButtonSize = "xs" | "sm" | "md";
export type DotTone = "ok" | "wait" | "bad" | "info" | "warn" | "prio" | "muted" | "accent";
export type ProgressTone = "neutral" | "muted" | "accent" | "ok" | "info" | "warn" | "bad";
export type ProgressSize = "xs" | "sm" | "md";
export type NoticeTone = "neutral" | "info" | "warn" | "danger";

const join = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(" ");

/** `.btn` plus its kind and size. Outline is the plain `.btn`; md is the default height (36 px). */
export function buttonClass(variant: ButtonVariant = "outline", size: ButtonSize = "md", extra?: string) {
  const kind = variant === "outline" ? "" : variant === "danger-solid" ? "danger solid" : variant;
  return join("btn", kind, size !== "md" && size, extra);
}

/** `.icon-btn`: 30 px square (sm: 22 px, xs: 20 px for a × that closes or removes something), `on` for a pressed
 *  toggle, `danger` for a destructive one. */
export function iconButtonClass(size: IconButtonSize = "md", opts: { on?: boolean; danger?: boolean; glass?: boolean } = {}, extra?: string) {
  return join("icon-btn", size !== "md" && size, opts.on && "on", opts.danger && "danger", opts.glass && "glass", extra);
}

/** `.badge` with a tone: neutral (grey), outline, ok (green: live, connected), bad (red: failed), warn, now (dark);
 *  `sm` for a tighter row (18 px). */
export function badgeClass(tone: BadgeTone = "neutral", extra?: string, size: "sm" | "md" = "md") {
  return join("badge", tone !== "neutral" && tone, size === "sm" && "sm", extra);
}

/** `.notice` with a tone: a box with a soft background (neutral grey, info blue, warn amber, danger red), or `inline`:
 *  the text alone in the tone's color (an error under a field, a line in a row). */
export function noticeClass(tone: NoticeTone = "neutral", inline = false, extra?: string) {
  return join("notice", tone, inline && "inline", extra);
}

/** `.dot` with a tone: ok (green: live, connected, done), wait (an empty ring: not yet), bad (red), info, warn, prio
 *  (needs you), muted, accent. sm is 6 px, md 8 px; `pulse` for something running right now. */
export function dotClass(tone: DotTone = "muted", size: "sm" | "md" = "md", pulse = false, extra?: string) {
  return join("dot", tone, size === "sm" && "sm", pulse && "pulse", extra);
}

/** `.progress`: a track with a fill. Tone of the fill: neutral (ink), muted, accent (the action color), ok, info, warn, bad. xs 3 px, sm 4 px,
 *  md 6 px; `moving` adds a shine for a step whose length is not known. */
export function progressClass(tone: ProgressTone = "neutral", size: ProgressSize = "md", moving = false, extra?: string) {
  return join("progress", tone, size !== "md" && size, moving && "moving", extra);
}

/** `.empty`: what a list, panel or page says when it has nothing. md in a list or dialog, sm quiet in a sidebar or
 *  panel; `center` centers the text, `boxed` draws a dashed box (a board lane), `page` fills the space and centers
 *  an icon, a title, the text and actions. */
export function emptyClass(size: "sm" | "md" = "md", opts: { center?: boolean; boxed?: boolean; page?: boolean } = {}, extra?: string) {
  return join("empty", size === "sm" && "sm", opts.center && "center", opts.boxed && "boxed", opts.page && "page", extra);
}

/** `.chip-btn`: a round button for a filter, a choice in a row of choices or a small action next to them. `on` when
 *  picked (dark), sm 22 px, `square` for an icon alone. */
export function chipClass(on = false, size: "sm" | "md" = "md", square = false, extra?: string) {
  return join("chip-btn", on && "on", size === "sm" && "sm", square && "square", extra);
}

/** `.menu`: a small popover menu of buttons (⋯ menus, sort, context menus). `up` opens it above its button. */
export function menuClass(up = false, extra?: string) {
  return join("menu", up && "up", extra);
}

/** `.card`: a surface for a block of content or a choice. sm: 12 px padding (tiles, small picks); `interactive`
 *  when the whole card is a button (hover lift, focus ring); `selected` for the picked one of a set. */
export function cardClass(size: "sm" | "md" = "md", opts: { interactive?: boolean; selected?: boolean } = {}, extra?: string) {
  return join("card", size === "sm" && "sm", opts.interactive && "interactive", opts.selected && "selected", extra);
}

/** How much of a Progress bar is filled: the value clamped to 0–100, and anything that is not a number empty. The
 *  phones have the same rule (web/ui/parts.cases.json). */
export function progressValue(value: number | null | undefined): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 0;
}

/** A Notice's role for screen readers: danger is an alert, everything else a status (web/ui/parts.cases.json). */
export function noticeRole(tone: NoticeTone): "alert" | "status" {
  return tone === "danger" ? "alert" : "status";
}

export const CHIP_SIZES: ("sm" | "md")[] = ["sm", "md"];

/** Every variant a part has, for the gallery (#/design) and the tests. */
export const BUTTON_VARIANTS: ButtonVariant[] = ["primary", "outline", "ghost", "danger", "danger-solid"];
export const BUTTON_SIZES: ButtonSize[] = ["sm", "md", "lg"];
export const BADGE_TONES: BadgeTone[] = ["neutral", "outline", "ok", "bad", "warn", "now"];
export const NOTICE_TONES: NoticeTone[] = ["neutral", "info", "warn", "danger"];
export const ICON_BUTTON_SIZES: IconButtonSize[] = ["xs", "sm", "md"];
export const DOT_TONES: DotTone[] = ["ok", "wait", "bad", "info", "warn", "prio", "muted", "accent"];
export const PROGRESS_TONES: ProgressTone[] = ["neutral", "muted", "accent", "ok", "info", "warn", "bad"];
export const PROGRESS_SIZES: ProgressSize[] = ["xs", "sm", "md"];
