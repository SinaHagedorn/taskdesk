// lib/plugins.mjs: plugin MCP servers that a connector already covers are denied by name in settings.json, survive a
// plugin reinstall, come back when the connector goes, and never touch denials the person or other kit parts made.
// Run: node --test test/*.test.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ckplugins-')))
process.env.HOME = root
process.env.TASKDESK_KIT_HOME = path.join(root, '.config', 'taskdesk')
const { applyPluginServers, covered, pluginInstalled, pluginServers, serversOf } = await import('../lib/plugins.mjs')

const write = (f, v) => (fs.mkdirSync(path.dirname(f), { recursive: true }), fs.writeFileSync(f, typeof v === 'string' ? v : JSON.stringify(v)))
const read = f => JSON.parse(fs.readFileSync(f, 'utf8'))
const settings = path.join(root, '.claude', 'settings.json')
const kit = process.env.TASKDESK_KIT_HOME
const cache = path.join(root, '.claude', 'plugins', 'cache', 'official')

function install(plugin, version, mcp) {
  const dir = path.join(cache, plugin, version)
  fs.rmSync(path.join(cache, plugin), { recursive: true, force: true })
  write(path.join(dir, '.claude-plugin', 'plugin.json'), { name: plugin })
  if (mcp) write(path.join(dir, '.mcp.json'), { mcpServers: mcp })
  const file = path.join(root, '.claude', 'plugins', 'installed_plugins.json')
  const all = fs.existsSync(file) ? read(file) : { version: 2, plugins: {} }
  all.plugins[`${plugin}@official`] = [{ scope: 'user', installPath: dir, version }]
  write(file, all)
}
const connectors = c => write(path.join(kit, 'connectors.json'), { connectors: c })
const denied = () => read(settings).deniedMcpServers

test('serversOf reads .mcp.json (wrapped or flat) and plugin.json mcpServers', () => {
  const dir = path.join(root, 'p1')
  write(path.join(dir, '.mcp.json'), { a: { type: 'http', url: 'https://a.example' } })
  write(path.join(dir, '.claude-plugin', 'plugin.json'), { mcpServers: { b: { command: 'b' } } })
  assert.deepEqual(Object.keys(serversOf(dir)).sort(), ['a', 'b'])
  write(path.join(dir, '.claude-plugin', 'plugin.json'), { mcpServers: './extra.json' })
  write(path.join(dir, 'extra.json'), { mcpServers: { c: { url: 'https://c.example' } } })
  assert.deepEqual(Object.keys(serversOf(dir)).sort(), ['a', 'c'])
})

test('covered: by URL host, by service name with or without account, never what keepPluginServers lists', () => {
  const plugins = [
    { id: 'plugin:vercel:vercel', plugin: 'vercel', server: 'vercel', url: 'https://mcp.vercel.com' },
    { id: 'plugin:gh:github', plugin: 'gh', server: 'github', url: null },
    { id: 'plugin:other:thing', plugin: 'other', server: 'thing', url: 'https://thing.example' },
  ]
  const conns = {
    'vercel-acme': { url: 'https://mcp.vercel.com/', account: 'acme' },
    'github-acme': { url: 'https://api.githubcopilot.com/mcp/', account: 'acme' },
  }
  assert.deepEqual(covered(plugins, conns), [
    { id: 'plugin:gh:github', by: 'github-acme' },
    { id: 'plugin:vercel:vercel', by: 'vercel-acme' },
  ])
  assert.deepEqual(covered(plugins, { vercel: { url: 'https://elsewhere.example' } }), [{ id: 'plugin:vercel:vercel', by: 'vercel' }])
  assert.deepEqual(covered(plugins, conns, ['plugin:vercel:vercel']).map(c => c.id), ['plugin:gh:github'])
  assert.deepEqual(covered(plugins, {}), [])
})

