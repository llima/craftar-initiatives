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
  assert.equal(manifest.version, '0.3.1')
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
  assert.equal(panel.id, 'initiatives')
  assert.equal(panel.title, 'Craftar Initiatives')
  assert.equal(panel.entry, 'src/panel.ts')
  assert.equal(panel.ui, 'html')
})

test('contributes.customEditors deep equal the screen: initiative.md by its name, never by default', () => {
  assert.deepEqual(manifest.contributes.customEditors, [
    { id: 'screen', title: 'Craftar Initiatives', filenames: ['initiative.md'], priority: 'option', entry: 'src/screen.ts', frame: 'isolated' }
  ])
})

test('contributes.commands deep equal the one command', () => {
  assert.deepEqual(manifest.contributes.commands, [
    { id: 'craftar-initiatives.open', title: 'Craftar Initiatives: open the panel' }
  ])
})

test('contributes has no keybindings, statusBarItems, events, hooks, newFiles', () => {
  assert.equal(manifest.contributes.keybindings, undefined)
  assert.equal(manifest.contributes.statusBarItems, undefined)
  assert.equal(manifest.contributes.events, undefined)
  assert.equal(manifest.contributes.hooks, undefined)
  assert.equal(manifest.contributes.newFiles, undefined)
})

test('contributes keys are exactly panels, commands, customEditors, settings', () => {
  const keys = Object.keys(manifest.contributes).sort()
  assert.deepEqual(keys, ['commands', 'customEditors', 'panels', 'settings'])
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
      description: 'How often the panel and the screen read the initiative files again while they are visible.',
      type: 'integer',
      default: 20,
      minimum: 10,
      maximum: 600
    }
  ])
})

const DESCRIPTION = "See an initiative's fronts, demands, plans, priority and backlog in a side panel and on a wide screen. Know before you install: on your press it may create a missing backlog/ folder, writes a new backlog item, and replaces priority.md."

test('description is the one agreed, with the screen and both writes', () => {
  assert.equal(manifest.description, DESCRIPTION)
})

test('description is at most 300 characters and contains backlog/, backlog and priority.md', () => {
  assert.ok(manifest.description.length <= 300, `description is ${manifest.description.length} characters, expected at most 300`)
  assert.ok(manifest.description.includes('backlog/'), 'description should contain "backlog/"')
  assert.ok(manifest.description.includes('backlog'), 'description should contain "backlog"')
  assert.ok(manifest.description.includes('priority.md'), 'description should contain "priority.md"')
})

test('manifest.icon is assets/icon.png, the PNG exists and is 256x256', () => {
  assert.equal(manifest.icon, 'assets/icon.png')

  // Read the PNG file and verify signature and dimensions
  const pngPath = join(ROOT, 'assets/icon.png')
  const pngData = readFileSync(pngPath)

  // PNG signature: 89 50 4E 47 0D 0A 1A 0A
  const pngSignature = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]
  for (let i = 0; i < 8; i++) {
    assert.equal(pngData[i], pngSignature[i], `PNG signature byte ${i} matches`)
  }

  assert.equal(pngData.subarray(12, 16).toString('latin1'), 'IHDR', 'first chunk is IHDR')
  assert.equal(pngData[24], 8, 'bit depth is 8')
  assert.equal(pngData[25], 6, 'colour type is 6 (RGBA)')

  // IHDR width at byte offset 16, height at byte offset 20 (big endian uint32)
  const width = pngData.readUInt32BE(16)
  const height = pngData.readUInt32BE(20)
  assert.equal(width, 256, 'PNG width is 256')
  assert.equal(height, 256, 'PNG height is 256')
})

test('assets/icon.svg exists and contains the logo colours', () => {
  const svgPath = join(ROOT, 'assets/icon.svg')
  const svgContent = readFileSync(svgPath, 'utf8')
  assert.ok(svgContent.includes('#E7ECF1'), 'SVG contains white colour #E7ECF1')
  assert.ok(svgContent.includes('#E9915A'), 'SVG contains orange colour #E9915A')
  assert.ok(svgContent.includes('#7FB4D6'), 'SVG contains blue colour #7FB4D6')

  // The shapes of the store icon are the shapes of the tab icon, in document order
  const logoFills = ['#E7ECF1', '#E9915A', '#7FB4D6', '#8A96A3']
  const ds: string[] = []
  for (const m of svgContent.matchAll(/<path\b[^>]*>/g)) {
    const fill = /\bfill="([^"]*)"/.exec(m[0])?.[1]
    const d = /\bd="([^"]*)"/.exec(m[0])?.[1]
    if (fill && d !== undefined && logoFills.includes(fill)) ds.push(d)
  }
  assert.equal(ds.length, 4, 'four logo coloured paths')
  assert.equal(ds.join(''), manifest.contributes.panels[0].icon.path)
})

test('the cover is a PNG of 3200x2000 within the 1024 KB Orca takes, with its alt text, on acme data', () => {
  assert.equal(manifest.cover?.path, 'assets/cover.png')
  assert.match(manifest.cover.alt, /made-up acme data/)
  assert.ok(manifest.cover.alt.length <= 160, `alt is ${manifest.cover.alt.length} characters, expected at most 160`)
  const png = readFileSync(join(ROOT, manifest.cover.path))
  assert.equal(png.subarray(1, 4).toString('latin1'), 'PNG')
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [3200, 2000])
  assert.ok(png.length <= 1024 * 1024, `the cover is ${png.length} bytes`)
})

test('four screenshots of 2560x1600, each there, with its alt text and caption, on acme data', () => {
  const shots = manifest.screenshots as { path: string; alt: string; caption: string }[]
  assert.deepEqual(shots.map((x) => x.path), ['1-board', '2-item', '3-priority-and-backlog', '4-panel'].map((n) => `assets/screenshots/${n}.png`))
  for (const { path, alt, caption } of shots) {
    const png = readFileSync(join(ROOT, path))
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [2560, 1600], path)
    assert.match(alt, /made-up acme data/, path)
    assert.ok(caption, path)
  }
})
