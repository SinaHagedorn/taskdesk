#!/usr/bin/env node
// design-audit: the running app checked against the design system, page by page (docs/design-system.md).
//
// It starts a throwaway Taskdesk (its own data folder and port, never the service's sockets) on the built web UI
// (`pnpm build` first), opens every page and state (STATES) in five views (desktop and phone width, light and dark, and a 760 px window) in headless Chrome
// (scripts/headless.mjs) and reports per page and view:
//
//   off-token-color   a text, background or border color that is no token (rgb compared; alpha from color-mix is fine)
//   off-token-size    a font size outside the --fs-* scale
//   off-token-radius  a corner radius outside the --radius-* scale (0, circles and pills are fine)
//   overflow-x        the page scrolls sideways, or an element sticks out of the window
//   js-error          an uncaught error on the page
//   state-missing     a state's click found nothing (the state no longer opens: fix STATES)
//   axe:<rule>        an accessibility rule of axe-core (WCAG 2.2 AA: contrast, names, target size, ARIA, …)
//
// Counts per page, view and rule are kept in design/audit-baseline.json, like the design lint: up fails (new drift),
// down asks for `--update` (a ratchet). `--list` prints each finding with its element.
//
//   node scripts/design-audit.mjs [--update] [--list] [--only design,todos] [--shots <dir>] [--compare <dir>]
//
// --shots writes one PNG per page and view; --compare <dir> compares them with an earlier --shots folder (the
// visual check: scripts/pngdiff.mjs) and writes <shots>/diff/*.png and <shots>/summary.md.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { launch, newPage } from './headless.mjs'
import { comparePng } from './pngdiff.mjs'

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const BASELINE = 'design/audit-baseline.json'

/** The pages the audit opens: the gallery first (every shared part), then the app's own pages. */
export const PAGES = [
  ['design', '#/design'],
  ['home', '#/'],
  ['todos', '#/todos'],
  ['later', '#/later'],
  ['scheduled', '#/scheduled'],
  ['bots', '#/bots'],
  ['hire', '#/bots/new'],
  ...['app', 'behavior', 'notifications', 'voice', 'care', 'accounts', 'usage', 'memory', 'connectors', 'passwords', 'places', 'network'].map(s => [`settings-${s}`, `#/settings/${s}`]),
]

/**
 * States: a page after a few steps, for what only shows after a key or a click (dialogs, the palette, a search, an
 * open checklist item). Each step: { key, mods } a key press, { click } a CSS selector, { type } text into the focus.
 */
export const STATES = [
  ['palette', '#/', [{ key: 'k', mods: ['meta'] }]],
  ['help', '#/', [{ key: '?', mods: ['shift'] }]],
  ['accounts', '#/', [{ key: 'A', mods: ['shift'] }]],
  ['places', '#/', [{ key: 'P', mods: ['shift'] }]],
  ['settings-search', '#/settings/app', [{ click: '.settings-search input' }, { type: 'language' }]],
  ['design-setup-open', '#/design', [{ click: '.dg-rail .sr-head' }]],
]

export const VIEWS = [
  { id: 'desktop-light', width: 1280, height: 900, dark: false },
  { id: 'desktop-dark', width: 1280, height: 900, dark: true },
  // The desktop app's window made narrow (next to Chrome), where the sidebar and the chat share 760 px.
  { id: 'window-light', width: 760, height: 860, dark: false },
  { id: 'phone-light', width: 420, height: 860, dark: false },
  { id: 'phone-dark', width: 420, height: 860, dark: true },
]

/** axe-core rules that are about design and access (the rest is noise for an app shell). */
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

