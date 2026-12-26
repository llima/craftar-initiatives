// Tests for src/folder.ts: reading initiative folders with the last good read cache.
import { after, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync, readFileSync, readdirSync, unlinkSync, symlinkSync, lstatSync, statSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { platform } from 'node:os'
import { tempDir, removeTempDirs } from '../test-support/tmp'
import {
  readFolder,
  readRoot,
  type Cache,
  type Folder,
  type Initiative,
  type Front,
  type Demand,
  type Plan,
  type Backlog,
  type Priority,
  type Unreadable,
} from './folder'

after(removeTempDirs)

// Helper: build the acme initiative structure
function writeAcmeInitiative(root: string): string {
  const initDir = join(root, 'docs/initiatives/2026-12-21-acme-billing')
  mkdirSync(initDir, { recursive: true })
  mkdirSync(join(initDir, 'fronts'))
  mkdirSync(join(initDir, 'demands'))
  mkdirSync(join(initDir, 'plans'))
  mkdirSync(join(initDir, 'backlog'))

  // initiative.md
  writeFileSync(
    join(initDir, 'initiative.md'),
    `---
schema: 1
kind: initiative
title: The initiative of 21 December
date: 2026-12-21
state: open
run: 2026-12-21-acme-billing
---
Initiative body text.
`
  )

  // fronts/1-module-a.md
  writeFileSync(
    join(initDir, 'fronts/1-module-a.md'),
    `---
kind: front
title: Module A
state: running
work: ["projects/acme-api feat/login-form"]
---
Front A body.
`
  )

  // fronts/2-module-b.md
  writeFileSync(
    join(initDir, 'fronts/2-module-b.md'),
    `---
kind: front
title: Module B
state: queued
---
Front B body.
`
  )

  // demands/1-invoice-export.md
  writeFileSync(
    join(initDir, 'demands/1-invoice-export.md'),
    `---
kind: demand
title: Invoice Export
front: 1-module-a
state: done
proof: https://github.com/acme/acme-api/pull/1
---
Demand 1 body.
`
  )

  // demands/2-login-form.md
  writeFileSync(
    join(initDir, 'demands/2-login-form.md'),
    `---
kind: demand
title: Login Form
front: 1-module-a
state: running
---
Demand 2 body.
`
  )

  // demands/3-report.md
  writeFileSync(
    join(initDir, 'demands/3-report.md'),
    `---
kind: demand
title: Report
front: 2-module-b
state: queued
---
Demand 3 body.
`
  )

  // plans/2-login-form-1.md
  writeFileSync(
    join(initDir, 'plans/2-login-form-1.md'),
    `---
kind: plan
title: Login Form Plan
demand: 2-login-form
state: running
---
Plan body.
`
  )

  // backlog/20261221090100-a3f9c2.md
  writeFileSync(
    join(initDir, 'backlog/20261221090100-a3f9c2.md'),
    `---
schema: 1
kind: backlog
state: new
source: plugin
created: 2026-12-21T09:01:00Z
link: https://acme.example/x
---
Backlog body.
`
  )

  // priority.md
  writeFileSync(
    join(initDir, 'priority.md'),
    `---
schema: 1
kind: priority
updated: 2026-12-21T09:00:00Z
by: plugin
---
- demands/3-report
- backlog/20261221090100-a3f9c2
- demands/3-report
not a ref
`
  )

  return initDir
}

// Test 1: readRoot returns one folder with all entities
describe('folder: readRoot returns one folder with all entities', () => {
  it('returns ok folder with correct initiative, fronts, demands, plans, backlog, priority', () => {
    const root = tempDir()
    const initDir = writeAcmeInitiative(root)
    const cache: Cache = new Map()

    const folders = readRoot(root, cache)
    assert.equal(folders.length, 1)

    const folder = folders[0]
    assert.equal(folder.ok, true)
    if (!folder.ok) return

    assert.equal(folder.id, '2026-12-21-acme-billing')
    assert.equal(folder.dir, initDir)
    assert.deepEqual(folder.unreadable, [])

    // Initiative
    assert.equal(folder.initiative.id, '2026-12-21-acme-billing')
    assert.equal(folder.initiative.schema, 1)
    assert.equal(folder.initiative.title, 'The initiative of 21 December')
    assert.equal(folder.initiative.date, '2026-12-21')
    assert.equal(folder.initiative.state, 'open')
    assert.equal(folder.initiative.run, '2026-12-21-acme-billing')
    assert.equal(folder.initiative.stale, false)
    assert.equal(folder.initiative.readOnly, false)
    assert.equal(folder.initiative.body, 'Initiative body text.\n')

    // Fronts (sorted by id)
    assert.equal(folder.fronts.length, 2)
    assert.equal(folder.fronts[0].id, '1-module-a')
    assert.equal(folder.fronts[0].title, 'Module A')
    assert.equal(folder.fronts[0].state, 'running')
    assert.deepEqual(folder.fronts[0].work, ['projects/acme-api feat/login-form'])
    assert.equal(folder.fronts[0].stale, false)
    assert.equal(folder.fronts[1].id, '2-module-b')
    assert.equal(folder.fronts[1].title, 'Module B')
    assert.equal(folder.fronts[1].state, 'queued')
    assert.deepEqual(folder.fronts[1].work, [])

    // Demands (sorted by id)
    assert.equal(folder.demands.length, 3)
    assert.equal(folder.demands[0].id, '1-invoice-export')
    assert.equal(folder.demands[0].title, 'Invoice Export')
    assert.equal(folder.demands[0].front, '1-module-a')
    assert.equal(folder.demands[0].state, 'done')
    assert.equal(folder.demands[0].proof, 'https://github.com/acme/acme-api/pull/1')
    assert.equal(folder.demands[1].id, '2-login-form')
    assert.equal(folder.demands[1].state, 'running')
    assert.equal(folder.demands[1].proof, undefined)
    assert.equal(folder.demands[2].id, '3-report')
    assert.equal(folder.demands[2].state, 'queued')

    // Plans
    assert.equal(folder.plans.length, 1)
    assert.equal(folder.plans[0].id, '2-login-form-1')
    assert.equal(folder.plans[0].title, 'Login Form Plan')
    assert.equal(folder.plans[0].demand, '2-login-form')
    assert.equal(folder.plans[0].state, 'running')

    // Backlog
    assert.equal(folder.backlog.length, 1)
    assert.equal(folder.backlog[0].id, '20261221090100-a3f9c2')
    assert.equal(folder.backlog[0].state, 'new')
    assert.equal(folder.backlog[0].source, 'plugin')
    assert.equal(folder.backlog[0].created, '2026-12-21T09:01:00Z')
    assert.equal(folder.backlog[0].link, 'https://acme.example/x')
    assert.equal(folder.backlog[0].schema, 1)

    // Priority (duplicates dropped, first wins)
    assert.deepEqual(folder.priority.refs, [
      { folder: 'demands', id: '3-report' },
      { folder: 'backlog', id: '20261221090100-a3f9c2' },
    ])
    const expectedPriorityText = `---
schema: 1
kind: priority
updated: 2026-12-21T09:00:00Z
by: plugin
---
- demands/3-report
- backlog/20261221090100-a3f9c2
- demands/3-report
not a ref
`
    assert.equal(folder.priority.text, expectedPriorityText)
    assert.equal(folder.priority.writable, true)
    assert.equal(folder.priority.updated, '2026-12-21T09:00:00Z')
    assert.equal(folder.priority.by, 'plugin')
    assert.equal(folder.priority.stale, false)
  })
})

// Test 2: Required keys missing
describe('folder: required keys missing', () => {
  it('initiative.md missing each required key', () => {
    const requiredKeys = ['schema', 'kind', 'title', 'date', 'state']
    for (const key of requiredKeys) {
      const root = tempDir()
      const initDir = join(root, 'docs/initiatives/2026-12-21-acme-billing')
      mkdirSync(initDir, { recursive: true })

      const lines = [
        '---',
        'schema: 1',
        'kind: initiative',
        'title: Test',
        'date: 2026-12-21',
        'state: open',
        '---',
      ]
      const filtered = lines.filter((line) => !line.startsWith(`${key}:`))
      writeFileSync(join(initDir, 'initiative.md'), filtered.join('\n'))

      const cache: Cache = new Map()
      const folder = readFolder(initDir, cache)
      assert.equal(folder.ok, false, `expected ok:false when missing ${key}`)
      assert.equal(folder.unreadable.length, 1)
      assert.equal(folder.unreadable[0].file, 'initiative.md')
      assert.equal(folder.unreadable[0].reason, `missing ${key}`)
    }
  })

  it('front missing each required key', () => {
    const requiredKeys = ['kind', 'title', 'state']
    for (const key of requiredKeys) {
      const root = tempDir()
      const initDir = writeAcmeInitiative(root)

      const lines = ['---', 'kind: front', 'title: Test', 'state: queued', '---']
      const filtered = lines.filter((line) => !line.startsWith(`${key}:`))
      writeFileSync(join(initDir, 'fronts/3-test.md'), filtered.join('\n'))

      const cache: Cache = new Map()
      const folder = readFolder(initDir, cache)
      assert.equal(folder.ok, true)
      if (!folder.ok) continue
      const unreadable = folder.unreadable.find((u) => u.file === 'fronts/3-test.md')
      assert.ok(unreadable, `expected unreadable for fronts/3-test.md when missing ${key}`)
      assert.equal(unreadable.reason, `missing ${key}`)
    }
  })

  it('demand missing each required key', () => {
    const requiredKeys = ['kind', 'title', 'front', 'state']
    for (const key of requiredKeys) {
      const root = tempDir()
      const initDir = writeAcmeInitiative(root)

      const lines = ['---', 'kind: demand', 'title: Test', 'front: 1-module-a', 'state: queued', '---']
      const filtered = lines.filter((line) => !line.startsWith(`${key}:`))
      writeFileSync(join(initDir, 'demands/4-test.md'), filtered.join('\n'))

      const cache: Cache = new Map()
      const folder = readFolder(initDir, cache)
      assert.equal(folder.ok, true)
      if (!folder.ok) continue
      const unreadable = folder.unreadable.find((u) => u.file === 'demands/4-test.md')
      assert.ok(unreadable, `expected unreadable for demands/4-test.md when missing ${key}`)
      assert.equal(unreadable.reason, `missing ${key}`)
    }
  })

  it('demand done without proof', () => {
    const root = tempDir()
    const initDir = writeAcmeInitiative(root)

    writeFileSync(
      join(initDir, 'demands/4-test.md'),
      `---
kind: demand
title: Test
front: 1-module-a
state: done
---
`
    )

    const cache: Cache = new Map()
    const folder = readFolder(initDir, cache)
    assert.equal(folder.ok, true)
    if (!folder.ok) return
    const unreadable = folder.unreadable.find((u) => u.file === 'demands/4-test.md')
    assert.ok(unreadable)
    assert.equal(unreadable.reason, 'missing proof')
  })

  it('plan dropped without proof', () => {
    const root = tempDir()
    const initDir = writeAcmeInitiative(root)

    writeFileSync(
      join(initDir, 'plans/3-test.md'),
      `---
kind: plan
title: Test
demand: 2-login-form
state: dropped
---
`
    )

    const cache: Cache = new Map()
    const folder = readFolder(initDir, cache)
    assert.equal(folder.ok, true)
    if (!folder.ok) return
    const unreadable = folder.unreadable.find((u) => u.file === 'plans/3-test.md')
    assert.ok(unreadable)
    assert.equal(unreadable.reason, 'missing proof')
  })

  it('backlog missing each required key', () => {
    const requiredKeys = ['schema', 'kind', 'state', 'source', 'created']
    for (const key of requiredKeys) {
      const root = tempDir()
      const initDir = writeAcmeInitiative(root)

      const lines = [
        '---',
        'schema: 1',
        'kind: backlog',
        'state: new',
        'source: plugin',
        'created: 2026-12-21T10:00:00Z',
        '---',
      ]
      const filtered = lines.filter((line) => !line.startsWith(`${key}:`))
      writeFileSync(join(initDir, 'backlog/20261221100000-test.md'), filtered.join('\n'))

      const cache: Cache = new Map()
      const folder = readFolder(initDir, cache)
      assert.equal(folder.ok, true)
      if (!folder.ok) continue
      const unreadable = folder.unreadable.find((u) => u.file === 'backlog/20261221100000-test.md')
      assert.ok(unreadable, `expected unreadable for backlog when missing ${key}`)
      assert.equal(unreadable.reason, `missing ${key}`)
    }
  })

  it('priority.md missing each required key', () => {
    const requiredKeys = ['schema', 'kind', 'updated', 'by']
    for (const key of requiredKeys) {
      const root = tempDir()
      const initDir = writeAcmeInitiative(root)

      const lines = [
        '---',
        'schema: 1',
        'kind: priority',
        'updated: 2026-12-21T09:00:00Z',
        'by: plugin',
        '---',
      ]
      const filtered = lines.filter((line) => !line.startsWith(`${key}:`))
      writeFileSync(join(initDir, 'priority.md'), filtered.join('\n'))

      const cache: Cache = new Map()
      const folder = readFolder(initDir, cache)
      assert.equal(folder.ok, true)
      if (!folder.ok) continue
      const unreadable = folder.unreadable.find((u) => u.file === 'priority.md')
      assert.ok(unreadable, `expected unreadable for priority.md when missing ${key}`)
      assert.equal(unreadable.reason, `missing ${key}`)
    }
  })
})

// Test 3: bad state and wrong kind
describe('folder: bad state and wrong kind', () => {
  it('front with state: started gives bad state started', () => {
    const root = tempDir()
    const initDir = writeAcmeInitiative(root)

    writeFileSync(
      join(initDir, 'fronts/3-test.md'),
      `---
kind: front
title: Test
state: started
---
`
    )

    const cache: Cache = new Map()
    const folder = readFolder(initDir, cache)
    assert.equal(folder.ok, true)
    if (!folder.ok) return
    const unreadable = folder.unreadable.find((u) => u.file === 'fronts/3-test.md')
    assert.ok(unreadable)
    assert.equal(unreadable.reason, 'bad state started')
  })

  it('kind: demand in fronts/ gives kind is not front', () => {
    const root = tempDir()
    const initDir = writeAcmeInitiative(root)

    writeFileSync(
      join(initDir, 'fronts/3-test.md'),
      `---
kind: demand
title: Test
front: 1-module-a
state: queued
---
`
    )

    const cache: Cache = new Map()
    const folder = readFolder(initDir, cache)
    assert.equal(folder.ok, true)
    if (!folder.ok) return
    const unreadable = folder.unreadable.find((u) => u.file === 'fronts/3-test.md')
    assert.ok(unreadable)
    assert.equal(unreadable.reason, 'kind is not front')
  })
})

// Test 4: bad schema
describe('folder: schema validation', () => {
  it('schema: 1.0 on initiative.md gives ok: false with bad schema', () => {
    const root = tempDir()
    const initDir = join(root, 'docs/initiatives/2026-12-21-acme-billing')
    mkdirSync(initDir, { recursive: true })

    writeFileSync(
      join(initDir, 'initiative.md'),
      `---
schema: 1.0
kind: initiative
title: Test
date: 2026-12-21
state: open
---
`
    )

    const cache: Cache = new Map()
    const folder = readFolder(initDir, cache)
    assert.equal(folder.ok, false)
    assert.equal(folder.unreadable.length, 1)
    assert.equal(folder.unreadable[0].file, 'initiative.md')
    assert.equal(folder.unreadable[0].reason, 'bad schema')
  })

  it('schema: 2 on initiative.md gives ok: true with readOnly newer schema', () => {
    const root = tempDir()
    const initDir = join(root, 'docs/initiatives/2026-12-21-acme-billing')
    mkdirSync(initDir, { recursive: true })

    writeFileSync(
      join(initDir, 'initiative.md'),
      `---
schema: 2
kind: initiative
title: Test
date: 2026-12-21
state: open
---
`
    )

    const cache: Cache = new Map()
    const folder = readFolder(initDir, cache)
    assert.equal(folder.ok, true)
    if (!folder.ok) return
    assert.equal(folder.initiative.readOnly, 'newer schema')
    assert.equal(folder.initiative.schema, 2)
  })
})

// Test 5: optional keys of wrong type are ignored
describe('folder: optional keys of wrong type ignored', () => {
  it('demand link: ftp://acme.example gives link undefined', () => {
    const root = tempDir()
    const initDir = writeAcmeInitiative(root)

    writeFileSync(
      join(initDir, 'demands/4-test.md'),
      `---
kind: demand
title: Test
front: 1-module-a
state: queued
link: ftp://acme.example
---
`
    )

    const cache: Cache = new Map()
    const folder = readFolder(initDir, cache)
    assert.equal(folder.ok, true)
    if (!folder.ok) return
    const demand = folder.demands.find((d) => d.id === '4-test')
    assert.ok(demand)
    assert.equal(demand.link, undefined)
  })

  it('front work: plain gives work []', () => {
    const root = tempDir()
    const initDir = writeAcmeInitiative(root)

    writeFileSync(
      join(initDir, 'fronts/3-test.md'),
      `---
kind: front
title: Test
state: queued
work: plain
---
`
    )

    const cache: Cache = new Map()
    const folder = readFolder(initDir, cache)
    assert.equal(folder.ok, true)
    if (!folder.ok) return
    const front = folder.fronts.find((f) => f.id === '3-test')
    assert.ok(front)
    assert.deepEqual(front.work, [])
  })

  it('backlog title of 121 characters gives title undefined', () => {
    const root = tempDir()
    const initDir = writeAcmeInitiative(root)
    const longTitle = 'a'.repeat(121)

    writeFileSync(
      join(initDir, 'backlog/20261221100000-test.md'),
      `---
schema: 1
kind: backlog
state: new
source: plugin
created: 2026-12-21T10:00:00Z
title: ${longTitle}
---
`
    )

    const cache: Cache = new Map()
    const folder = readFolder(initDir, cache)
    assert.equal(folder.ok, true)
    if (!folder.ok) return
    const backlog = folder.backlog.find((b) => b.id === '20261221100000-test')
    assert.ok(backlog)
    assert.equal(backlog.title, undefined)
  })
})

// Test 6: ignored files and bad ids
describe('folder: ignored files and bad ids', () => {
  it('files starting with . or not .md are ignored', () => {
    const root = tempDir()
    const initDir = writeAcmeInitiative(root)

    // Create ignored files
    writeFileSync(join(initDir, '.backlog-x.tmp'), 'ignored')
    writeFileSync(join(initDir, 'fronts/.hidden.md'), '---\nkind: front\ntitle: H\nstate: queued\n---\n')
    writeFileSync(join(initDir, 'fronts/notes.txt'), 'notes')

    const cache: Cache = new Map()
    const folder = readFolder(initDir, cache)
    assert.equal(folder.ok, true)
    if (!folder.ok) return
    // Should have exactly 2 fronts from writeAcmeInitiative
    assert.equal(folder.fronts.length, 2)
    // No unreadable for the ignored files
    const ignored = folder.unreadable.filter(
      (u) => u.file === '.backlog-x.tmp' || u.file === 'fronts/.hidden.md' || u.file === 'fronts/notes.txt'
    )
    assert.equal(ignored.length, 0)
  })

  it('fronts/Bad_Id.md gives unreadable bad id', () => {
    const root = tempDir()
    const initDir = writeAcmeInitiative(root)

    writeFileSync(
      join(initDir, 'fronts/Bad_Id.md'),
      `---
kind: front
title: Bad
state: queued
---
`
    )

    const cache: Cache = new Map()
    const folder = readFolder(initDir, cache)
    assert.equal(folder.ok, true)
    if (!folder.ok) return
    const unreadable = folder.unreadable.find((u) => u.file === 'fronts/Bad_Id.md')
    assert.ok(unreadable)
    assert.equal(unreadable.reason, 'bad id')
  })
})

// Test 7: symlinks (skip on Windows)
describe('folder: symlinks', { skip: platform() === 'win32' }, () => {
  it('fronts/3-link.md as symlink gives not a plain file', () => {
    const root = tempDir()
    const initDir = writeAcmeInitiative(root)

    // Create a valid front file and symlink to it
    const targetPath = join(initDir, 'fronts/1-module-a.md')
    const linkPath = join(initDir, 'fronts/3-link.md')
    symlinkSync(targetPath, linkPath)

    const cache: Cache = new Map()
    const folder = readFolder(initDir, cache)
    assert.equal(folder.ok, true)
    if (!folder.ok) return
    const unreadable = folder.unreadable.find((u) => u.file === 'fronts/3-link.md')
    assert.ok(unreadable)
    assert.equal(unreadable.reason, 'not a plain file')
    // The target should still be read normally
    const front = folder.fronts.find((f) => f.id === '1-module-a')
    assert.ok(front)
  })

  it('demands as symlink to folder gives no demands', () => {
    const root = tempDir()
    const initDir = join(root, 'docs/initiatives/2026-12-21-acme-billing')
    mkdirSync(initDir, { recursive: true })

    writeFileSync(
      join(initDir, 'initiative.md'),
      `---
schema: 1
kind: initiative
title: Test
date: 2026-12-21
state: open
---
`
    )

    // Create a real folder with demands elsewhere
    const realDemandsDir = join(root, 'real-demands')
    mkdirSync(realDemandsDir)
    writeFileSync(
      join(realDemandsDir, '1-test.md'),
      `---
kind: demand
title: Test
front: x
state: queued
---
`
    )

    // Symlink demands to it
    symlinkSync(realDemandsDir, join(initDir, 'demands'))

    const cache: Cache = new Map()
    const folder = readFolder(initDir, cache)
    assert.equal(folder.ok, true)
    if (!folder.ok) return
    assert.equal(folder.demands.length, 0)
  })

  it('docs/initiatives as symlink gives readRoot []', () => {
    const root = tempDir()
    const realInitiatives = join(root, 'real-initiatives')
    mkdirSync(join(realInitiatives, '2026-12-21-acme-billing'), { recursive: true })
    writeFileSync(
      join(realInitiatives, '2026-12-21-acme-billing/initiative.md'),
      `---
schema: 1
kind: initiative
title: Test
date: 2026-12-21
state: open
---
`
    )

    // Create docs and symlink initiatives
    mkdirSync(join(root, 'docs'))
    symlinkSync(realInitiatives, join(root, 'docs/initiatives'))

    const cache: Cache = new Map()
    const folders = readRoot(root, cache)
    assert.equal(folders.length, 0)
  })

  it('initiative folder as symlink is skipped', () => {
    const root = tempDir()
    mkdirSync(join(root, 'docs/initiatives'), { recursive: true })

    // Create a real initiative folder elsewhere
    const realInit = join(root, 'real-init')
    mkdirSync(realInit)
    writeFileSync(
      join(realInit, 'initiative.md'),
      `---
schema: 1
kind: initiative
title: Test
date: 2026-12-21
state: open
---
`
    )

    // Symlink it
    symlinkSync(realInit, join(root, 'docs/initiatives/2026-12-21-acme-billing'))

    const cache: Cache = new Map()
    const folders = readRoot(root, cache)
    assert.equal(folders.length, 0)
  })
})

// Test 8: file size limit
describe('folder: file size limit', () => {
  it('front file over MAX_BYTES gives too large', () => {
    const root = tempDir()
    const initDir = writeAcmeInitiative(root)

    // Create a file of 262145 bytes (MAX_BYTES + 1)
    const content = `---
kind: front
title: Big
state: queued
---
${'x'.repeat(262145 - 40)}
`
    writeFileSync(join(initDir, 'fronts/3-big.md'), content)

    const cache: Cache = new Map()
    const folder = readFolder(initDir, cache)
    assert.equal(folder.ok, true)
    if (!folder.ok) return
    const unreadable = folder.unreadable.find((u) => u.file === 'fronts/3-big.md')
    assert.ok(unreadable)
    assert.equal(unreadable.reason, 'too large')
  })
})

// Test 9: last good read cache
describe('folder: last good read cache', () => {
  it('stale entity from cache when file becomes invalid', () => {
    const root = tempDir()
    const initDir = writeAcmeInitiative(root)
    const cache: Cache = new Map()

    // First read (good)
    const folder1 = readFolder(initDir, cache)
    assert.equal(folder1.ok, true)
    if (!folder1.ok) return
    const front1 = folder1.fronts.find((f) => f.id === '1-module-a')
    assert.ok(front1)
    assert.equal(front1.title, 'Module A')
    assert.equal(front1.stale, false)

    // Overwrite with invalid content (half written)
    writeFileSync(join(initDir, 'fronts/1-module-a.md'), '---\nkind: front\n')

    // Second read (should return cached with stale: true)
    const folder2 = readFolder(initDir, cache)
    assert.equal(folder2.ok, true)
    if (!folder2.ok) return
    const front2 = folder2.fronts.find((f) => f.id === '1-module-a')
    assert.ok(front2)
    assert.equal(front2.title, 'Module A')
    assert.equal(front2.stale, true)

    // Write valid content with new title
    writeFileSync(
      join(initDir, 'fronts/1-module-a.md'),
      `---
kind: front
title: Module A2
state: running
---
`
    )

    // Third read (should return new content, stale: false)
    const folder3 = readFolder(initDir, cache)
    assert.equal(folder3.ok, true)
    if (!folder3.ok) return
    const front3 = folder3.fronts.find((f) => f.id === '1-module-a')
    assert.ok(front3)
    assert.equal(front3.title, 'Module A2')
    assert.equal(front3.stale, false)
  })

  it('file never read well gives Unreadable, not stale entity', () => {
    const root = tempDir()
    const initDir = writeAcmeInitiative(root)
    const cache: Cache = new Map()

    // Add invalid file from start
    writeFileSync(join(initDir, 'fronts/3-bad.md'), '---\nkind: front\n')

    const folder = readFolder(initDir, cache)
    assert.equal(folder.ok, true)
    if (!folder.ok) return
    const front = folder.fronts.find((f) => f.id === '3-bad')
    assert.equal(front, undefined)
    const unreadable = folder.unreadable.find((u) => u.file === 'fronts/3-bad.md')
    assert.ok(unreadable)
  })

  it('deleted file is removed from cache', () => {
    const root = tempDir()
    const initDir = writeAcmeInitiative(root)
    const cache: Cache = new Map()

    // First read
    readFolder(initDir, cache)
    const frontPath = join(initDir, 'fronts/1-module-a.md')
    assert.ok(cache.has(frontPath))

    // Delete the file
    unlinkSync(frontPath)

    // Second read
    const folder = readFolder(initDir, cache)
    assert.equal(folder.ok, true)
    if (!folder.ok) return
    assert.ok(!cache.has(frontPath))
    const front = folder.fronts.find((f) => f.id === '1-module-a')
    assert.equal(front, undefined)
  })
})

// Test 10: folder name matching and sorting
describe('folder: folder name matching and sorting', () => {
  it('invalid folder names are ignored', () => {
    const root = tempDir()
    mkdirSync(join(root, 'docs/initiatives'), { recursive: true })

    // Invalid names
    mkdirSync(join(root, 'docs/initiatives/notes'))
    writeFileSync(join(root, 'docs/initiatives/notes/initiative.md'), '---\nschema: 1\nkind: initiative\ntitle: T\ndate: 2026-12-21\nstate: open\n---\n')

    mkdirSync(join(root, 'docs/initiatives/2026-12-21-Bad'))
    writeFileSync(join(root, 'docs/initiatives/2026-12-21-Bad/initiative.md'), '---\nschema: 1\nkind: initiative\ntitle: T\ndate: 2026-12-21\nstate: open\n---\n')

    // Valid name
    mkdirSync(join(root, 'docs/initiatives/2026-12-21-acme-billing'))
    writeFileSync(join(root, 'docs/initiatives/2026-12-21-acme-billing/initiative.md'), '---\nschema: 1\nkind: initiative\ntitle: T\ndate: 2026-12-21\nstate: open\n---\n')

    const cache: Cache = new Map()
    const folders = readRoot(root, cache)
    assert.equal(folders.length, 1)
    assert.equal(folders[0].id, '2026-12-21-acme-billing')
  })

  it('folders sorted newest first', () => {
    const root = tempDir()
    mkdirSync(join(root, 'docs/initiatives'), { recursive: true })

    // Create two valid folders
    mkdirSync(join(root, 'docs/initiatives/2026-12-21-acme-billing'))
    writeFileSync(join(root, 'docs/initiatives/2026-12-21-acme-billing/initiative.md'), '---\nschema: 1\nkind: initiative\ntitle: Older\ndate: 2026-12-21\nstate: open\n---\n')

    mkdirSync(join(root, 'docs/initiatives/2026-12-22-b'))
    writeFileSync(join(root, 'docs/initiatives/2026-12-22-b/initiative.md'), '---\nschema: 1\nkind: initiative\ntitle: Newer\ndate: 2026-12-22\nstate: open\n---\n')

    const cache: Cache = new Map()
    const folders = readRoot(root, cache)
    assert.equal(folders.length, 2)
    assert.equal(folders[0].id, '2026-12-22-b')
    assert.equal(folders[1].id, '2026-12-21-acme-billing')
  })
})

// Test 11: priority.md missing and schema 2
describe('folder: priority.md edge cases', () => {
  it('missing priority.md gives default priority', () => {
    const root = tempDir()
    const initDir = join(root, 'docs/initiatives/2026-12-21-acme-billing')
    mkdirSync(initDir, { recursive: true })

    writeFileSync(
      join(initDir, 'initiative.md'),
      `---
schema: 1
kind: initiative
title: Test
date: 2026-12-21
state: open
---
`
    )

    const cache: Cache = new Map()
    const folder = readFolder(initDir, cache)
    assert.equal(folder.ok, true)
    if (!folder.ok) return
    assert.deepEqual(folder.priority.refs, [])
    assert.equal(folder.priority.text, null)
    assert.equal(folder.priority.writable, true)
    assert.equal(folder.priority.stale, false)
  })

  it('backlog with schema: 2 is still read', () => {
    const root = tempDir()
    const initDir = writeAcmeInitiative(root)

    writeFileSync(
      join(initDir, 'backlog/20261221100000-test.md'),
      `---
schema: 2
kind: backlog
state: new
source: plugin
created: 2026-12-21T10:00:00Z
---
`
    )

    const cache: Cache = new Map()
    const folder = readFolder(initDir, cache)
    assert.equal(folder.ok, true)
    if (!folder.ok) return
    const backlog = folder.backlog.find((b) => b.id === '20261221100000-test')
    assert.ok(backlog)
    assert.equal(backlog.schema, 2)
  })

  it('priority.md with schema: 2 gives writable: false', () => {
    const root = tempDir()
    const initDir = writeAcmeInitiative(root)

    writeFileSync(
      join(initDir, 'priority.md'),
      `---
schema: 2
kind: priority
updated: 2026-12-21T09:00:00Z
by: plugin
---
- demands/1-invoice-export
`
    )

    const cache: Cache = new Map()
    const folder = readFolder(initDir, cache)
    assert.equal(folder.ok, true)
    if (!folder.ok) return
    assert.equal(folder.priority.writable, false)
    assert.deepEqual(folder.priority.refs, [{ folder: 'demands', id: '1-invoice-export' }])
  })

  it('a backlog item with schema: 0 is unreadable with bad schema', () => {
    const root = tempDir()
    const initDir = writeAcmeInitiative(root)
    writeFileSync(
      join(initDir, 'backlog/20261221100000-zero00.md'),
      '---\nschema: 0\nkind: backlog\nstate: new\nsource: plugin\ncreated: 2026-12-21T10:00:00Z\n---\nZero.\n'
    )
    const folder = readFolder(initDir, new Map())
    assert.equal(folder.ok, true)
    if (!folder.ok) return
    assert.equal(folder.backlog.some((b) => b.id === '20261221100000-zero00'), false)
    assert.ok(folder.unreadable.some((u) => u.file === 'backlog/20261221100000-zero00.md' && u.reason === 'bad schema'))
  })

  it('priority.md with schema: 0 is unreadable with bad schema and not writable', () => {
    const root = tempDir()
    const initDir = writeAcmeInitiative(root)
    writeFileSync(
      join(initDir, 'priority.md'),
      '---\nschema: 0\nkind: priority\nupdated: 2026-12-21T09:00:00Z\nby: plugin\n---\n- demands/1-invoice-export\n'
    )
    const folder = readFolder(initDir, new Map())
    assert.equal(folder.ok, true)
    if (!folder.ok) return
    assert.equal(folder.priority.writable, false)
    assert.ok(folder.unreadable.some((u) => u.file === 'priority.md' && u.reason === 'bad schema'))
  })
})

// Test 12: nothing is written
describe('folder: nothing is written', () => {
  it('files remain unchanged after all reads', () => {
    const root = tempDir()
    const initDir = writeAcmeInitiative(root)

    // Take snapshot of all files
    const snapshot = new Map<string, string>()
    function collectFiles(dir: string): void {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name)
        if (entry.isDirectory()) {
          collectFiles(path)
        } else if (entry.isFile()) {
          snapshot.set(path, readFileSync(path, 'utf8'))
        }
      }
    }
    collectFiles(initDir)

    // Perform multiple reads with various operations
    const cache: Cache = new Map()
    readFolder(initDir, cache)
    readRoot(root, cache)
    readFolder(initDir, cache)

    // Compare files (do not call collectFiles again: snapshot was taken before reads)
    const currentFiles = new Map<string, string>()
    function collectCurrent(dir: string): void {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name)
        if (entry.isDirectory()) {
          collectCurrent(path)
        } else if (entry.isFile()) {
          currentFiles.set(path, readFileSync(path, 'utf8'))
        }
      }
    }
    collectCurrent(initDir)

    // Same files
    assert.deepEqual([...snapshot.keys()].sort(), [...currentFiles.keys()].sort())
    // Same content
    for (const [path, content] of snapshot) {
      assert.equal(currentFiles.get(path), content, `content changed: ${path}`)
    }
  })
})