test('apply: denies the covered plugin server, keeps others, survives a reinstall, undoes itself', () => {
  write(settings, { enabledPlugins: { 'vercel@official': true, 'docs@official': true }, deniedMcpServers: [{ serverName: 'mine' }] })
  install('vercel', '0.50.0', { vercel: { type: 'http', url: 'https://mcp.vercel.com' } })
  install('docs', '1.0.0', null)
  assert.deepEqual(pluginServers().map(p => p.id), ['plugin:vercel:vercel'])

  // No connector for Vercel (Bob's local setup without one): nothing changes.
  connectors({ linear: { url: 'https://mcp.linear.app/mcp' } })
  assert.deepEqual(applyPluginServers(), [])
  assert.deepEqual(denied(), [{ serverName: 'mine' }])

  connectors({ 'vercel-acme': { url: 'https://mcp.vercel.com/', account: 'acme' } })
  assert.deepEqual(applyPluginServers(), ['- plugin:vercel:vercel (plugin connector off: vercel-acme covers it)'])
  assert.deepEqual(denied(), [{ serverName: 'mine' }, { serverName: 'plugin:vercel:vercel' }])
  assert.deepEqual(applyPluginServers(), [], 'a second run changes nothing')

  // A plugin update or reinstall brings the server file back; the denial is in settings.json and stays.
  install('vercel', '0.51.0', { vercel: { type: 'http', url: 'https://mcp.vercel.com' } })
  assert.deepEqual(applyPluginServers(), [])
  assert.deepEqual(denied(), [{ serverName: 'mine' }, { serverName: 'plugin:vercel:vercel' }])

  // The connector goes: the plugin's own server comes back; the person's own denial stays.
  connectors({})
  assert.deepEqual(applyPluginServers(), ['+ plugin:vercel:vercel (plugin connector back on)'])
  assert.deepEqual(denied(), [{ serverName: 'mine' }])

  // Disabled plugin: not looked at.
  connectors({ 'vercel-acme': { url: 'https://mcp.vercel.com/', account: 'acme' } })
  write(settings, { ...read(settings), enabledPlugins: { 'vercel@official': false } })
  assert.deepEqual(applyPluginServers(), [])
})

test('apply: a denial the person made for the same server is theirs and stays when the connector goes', () => {
  write(path.join(kit, 'plugin-mcp-denied.json'), { names: [] })
  write(settings, { enabledPlugins: { 'vercel@official': true }, deniedMcpServers: [{ serverName: 'plugin:vercel:vercel' }] })
  install('vercel', '0.50.0', { vercel: { type: 'http', url: 'https://mcp.vercel.com' } })
  connectors({ 'vercel-acme': { url: 'https://mcp.vercel.com/', account: 'acme' } })
  assert.deepEqual(applyPluginServers(), [])
  connectors({})
  assert.deepEqual(applyPluginServers(), [])
  assert.deepEqual(denied(), [{ serverName: 'plugin:vercel:vercel' }])
})

test('apply: keepPluginServers in config.json keeps the plugin server on', () => {
  write(path.join(kit, 'plugin-mcp-denied.json'), { names: [] })
  write(settings, { enabledPlugins: { 'vercel@official': true } })
  write(path.join(kit, 'config.json'), { profiles: [], keepPluginServers: ['plugin:vercel:vercel'] })
  connectors({ 'vercel-acme': { url: 'https://mcp.vercel.com/', account: 'acme' } })
  assert.deepEqual(applyPluginServers(), [])
  assert.equal(read(settings).deniedMcpServers, undefined)
})

test('pluginInstalled: from Claude Code\'s list, only when its folder is there', () => {
  const file = path.join(root, 'pi', 'installed_plugins.json')
  const dir = path.join(root, 'pi', 'cache', 'docs', '1')
  assert.equal(pluginInstalled('docs@m', { installed: file }), false) // no list yet
  write(file, { version: 2, plugins: { 'docs@m': [{ scope: 'user', installPath: dir, version: '1' }] } })
  assert.equal(pluginInstalled('docs@m', { installed: file }), false) // listed, folder gone
  fs.mkdirSync(dir, { recursive: true })
  assert.equal(pluginInstalled('docs@m', { installed: file }), true)
  assert.equal(pluginInstalled('other@m', { installed: file }), false)
  write(file, 'not json')
  assert.equal(pluginInstalled('docs@m', { installed: file }), false)
})
