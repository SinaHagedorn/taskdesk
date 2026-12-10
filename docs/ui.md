# UI rules (web, desktop app, phone apps)

Taskdesk uses one look everywhere: the shadcn style, built in our own CSS (`web/styles.css`, no Tailwind, no component
library), with Geist. The tokens (colors, type, radii, spacing, layers) come from `design/tokens.json`; the shared
React parts are in `web/ui.tsx`; the gallery `#/design` shows all of them. The iPhone (`ios/Taskdesk/Theme.swift`) and
Android (`android/…/Theme.kt`) apps use the same tokens and button kinds. Where things are and how to build new UI:
[design-system.md](design-system.md).

## Rules

1. **Buttons.** One primary (dark) button per area. Row actions are outline buttons (`.btn`), minor ones ghost
   (`.btn.ghost`), destructive ones red (`.btn.danger`). No action is plain text. Heights: 36 px (`.btn`) or 32 px
   (`.btn.sm`); icon buttons 32 px.
2. **Form controls are ours.** Never the browser's own select arrow, checkbox, radio, file button or disclosure
   triangle: the shared CSS draws every `<select>`, checkbox, radio, `input[type=file]` and `<summary>`. Switches are
   `input.switch` (primary color when on).
3. **Short text.** A group shows its title and at most one short line. Longer help goes behind an ⓘ (`InfoTip` in
   `web/ui.tsx`); `SetGroup`'s `note` does this by itself when the note is longer than one line.
   The iPhone app does not use an ⓘ: its settings keep the full footer text (iOS convention).
4. **Rows.** The name first, its meta under it; a state is a badge (`.badge`, `.badge.outline`, `.badge.ok`,
   `.badge.bad`), not a long "a · b · c" text on the right. The row's main action is an outline button; the rest goes
   into its ⋯ menu.
5. **Colors.** Only the tokens of `design/tokens.json` (generated into `web/tokens.css`, `node scripts/tokens.mjs`). Green means live or connected, red means failed or
   destructive; nothing else is colored.
6. **Type.** Only the sizes of the type scale (`--fs-*`). Page titles `--fs-2xl`, group titles `--fs-lg`, body
   `--fs-md`, meta `--fs-sm`.

A new page or component follows these rules from its first version; screenshots of every UI change (light and dark)
go into its PR.

## Design lint

`pnpm design:check` (CI, job "Typecheck, test, build") reads web, iOS and Android and fails on new raw colors,
font sizes, radii, z-index values, fixed inline styles, inline `<svg>` outside `web/icons.tsx`, own dialogs,
`var(--…)` names that no file defines, and one-off parts: a `<button>` with a class of its own (`button-raw`), a
hand-written class of a part that has a component (`part-class`, `badge` → `<Badge>`, `notice` and `field-error` → `<Notice>`, `dot` → `<Dot>`, `progress` → `<Progress>`, `empty` → `<Empty>`, `seg` → `<Segmented>`, `chip-btn` → `<Chip>`, `menu` → `<Menu>`), a hand-made `role="menu"` popover (`menu-raw`), `all: unset`
(`css-unset`), a selector given a rule a second time outside `@media` (`selector-dup`; `.a, .b { … }` lists are fine),
and every rule in `web/styles.css` (`styles-rule`: that file only shrinks, new CSS goes into `web/css/`). Today's findings are in `design/lint-baseline.json`; the counts may only go
down: after a fix run `node scripts/design-lint.mjs --update`. `--list` prints every finding. A value that must
stay gets `design-lint: allow <reason>` on its line. Rules and tests: `scripts/design-lint.mjs`.

## Design audit

`pnpm build && pnpm design:audit` opens every main page (the gallery `#/design`, the task list, To-dos, Later,
Scheduled, Bots, Hire a Bot and the Settings sections) on a test instance with demo data in headless Chrome, at desktop
width (light and dark), the desktop app's narrow window (760 px) and phone width (light and dark). It also opens
states that only show after a key or a click (`STATES` in `scripts/design-audit.mjs`: ⌘K, ?, ⇧A, ⇧P, a settings
search, an open setup item), and the gallery's "Notices in place" shows the floating parts (toast, update panel, setup
checklist) with long texts in the page, so their wrapping is checked at every width. A new dialog or floating part
goes into one of the two. It checks what the static lint cannot see:

- axe-core (WCAG 2.2 AA): contrast, names of buttons and fields, roles;
- colors, font sizes and radii on screen that are no token value;
- pages wider than the screen (sideways overflow);
- errors in the page.

Like the lint it ratchets: `design/audit-baseline.json` holds the counts per page, view and rule, which may only go
down (`--update` after a fix, `--list` shows each finding, `--only design,todos` runs a few pages). `--shots <dir>`
writes a screenshot per page and view, `--compare <old dir>` marks the screens that look different
(`scripts/pngdiff.mjs`, `<dir>/diff/*.png`, `<dir>/summary.md`). The workflow `.github/workflows/design.yml` runs it
on every PR that touches the web UI, compares with the newest screenshots from master and lists the changed screens
in the job summary. Chrome comes from `$CHROME` or the usual places (`scripts/headless.mjs`).
