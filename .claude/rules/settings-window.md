---
paths:
  - "web/Settings.tsx"
  - "web/css/settings-apple.css"
  - "web/css/settings-popup.css"
  - "web/css/settings-phone.css"
---

Settings (⌘,), `web/Settings.tsx`: the look of a computer's or phone's own system settings.

- **Where it shows.** Wide screens: a large window over the app (`.settings.popup`, `web/css/settings-popup.css`: up to 1360 px wide, the full height less 32 px above and below). The app stays visible behind a dimmed backdrop (`.settings-scrim`, stronger in dark mode); esc, the close button or a click on the backdrop closes it. Under 700 px it is full screen with a back link, a list first and then one page (`web/css/settings-phone.css`). "Beside the chat" (⇧⌘,) puts it next to the chat instead, with the same layout (the sections in a column on the left, narrower; `web/css/settings-beside.css`). Beside is only for one opening (`settingsBeside` in `App.tsx`, not saved): an agent's `open_artifact #/settings/…` or the person's own ⇧⌘, / beside button; ⌘, and the profile menu always open the window, and closing Settings ends beside.
- **The list.** The profile on top as one row like the others (Profile settings, the person's picture or first letter in the tile's place, no second line; the page: name, picture, signed in as), then groups Preferences, AI agents, Connections, Taskdesk, with the sections, order and labels of the shared spec (`web/settings.cases.json`, built by `webSettingsSections` in `web/settingstree.ts`; see `settings-parity`): App adds only states, keys and runtime hiding. Each section has an icon tile in its group's colour (`data-group` on `Tile`, tokens `tile-*` in `design/tokens.json`: Preferences blue, AI agents purple, Connections green, Taskdesk orange). Pages inside another (a messenger in Chat apps, GitHub in Connectors) have a `parent`; tabs of one page (Load in AI cost, Keys in Passwords and keys) have `tab`. A setting goes to the page of its domain (see `settings-parity`); a module's switch sits on top of its page.
- **Rows.** `SetRow` / `SetSwitch`: `tip` and `sub` hide behind an ⓘ (tap or click to open, esc or a click elsewhere closes, an accessible name per row: "More about <label>"). Put what a person must see in `status` (a visible line under the label: a problem, a state) or in a group's `foot` / `SetFoot` (a visible footnote: a warning, privacy). Keep ⓘ texts few: none that only repeats the label.
- **Rarely used** settings go into `SetAdvanced` (a fold at the end of the page).
- Every fixed label still goes into `SETTINGS_INDEX` (`web/settingssearch.ts`, see `settings-search`), in page order; a row of a shared page also goes into the spec.
