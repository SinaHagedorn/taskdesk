import { test } from 'node:test'
import assert from 'node:assert/strict'
import { lintText, compare, definedProps, listFiles } from './design-lint.mjs'

const rules = (file, text, defined) => lintText(file, text, defined).map(x => x.rule)

test('CSS: raw values outside :root are findings, tokens are not', () => {
  const css = [
    ':root { --ink: #111; --fs-sm: 13px; }',
    '@media (prefers-color-scheme: dark) {',
    '  :root {',
    '    --ink: #eee;',
    '  }',
    '}',
    '.a { color: var(--ink); font-size: var(--fs-sm); border-radius: var(--radius-sm); }',
    '.b { color: #fff; }',
    '.c { font-size: 12px; }',
    '.d { border-radius: 10px; }',
    '.e { z-index: 40; }',
    '.f { border-radius: 999px; z-index: 5; font-size: 0; }',
    '.g { background: rgb(var(--ink-rgb) / .1); }',
    '.h { background: rgba(0,0,0,.5); }',
    '.j { font: 600 12px/1 var(--font-mono); }',
    '.i { color: #fff; } /* design-lint: allow brand */',
  ].join('\n')
  assert.deepEqual(rules('web/x.css', css), ['color-raw', 'font-size-raw', 'radius-raw', 'z-index-raw', 'color-raw', 'font-size-raw'])
})

test('CSS: hex inside comments and url(#id) is not a color', () => {
  assert.deepEqual(rules('web/x.css', '/* #fff */\n.a { mask: url(#m); }'), [])
})

test('TSX: inline svg, dialog, fixed inline styles and hex colors', () => {
  const tsx = [
    'const a = <svg viewBox="0 0 1 1" />',
    'const b = <div role="dialog" />',
    'const c = <span style={{ fontSize: 12 }} />',
    'const d = <span style={{ left: x, background: color(name) }} />',
    'const e = "#ff0000"',
    'const f = <a href="#/settings">x</a>',
    'const g = <button className="btn primary" />',
    'const h = <button className={`icon-btn ${on ? "on" : ""}`} />',
    'const k = <button className="btn-row" />',
  ].join('\n')
  assert.deepEqual(rules('web/X.tsx', tsx), ['svg-inline', 'dialog-raw', 'inline-style', 'color-raw', 'btn-class', 'btn-class', 'button-raw'])
  assert.deepEqual(rules('web/ui/parts.tsx', 'const g = <button className="btn primary" />'), [])
})

test('Exempt files: icons and the shared parts', () => {
  assert.deepEqual(rules('web/icons.tsx', 'const i = <svg fill="#fff" />'), [])
  assert.deepEqual(rules('web/ui.tsx', '<div role="dialog" />'), [])
})

test('Phone apps: colors only in the theme files', () => {
  assert.deepEqual(rules('ios/Taskdesk/Todos.swift', 'let c = Color(hex: 0xff0000)'), ['color-raw'])
  assert.deepEqual(rules('ios/Taskdesk/Theme.swift', 'let c = Color(hex: 0xff0000)'), [])
  assert.deepEqual(rules('android/app/X.kt', 'val c = Color(0xFF8B5CF6)'), ['color-raw'])
  assert.deepEqual(rules('android/app/ui/Theme.kt', 'val c = Color(0xFF8B5CF6)'), [])
})

test('Unknown tokens: var() of a property nobody defines', () => {
  const defined = definedProps([':root { --ink: #000; }', 'el.style.setProperty("--k", v)'])
  assert.deepEqual(rules('web/x.css', '.a { color: var(--ink); --k: 1; }\n.b { color: var(--muted, #f00); }\n.c { color: var(--k); }', defined), ['token-unknown', 'color-raw'])
})

test('Ratchet: up is drift, down asks for a baseline update', () => {
  const { up, down } = compare({ a: { r: 3 }, b: { r: 1 } }, { a: { r: 2 }, c: { r: 4 } })
  assert.deepEqual(up.map(u => `${u.file}:${u.was}>${u.now}`).sort(), ['a:2>3', 'b:0>1'])
  assert.deepEqual(down.map(d => `${d.file}:${d.was}>${d.now}`), ['c:4>0'])
})

test('Reads web, iOS and Android files', () => {
  const files = listFiles()
  assert.ok(files.includes('web/styles.css'))
  assert.ok(files.some(f => f.startsWith('ios/') && f.endsWith('.swift')))
  assert.ok(files.some(f => f.startsWith('android/') && f.endsWith('.kt')))
  assert.ok(!files.some(f => /\.test\./.test(f)))
})

test('TSX: a <button> with a class of its own is button-raw (also over several lines); btn and icon-btn are not', () => {
  const tsx = [
    'const a = <button type="button" className="apps-act" onClick={go}>x</button>',
    'const b = <button',
    '  type="button"',
    '  className={on ? "on" : ""}',
    '  onClick={() => pick(1)}',
    '>x</button>',
    'const c = <button type="button" onClick={go}>plain</button>',
    'const d = <button type="button" className="btn sm" onClick={go}>x</button>',
    'const e = <span className="badge ok">Live</span>',
    'const f = <div className="mrow field-error">{error}</div>',
    'const g = <p className="notice danger">x</p>',
    'const h = <p className="field-errors-list">x</p>',
  ].join('\n')
  assert.deepEqual(rules('web/x.tsx', tsx), ['button-raw', 'button-raw', 'btn-class', 'part-class', 'part-class', 'part-class'])
  assert.deepEqual(rules('web/ui/parts.tsx', tsx), [])
})

test('CSS: all: unset, and every rule of web/styles.css counts as a styles-rule', () => {
  assert.deepEqual(rules('web/css/x.css', '.a { all: unset; cursor: pointer; }'), ['css-unset'])
  assert.deepEqual(rules('web/styles.css', '.a { color: var(--ink); }\n@media (x) { .a { color: var(--ink); } }\n.b, .c { color: var(--ink); }'), ['styles-rule', 'styles-rule'])
})

test('selector-dup: a selector ruled again elsewhere; @media, selector lists and allow lines are fine', async () => {
  const { duplicateSelectors } = await import('./design-lint.mjs')
  const texts = {
    'web/styles.css': '.a { color: red; }\n.b, .a { margin: 0; }\n@media (max-width: 9px) { .a { color: blue; } }\n',
    'web/css/x.css': '.a { padding: 0; }\n.c { padding: 0; }\n/* design-lint: allow reason */\n.c { margin: 0; }\n',
  }
  assert.deepEqual(duplicateSelectors(texts).map(x => `${x.file}:${x.line}`), ['web/css/x.css:1'])
})
