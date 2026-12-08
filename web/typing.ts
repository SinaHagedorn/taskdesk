// One rule for every key handler of the app: a key typed into a field is text, never a Taskdesk shortcut.
// A field is a text input, a text area, a select, anything editable, the terminal, and an embedded page (the preview's
// iframe or the desktop app's <webview>, a widget's frame): its keys are its own. The desktop app passes keys the
// preview's page did not handle on to Taskdesk's page with `document.body` as the target and the <webview> as the
// focused element, so the check looks at the focus too, not only at the event's target.

const FIELD = "input, textarea, select, [contenteditable]:not([contenteditable='false']), .term, .xterm, iframe, webview";

/** Whether `el` is (or is inside) a field or an embedded page. */
export function inField(el: EventTarget | null | undefined): boolean {
  return typeof Element !== "undefined" && el instanceof Element && !!el.closest(FIELD);
}

/** Whether a key now is typing: the event's target or the focused element is a field or an embedded page. */
export function isTyping(e?: Event | null): boolean {
  return inField(e?.target) || (typeof document !== "undefined" && inField(document.activeElement));
}

