---
paths:
  - "design/tokens.json"
  - "scripts/tokens.mjs"
  - "ios/Taskdesk/Theme.swift"
  - "android/app/src/main/java/dev/taskdesk/mobile/ui/Theme.kt"
  - "web/ui.tsx"
  - "web/ui/**"
  - "web/ui/classes.ts"
  - "web/DesignGallery.tsx"
  - "scripts/design-lint.mjs"
  - "design/lint-baseline.json"
  - "scripts/design-audit.mjs"
  - "design/audit-baseline.json"
  - "scripts/headless.mjs"
  - "scripts/pngdiff.mjs"
  - ".github/workflows/design.yml"
---

Design system (docs/design-system.md): `design/tokens.json` is the one source of the tokens (`scripts/tokens.mjs` writes `web/tokens.css` and checks the phone apps' `Theme.swift`/`Theme.kt` against it, tested); the shared parts are `web/ui.tsx` + `web/ui/` (`Button`, `IconButton`, `Badge`, `Kbd`, `Switch`, `Icon`, `Spinner`, `Dialog`; classes in `web/ui/classes.ts`, tested); the gallery `#/design` (`web/DesignGallery.tsx`, G D) shows every token and part. Checks that ratchet (counts may only go down): `scripts/design-lint.mjs` (`design/lint-baseline.json`, part of `pnpm design:check` in CI) and `scripts/design-audit.mjs` (`design/audit-baseline.json`: every main page in headless Chrome through `scripts/headless.mjs`, axe-core and token checks, screenshots compared by `scripts/pngdiff.mjs`; workflow `design.yml`). New UI uses the shared parts and tokens only; run `pnpm design:check` before you commit.