describe('the README example of an initiative folder', () => {
  it('is read whole, with one front, one demand and one plan, and nothing unreadable', () => {
    const readme = readFileSync(join(import.meta.dirname, '..', 'README.md'), 'utf8')
    const examples = [...readme.matchAll(/^`(docs\/initiatives\/[^`]+)`:\n\n```[a-z]*\n([\s\S]*?)^```$/gm)]
    const root = tempDir()
    for (const [, path, text] of examples) {
      mkdirSync(dirname(join(root, path)), { recursive: true })
      writeFileSync(join(root, path), text)
    }
    const folders = readRoot(root, new Map())
    assert.equal(folders.length, 1, 'one initiative')
    const folder = folders[0]
    assert.ok(folder.ok, JSON.stringify(folder.unreadable))
    assert.deepEqual(folder.unreadable, [])
    const { fronts, demands, plans } = folder
    assert.deepEqual([fronts.length, demands.length, plans.length], [1, 1, 1])
    assert.equal(demands[0].front, fronts[0].id)
    assert.equal(plans[0].demand, demands[0].id)
    assert.ok(fronts[0].work.length > 0, 'the example shows the form that marks a worktree')
  })
})

describe('the keys of a wait and of a delivery', () => {
  /** A folder with one front, one demand and one plan, each with these lines added to its keys. */
  function read(lines: string) {
    const dir = join(tempDir(), 'docs/initiatives/2026-12-21-acme-billing')
    const file = (path: string, keys: string) => {
      mkdirSync(dirname(join(dir, path)), { recursive: true })
      writeFileSync(join(dir, path), `---\n${keys}\n---\n`)
    }
    file('initiative.md', 'schema: 1\nkind: initiative\ntitle: Acme\ndate: 2026-12-21\nstate: open')
    file('fronts/1-api.md', `kind: front\ntitle: API\nstate: waiting\n${lines}`)
    file('demands/1-login.md', `kind: demand\ntitle: Login\nfront: 1-api\nstate: running\n${lines}`)
    file('plans/1-login-1.md', `kind: plan\ntitle: Form\ndemand: 1-login\nstate: draft\n${lines}`)
    const folder = readFolder(dir, new Map())
    assert.ok(folder.ok)
    assert.deepEqual(folder.unreadable, [])
    return [folder.fronts[0], folder.demands[0], folder.plans[0]].map((x) => {
      const { waitsOn, waitsSince, delivered } = x as { waitsOn?: string; waitsSince?: string; delivered?: string }
      const own = ['waitsOn', 'waitsSince', 'delivered'].filter((k) => k in x)
      return { own, waitsOn, waitsSince, delivered }
    })
  }
  const none = { own: [], waitsOn: undefined, waitsSince: undefined, delivered: undefined }

  it('are kept in a front, a demand and a plan, delivered in the last two only', () => {
    const wait = { waitsOn: 'user', waitsSince: '2026-12-26T17:20:00Z' }
    const both = { own: ['waitsOn', 'waitsSince', 'delivered'], ...wait, delivered: 'https://github.com/acme/acme-api/pull/12' }
    assert.deepEqual(
      read('waits-on: user\nwaits-since: 2026-12-26T17:20:00Z\ndelivered: https://github.com/acme/acme-api/pull/12'),
      [{ own: ['waitsOn', 'waitsSince'], ...wait, delivered: undefined }, both, both])
  })

  it('are absent, not empty, in a file that has none', () => assert.deepEqual(read(''), [none, none, none]))

  it('a value of another shape is left out and makes no file unreadable', () => {
    assert.deepEqual(read('waits-on: ["user"]\nwaits-since: 2026-12-26T17:20:00Z\ndelivered: ["x"]'), [none, none, none])
    assert.deepEqual(read('waits-on: "  "\ndelivered:'), [none, none, none])
    assert.deepEqual(read('waits-since: 2026-12-26T17:20:00Z'), [none, none, none], 'a time with no wait')
    for (const time of ['soon', '2026-02-31T00:00:00Z', '2026-13-01T00:00:00Z', '["2026-12-26T17:20:00Z"]']) {
      for (const x of read(`waits-on: CI\nwaits-since: ${time}`)) assert.deepEqual(x.own, ['waitsOn'], time)
    }
  })

  it('are kept whole, whatever their length, a branch as well as a link', () => {
    const id = `fronts/${'a'.repeat(64)}`
    for (const x of read(`waits-on: ${id}`)) assert.equal(x.waitsOn, id)
    assert.equal(read('delivered: " projects/acme-api feat/login "')[1].delivered, 'projects/acme-api feat/login')
  })
})