/** Runs in the page: the token checks. Returns [{ rule, el, detail }]. */
function pageChecks(tokens) {
  const probe = document.createElement('div')
  document.body.appendChild(probe)
  const rgbOf = v => {
    probe.style.color = ''
    probe.style.color = v
    const m = /rgba?\(([\d.]+),?\s*([\d.]+),?\s*([\d.]+)/.exec(getComputedStyle(probe).color)
    return m ? `${Math.round(+m[1])},${Math.round(+m[2])},${Math.round(+m[3])}` : null
  }
  const palette = new Set(['0,0,0', '255,255,255'])
  for (const n of tokens.colors) { const c = rgbOf(`var(--${n})`); if (c) palette.add(c) }
  const ink = getComputedStyle(document.documentElement).getPropertyValue('--ink-rgb').trim().split(/\s+/).join(',')
  if (ink) palette.add(ink)
  const px = v => { probe.style.width = v; return getComputedStyle(probe).width }
  const sizes = new Set(tokens.fontSizes.map(n => px(`var(--${n})`)))
  const radii = new Set(['0px', ...tokens.radii.map(n => px(`var(--${n})`))])
  probe.remove()
  const name = el => {
    const id = el.id ? `#${el.id}` : ''
    const cls = typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/).slice(0, 3).join('.') : ''
    return `${el.tagName.toLowerCase()}${id}${cls}`
  }
  const out = []
  const seen = new Set()
  const add = (rule, el, detail) => {
    const key = `${rule}|${name(el)}|${detail}`
    if (seen.has(key)) return
    seen.add(key)
    out.push({ rule, el: name(el), detail })
  }
  const parse = c => /rgba?\(([\d.]+),?\s*([\d.]+),?\s*([\d.]+)(?:[,/]\s*([\d.]+))?/.exec(c)
  const W = innerWidth
  const all = [...document.querySelectorAll('body *')]
  for (const el of all.slice(0, 4000)) {
    if (el.closest('svg') && el.tagName.toLowerCase() !== 'svg') continue
    if (el.closest('[data-design-audit="skip"], .dg-chip, .dg-box, .dg-bar, .xterm, iframe, webview, .md pre, .md code')) continue
    const r = el.getBoundingClientRect()
    if (r.width === 0 || r.height === 0) continue
    const cs = getComputedStyle(el)
    if (cs.visibility === 'hidden' || cs.display === 'none' || +cs.opacity === 0) continue
    const hasText = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())
    const checks = [['color', hasText], ['backgroundColor', true], ['borderTopColor', parseFloat(cs.borderTopWidth) > 0]]
    for (const [prop, on] of checks) {
      // A color code sets on the element itself is data (a person's or a Bot's color); the design lint checks fixed ones.
      if (!on || (prop === 'backgroundColor' && (el.style.background || el.style.backgroundColor)) || (prop === 'color' && el.style.color)) continue
      const m = parse(cs[prop])
      if (!m || (m[4] !== undefined && +m[4] === 0)) continue
      const rgb = `${Math.round(+m[1])},${Math.round(+m[2])},${Math.round(+m[3])}`
      if (!palette.has(rgb)) add('off-token-color', el, `${prop} rgb(${rgb})`)
    }
    if (hasText && !sizes.has(cs.fontSize)) add('off-token-size', el, cs.fontSize)
    const rad = cs.borderTopLeftRadius
    if (rad !== '0px' && !radii.has(rad) && !rad.includes('%') && parseFloat(rad) < Math.min(r.width, r.height) / 2 - 0.5 && parseFloat(rad) < 900) add('off-token-radius', el, rad)
    if (r.right > W + 1 && cs.position !== 'fixed' && !el.closest('[style*="overflow"], .page-scroll, .chat-scroll')) {
      // Only what the person can see: inside a scroller that clips it, sticking out is fine.
      let p = el.parentElement, clipped = false
      while (p && p !== document.body) { const o = getComputedStyle(p).overflowX; if (o !== 'visible') { clipped = true; break } p = p.parentElement }
      if (!clipped) add('overflow-x', el, `right ${Math.round(r.right)} > ${W}`)
    }
  }
  if (document.documentElement.scrollWidth > W + 1) out.push({ rule: 'overflow-x', el: 'html', detail: `scrollWidth ${document.documentElement.scrollWidth} > ${W}` })
  return out
}

/** The token names the in-page check needs, from design/tokens.json. */
export function tokenNames(t = JSON.parse(fs.readFileSync(path.join(ROOT, 'design/tokens.json'), 'utf8'))) {
  const isColor = v => /^#|^rgb|^hsl/.test(v)
  return {
    colors: [...Object.entries(t.theme).filter(([, v]) => isColor(v.light)).map(([k]) => k), ...Object.entries(t.static).filter(([, v]) => isColor(v)).map(([k]) => k)],
    fontSizes: Object.keys(t.static).filter(k => k.startsWith('fs-')),
    radii: Object.keys(t.static).filter(k => k.startsWith('radius-')),
  }
}

const freePort = () => new Promise(res => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)) }) })

