---
paths:
  - "web/picker.ts"
  - "web/picker.test.ts"
---

Element picker (like Claude desktop's): the preview's pick button (P, ⌘K "Pick an element in the preview"; desktop app) runs `pickInPage` of `web/picker.ts` in the page through the webview's `executeJavaScript` (one self-contained function, its overlay in a closed shadow root, so strict CSP and Trusted Types pages work; open shadow roots and same-site frames too). Click picks, ⇧-click picks more, ↑/↓ parent/child, Enter picks, Esc stops. Each pick: tag, text, selector, box, styles, HTML and the component with its source line (React fibers through the module's source map, Vue, Svelte, Angular). `ArtifactPane` crops its screenshot with `capturePage` and sends it to the chat (`PICKED_EVENT`), where it becomes an image tile with `[image #n]`; `pickBlock` writes the "Elements picked in the preview" block between the text and the file list, `splitPicks` reads it back for the chat. Tests `web/picker.test.ts`.
