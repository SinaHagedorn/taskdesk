#!/usr/bin/env node
// Makes web/slackemoji.json: Slack's emoji shortcodes (":thumbsup:") → the emoji, for the Inbox's Slack view
// (web/slackview.ts). Slack uses the shortcodes of iamcal/emoji-data, published on npm as emoji-datasource (MIT).
// Run it again for a new emoji release:
//   npm pack emoji-datasource@<version> && tar xzf emoji-datasource-<version>.tgz package/emoji.json
//   node scripts/slack-emoji.mjs package/emoji.json
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const src = process.argv[2]
if (!src) throw new Error('usage: node scripts/slack-emoji.mjs <emoji-datasource/emoji.json>')
const char = hex => String.fromCodePoint(...hex.split('-').map(h => parseInt(h, 16)))
const out = {}
for (const e of JSON.parse(fs.readFileSync(src, 'utf8')).sort((a, b) => a.sort_order - b.sort_order))
  for (const n of e.short_names ?? [e.short_name]) out[n] ??= char(e.unified)
// Skin tones come as their own shortcode after the emoji (":wave::skin-tone-3:").
for (const [i, n] of ['skin-tone-2', 'skin-tone-3', 'skin-tone-4', 'skin-tone-5', 'skin-tone-6'].entries()) out[n] = String.fromCodePoint(0x1f3fb + i)
const dest = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'slackemoji.json')
fs.writeFileSync(dest, JSON.stringify(out) + '\n')
console.log(`${Object.keys(out).length} shortcodes → ${dest}`)