/** A throwaway Taskdesk on the built UI. Returns { url, stop }. */
export async function startTaskdesk() {
  if (!fs.existsSync(path.join(ROOT, 'dist/index.html'))) throw new Error('No built UI: run pnpm build first.')
  const port = await freePort()
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'td-audit-'))
  // An empty home: the instance must not read this computer's Claude login, connectors or memory (demo data only,
  // and the same pages locally as in CI).
  const home = path.join(data, 'home')
  fs.mkdirSync(home, { recursive: true })
  const env = { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), TASKDESK_DATA: data, TASKDESK_PORT: String(port), TASKDESK_MODE: 'mac', TASKDESK_BROWSER: 'off', TASKDESK_WHATSAPP: 'off', TASKDESK_RETRO: 'off', TASKDESK_RELOGIN: 'off', TASKDESK_INBOX_SYNC: 'off', TASKDESK_PRICES: 'off', TASKDESK_VERSION_CHECK: 'off', TASKDESK_PUSH_RELAY: 'off', TASKDESK_REPORT_URL: 'off', TASKDESK_CLEANUP: 'off', TASKDESK_PRIVATE: '0' }
  delete env.TASKDESK_SOCKET
  for (const k of Object.keys(env)) if (/^(CLAUDE_|ANTHROPIC_|TASKDESK_ACCOUNT_|TASKDESK_SECRET_)/.test(k)) delete env[k]
  delete env.TASKDESK_ADMIN_SOCKET
  const proc = spawn(process.execPath, ['server/index.ts'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] })
  let log = ''
  proc.stdout.on('data', d => (log += d))
  proc.stderr.on('data', d => (log += d))
  const url = `http://127.0.0.1:${port}`
  const call = (p, body) => fetch(url + p, { method: body ? 'POST' : 'GET', headers: { 'x-taskdesk': '1', 'content-type': 'application/json' }, body: body && JSON.stringify(body) })
  for (let i = 0; ; i++) {
    try { if ((await call('/api/settings')).ok) break } catch {}
    if (i > 80 || proc.exitCode !== null) throw new Error('Taskdesk did not start:\n' + log.slice(-2000))
    await new Promise(r => setTimeout(r, 250))
  }
  // A person who finished the tour (demo name only), so pages open without the welcome screens.
  await call('/api/settings', { name: 'Alex' })
  await call('/api/onboarding', { action: 'finish', then: 'none' })
  const stop = async () => {
    const gone = new Promise(r => (proc.exitCode !== null ? r() : proc.once('exit', r)))
    proc.kill('SIGTERM')
    await Promise.race([gone, new Promise(r => setTimeout(r, 5000))])
    if (proc.exitCode === null) proc.kill('SIGKILL')
    fs.rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
  return { url, stop, log: () => log }
}

/** Run the audit; returns { findings: [{page, view, rule, el, detail}], shots: [file] }. */
export async function runAudit({ only = null, shots = null } = {}) {
  const axe = fs.readFileSync(path.join(ROOT, 'node_modules/axe-core/axe.min.js'), 'utf8')
  const names = tokenNames()
  const td = await startTaskdesk()
  const { browser, close } = await launch()
  const findings = [], files = []
  try {
    for (const view of VIEWS) {
      const page = await newPage(browser, { width: view.width, height: view.height, dark: view.dark })
      for (const [id, hash, steps = []] of [...PAGES, ...STATES]) {
        if (only && !only.includes(id)) continue
        const at = (rule, el, detail) => findings.push({ page: id, view: view.id, rule, el, detail })
        page.errors.length = 0
        // A query per page: a full load each time (a hash change alone keeps the last page's state and fires no load).
        await page.goto(`${td.url}/?audit=${id}${hash}`, { wait: 900 })
        for (const st of steps) {
          if (st.key) await page.key(st.key, st.mods)
          else if (st.type) await page.type(st.type)
          else if (st.click && !(await page.eval(sel => { const el = document.querySelector(sel); el?.focus?.(); el?.click(); return !!el }, st.click))) at('state-missing', st.click, 'nothing to click')
          await new Promise(r => setTimeout(r, 350))
        }
        for (const f of await page.eval(pageChecks, names)) at(f.rule, f.el, f.detail)
        await page.addScript(axe)
        const res = await page.eval(async tags => {
          const r = await window.axe.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] })
          return r.violations.map(v => ({ id: v.id, nodes: v.nodes.slice(0, 20).map(n => ({ el: String(n.target[0] ?? ''), detail: (n.failureSummary || '').split('\n').slice(1, 2).join(' ').slice(0, 160) })) }))
        }, AXE_TAGS)
        for (const v of res) for (const n of v.nodes) at(`axe:${v.id}`, n.el, n.detail)
        for (const e of page.errors) at('js-error', 'page', String(e).split('\n')[0].slice(0, 200))
        if (shots) {
          const f = path.join(shots, `${id}--${view.id}.png`)
          await page.screenshot(f)
          files.push(f)
        }
      }
      await page.close()
    }
  } finally {
    await close()
    await td.stop()
  }
  return { findings, shots: files }
}

