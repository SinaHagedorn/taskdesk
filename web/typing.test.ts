import { test } from 'node:test';
import assert from 'node:assert/strict';

// No DOM in these tests: a tiny Element whose closest() matches by tag name, class or attribute along its parents.
class El {
  tagName: string;
  parent: El | null;
  cls: string;
  attrs: Record<string, string>;
  constructor(tagName: string, parent: El | null = null, cls = '', attrs: Record<string, string> = {}) {
    this.tagName = tagName;
    this.parent = parent;
    this.cls = cls;
    this.attrs = attrs;
  }
  matches(sel: string) {
    return sel.split(',').map((s) => s.trim()).some((s) => {
      if (s.startsWith('.')) return this.cls.split(' ').includes(s.slice(1));
      if (s.startsWith('[contenteditable]')) return 'contenteditable' in this.attrs && this.attrs.contenteditable !== 'false';
      return this.tagName.toLowerCase() === s;
    });
  }
  closest(sel: string): El | null {
    for (let e: El | null = this; e; e = e.parent) if (e.matches(sel)) return e;
    return null;
  }
}
(globalThis as any).Element = El;
const doc = { activeElement: null as El | null };
(globalThis as any).document = doc;
const { inField, isTyping } = await import('./typing.ts');

const body = new El('BODY');
const key = (target: El) => ({ target }) as unknown as Event;

test('text fields, selects, editable text and the terminal are fields', () => {
  for (const el of [new El('INPUT', body), new El('TEXTAREA', body), new El('SELECT', body), new El('DIV', body, '', { contenteditable: 'true' }), new El('SPAN', new El('DIV', body, 'term'))])
    assert.equal(inField(el as unknown as Element), true, el.tagName);
  assert.equal(inField(new El('DIV', body, '', { contenteditable: 'false' }) as unknown as Element), false);
  assert.equal(inField(new El('BUTTON', body) as unknown as Element), false);
  assert.equal(inField(null), false);
});

test('a key the preview passes on (target body, focus on its <webview> or iframe) is typing, not a shortcut', () => {
  for (const tag of ['WEBVIEW', 'IFRAME']) {
    doc.activeElement = new El(tag, body);
    assert.equal(isTyping(key(body)), true, tag);
    assert.equal(isTyping(), true, tag);
  }
});

test('a key on the page with nothing focused is a shortcut', () => {
  doc.activeElement = body;
  assert.equal(isTyping(key(body)), false);
  assert.equal(isTyping(key(new El('INPUT', body))), true);
});
