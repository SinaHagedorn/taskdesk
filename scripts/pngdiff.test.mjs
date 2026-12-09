import { test } from 'node:test'
import assert from 'node:assert/strict'
import { decodePng, encodePng, comparePng } from './pngdiff.mjs'
import { countFindings, compareCounts, tokenNames, PAGES, STATES, VIEWS } from './design-audit.mjs'

const img = (w, h, fill) => ({ width: w, height: h, data: Buffer.alloc(w * h * 4, 0).fill(Buffer.from(fill)) })

test('encode then decode gives the same pixels', () => {
  const a = img(7, 5, [10, 20, 30, 255])
  a.data[4 * 8] = 200
  const back = decodePng(encodePng(a))
  assert.equal(back.width, 7)
  assert.deepEqual(back.data, a.data)
})

test('comparePng: same is unchanged, a changed block is counted, small noise is not', () => {
  const a = img(40, 40, [255, 255, 255, 255])
  const same = comparePng(encodePng(a), encodePng(a))
  assert.equal(same.changed, false)
  const b = img(40, 40, [255, 255, 255, 255])
  for (let i = 0; i < 100; i++) b.data.set([0, 0, 0, 255], i * 4)
  const r = comparePng(encodePng(a), encodePng(b))
  assert.equal(r.changed, true)
  assert.equal(r.pixels, 100)
  assert.ok(decodePng(r.diffPng).width === 40)
  const noise = img(40, 40, [250, 250, 250, 255])
  assert.equal(comparePng(encodePng(a), encodePng(noise)).changed, false)
  assert.equal(comparePng(encodePng(a), encodePng(img(41, 40, [0, 0, 0, 255]))).sizeChanged, true)
})

test('audit counts and ratchet', () => {
  const c = countFindings([{ page: 'design', view: 'phone-dark', rule: 'axe:color-contrast' }, { page: 'design', view: 'phone-dark', rule: 'axe:color-contrast' }])
  assert.deepEqual(c, { 'design/phone-dark': { 'axe:color-contrast': 2 } })
  const { up, down } = compareCounts(c, { 'design/phone-dark': { 'axe:color-contrast': 3 }, 'home/phone-dark': { 'overflow-x': 1 } }, new Set(['design/phone-dark']))
  assert.equal(up.length, 0)
  assert.deepEqual(down.map(d => d.rule), ['axe:color-contrast'])
})

test('the audit knows the tokens, pages and views', () => {
  const t = tokenNames()
  assert.ok(t.colors.includes('ink') && t.fontSizes.includes('fs-md') && t.radii.includes('radius-sm'))
  assert.equal(PAGES[0][0], 'design')
  assert.deepEqual(VIEWS.map(v => v.width), [1280, 1280, 760, 420, 420])
  // States have unique ids, distinct from the pages, and steps the runner knows.
  const ids = [...PAGES, ...STATES].map(([id]) => id)
  assert.equal(new Set(ids).size, ids.length)
  for (const [, hash, steps] of STATES) {
    assert.ok(hash.startsWith('#/'))
    for (const st of steps) assert.ok(st.key || st.click || st.type, JSON.stringify(st))
  }
})