export function countFindings(findings) {
  const c = {}
  for (const f of findings) {
    const k = `${f.page}/${f.view}`
    ;(c[k] ??= {})[f.rule] = (c[k][f.rule] ?? 0) + 1
  }
  return c
}

/** Same ratchet as the design lint: counts per key and rule may only fall. */
export function compareCounts(counts, baseline, keys = null) {
  const up = [], down = []
  const all = new Set([...Object.keys(counts), ...Object.keys(baseline)])
  for (const k of all) {
    if (keys && !keys.has(k)) continue
    const rules = new Set([...Object.keys(counts[k] ?? {}), ...Object.keys(baseline[k] ?? {})])
    for (const r of rules) {
      const now = counts[k]?.[r] ?? 0, was = baseline[k]?.[r] ?? 0
      if (now > was) up.push({ key: k, rule: r, was, now })
      else if (now < was) down.push({ key: k, rule: r, was, now })
    }
  }
  return { up, down }
}

const sorted = o => Object.fromEntries(Object.keys(o).sort().map(k => [k, typeof o[k] === 'object' ? sorted(o[k]) : o[k]]))

async function main(argv) {
  const arg = n => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : null }
  const only = arg('--only')?.split(',') ?? null
  const shots = arg('--shots'), against = arg('--compare')
  const { findings, shots: files } = await runAudit({ only, shots })
  const counts = countFindings(findings)
  const bpath = path.join(ROOT, BASELINE)
  if (argv.includes('--list')) for (const f of findings) console.log(`${f.page}/${f.view}  ${f.rule}  ${f.el}  ${f.detail}`)
  let code = 0
  if (argv.includes('--update')) {
    const base = only && fs.existsSync(bpath) ? JSON.parse(fs.readFileSync(bpath, 'utf8')) : {}
    for (const k of Object.keys(base)) if (only?.includes(k.split('/')[0])) delete base[k]
    fs.writeFileSync(bpath, JSON.stringify(sorted({ ...base, ...counts }), null, 2) + '\n')
    console.log(`design-audit: baseline written, ${findings.length} findings.`)
  } else {
    const baseline = fs.existsSync(bpath) ? JSON.parse(fs.readFileSync(bpath, 'utf8')) : {}
    const keys = only ? new Set([...PAGES, ...STATES].filter(([id]) => only.includes(id)).flatMap(([id]) => VIEWS.map(v => `${id}/${v.id}`))) : null
    const { up, down } = compareCounts(counts, baseline, keys)
    if (up.length) {
      console.error('design-audit: new design or access problems (docs/design-system.md):\n')
      for (const u of up) {
        console.error(`  ${u.key}  ${u.rule}: ${u.was} → ${u.now}`)
        const [pg, vw] = u.key.split('/')
        for (const f of findings.filter(f => f.page === pg && f.view === vw && f.rule === u.rule).slice(0, 8)) console.error(`      ${f.el}  ${f.detail}`)
      }
      code = 1
    }
    if (down.length) {
      console.error(`design-audit: ${down.length} count(s) went down. Lock it in: node scripts/design-audit.mjs --update`)
      for (const d of down) console.error(`  ${d.key}  ${d.rule}: ${d.was} → ${d.now}`)
      code = 1
    }
    if (!code) console.log(`design-audit: ok (${findings.length} known findings left in the baseline).`)
  }
  if (shots && against) {
    const rows = []
    fs.mkdirSync(path.join(shots, 'diff'), { recursive: true })
    for (const f of files) {
      const name = path.basename(f)
      const old = path.join(against, name)
      if (!fs.existsSync(old)) { rows.push([name, 'new page']); continue }
      const r = comparePng(fs.readFileSync(old), fs.readFileSync(f))
      if (r.changed) {
        fs.writeFileSync(path.join(shots, 'diff', name), r.diffPng)
        rows.push([name, r.sizeChanged ? 'size changed' : `${(r.ratio * 100).toFixed(2)} % of pixels changed`])
      }
    }
    const md = rows.length ? ['| Screen | Change |', '| --- | --- |', ...rows.map(([a, b]) => `| ${a.replace('.png', '')} | ${b} |`)].join('\n') : 'No screen changed.'
    fs.writeFileSync(path.join(shots, 'summary.md'), `### Screens that look different\n\n${md}\n`)
    console.log(`design-audit: ${rows.length} screen(s) changed against ${against}.`)
  }
  return code
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2)).then(c => process.exit(c), e => { console.error(e); process.exit(2) })
