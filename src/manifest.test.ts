import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = join(import.meta.dirname, '..')
const manifest = JSON.parse(readFileSync(join(ROOT, 'orca-plugin.json'), 'utf8'))

test('manifestVersion, id, name, version, license, execution, pluginApi, main', () => {
  assert.equal(manifest.manifestVersion, 2)
  assert.equal(manifest.id, 'craftar-initiatives')
  assert.equal(manifest.name, 'Craftar Initiatives')
  assert.equal(manifest.version, '0.1.0')
  assert.equal(manifest.license, 'MIT')
  assert.equal(manifest.execution, 'trusted-worker')
  assert.equal(manifest.pluginApi, 1)
  assert.equal(manifest.main, 'src/worker.ts')
})

test('engines deep equal { orca: ">=1.4.314" }', () => {
  assert.deepEqual(manifest.engines, { orca: '>=1.4.314' })
})

test('repository and homepage', () => {
  assert.equal(manifest.repository, 'https://github.com/llima/craftar-initiatives')
  assert.equal(manifest.homepage, 'https://github.com/llima/craftar-initiatives')
})

test('author', () => {
  assert.deepEqual(manifest.author, { name: 'Luiz Lima' })
})

test('capabilities deep equal the two required ones', () => {
  assert.deepEqual(manifest.capabilities, [
    { kind: 'workspace:read' },
    { kind: 'settings:own' }
  ])
})

// The panel icon: logo's squares as list bullets (three squares left, three bars right)
const PANEL_ICON_PATH = 'M2.2 2h3.6a1.2 1.2 0 0 1 1.2 1.2v3.6a1.2 1.2 0 0 1 -1.2 1.2h-3.6a1.2 1.2 0 0 1 -1.2 -1.2v-3.6a1.2 1.2 0 0 1 1.2 -1.2zM2.2 9h3.6a1.2 1.2 0 0 1 1.2 1.2v3.6a1.2 1.2 0 0 1 -1.2 1.2h-3.6a1.2 1.2 0 0 1 -1.2 -1.2v-3.6a1.2 1.2 0 0 1 1.2 -1.2zM2.2 16h3.6a1.2 1.2 0 0 1 1.2 1.2v3.6a1.2 1.2 0 0 1 -1.2 1.2h-3.6a1.2 1.2 0 0 1 -1.2 -1.2v-3.6a1.2 1.2 0 0 1 1.2 -1.2zM11 4h11a1 1 0 0 1 1 1a1 1 0 0 1 -1 1h-11a1 1 0 0 1 -1 -1a1 1 0 0 1 1 -1zM11 11h11a1 1 0 0 1 1 1a1 1 0 0 1 -1 1h-11a1 1 0 0 1 -1 -1a1 1 0 0 1 1 -1zM11 18h7a1 1 0 0 1 1 1a1 1 0 0 1 -1 1h-7a1 1 0 0 1 -1 -1a1 1 0 0 1 1 -1z'

test('contributes.panels deep equal one panel with the logo squares icon', () => {
  assert.equal(manifest.contributes.panels.length, 1)
  const panel = manifest.contributes.panels[0]
  assert.deepEqual(panel.icon, { path: PANEL_ICON_PATH, mode: 'fill' })
  assert.match(panel.icon.path, /^M[0-9 .,MLHVZAmlhvza-]+$/, 'icon path is a valid SVG path data string allowing arcs')
  assert.equal(panel.id, 'initiatives')
  assert.equal(panel.title, 'Craftar Initiatives')
  assert.equal(panel.entry, 'src/panel.ts')
  assert.equal(panel.ui, 'html')
})

test('contributes.commands deep equal the one command', () => {
  assert.deepEqual(manifest.contributes.commands, [
    { id: 'craftar-initiatives.open', title: 'Craftar Initiatives: open the panel' }
  ])
})

test('contributes has no keybindings, statusBarItems, events, hooks, customEditors, newFiles', () => {
  assert.equal(manifest.contributes.keybindings, undefined)
  assert.equal(manifest.contributes.statusBarItems, undefined)
  assert.equal(manifest.contributes.events, undefined)
  assert.equal(manifest.contributes.hooks, undefined)
  assert.equal(manifest.contributes.customEditors, undefined)
  assert.equal(manifest.contributes.newFiles, undefined)
})

test('contributes keys are exactly panels, commands, settings', () => {
  const keys = Object.keys(manifest.contributes).sort()
  assert.deepEqual(keys, ['commands', 'panels', 'settings'])
})

test('contributes.settings deep equal the two settings', () => {
  assert.deepEqual(manifest.contributes.settings, [
    {
      key: 'orcaCli',
      title: 'Path to the orca CLI',
      description: 'Empty to find it automatically.',
      type: 'string',
      default: ''
    },
    {
      key: 'refreshSeconds',
      title: 'Refresh interval (seconds)',
      description: 'How often the panel reads the initiative files again while it is visible.',
      type: 'integer',
      default: 20,
      minimum: 10,
      maximum: 600
    }
  ])
})

test('description is at most 300 characters and contains backlog/, backlog and priority.md', () => {
  assert.ok(manifest.description.length <= 300, `description is ${manifest.description.length} characters, expected at most 300`)
  assert.ok(manifest.description.includes('backlog/'), 'description should contain "backlog/"')
  assert.ok(manifest.description.includes('backlog'), 'description should contain "backlog"')
  assert.ok(manifest.description.includes('priority.md'), 'description should contain "priority.md"')
})

test('no top level icon, cover, screenshots fields', () => {
  assert.equal(manifest.icon, undefined)
  assert.equal(manifest.cover, undefined)
  assert.equal(manifest.screenshots, undefined)
})
