import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, readdirSync, readFileSync, writeFileSync, symlinkSync, existsSync, chmodSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tempDir, removeTempDirs } from '../test-support/tmp'
import { priorityContent, replacePriority, type Clock } from './priority'
import type { Ref } from './view'

afterEach(removeTempDirs)

const fixedClock: Clock = {
  now: () => new Date('2026-12-21T09:05:00Z'),
  hex6: () => 'b1b2b3',
}

test('replacePriority writes correctly when no priority.md exists', () => {
  const dir = tempDir()
  writeFileSync(
    join(dir, 'initiative.md'),
    '---\nschema: 1\nkind: initiative\ntitle: Acme\ndate: 2026-12-21\nstate: open\n---\n'
  )

  const refs: Ref[] = ['demands/2-b', 'backlog/20261221100000-dddddd']
  const result = replacePriority(dir, null, refs, fixedClock)

  assert.deepEqual(result, { ok: true })

  // Check the content
  const content = readFileSync(join(dir, 'priority.md'), 'utf8')
  assert.equal(
    content,
    '---\nschema: 1\nkind: priority\nupdated: 2026-12-21T09:05:00Z\nby: plugin\n---\n- demands/2-b\n- backlog/20261221100000-dddddd\n'
  )

  // No .tmp left
  const entries = readdirSync(dir)
  assert(!entries.some((e) => e.endsWith('.tmp')))
})

test('replacePriority preserves unknown keys from previous file', () => {
  const dir = tempDir()
  writeFileSync(
    join(dir, 'initiative.md'),
    '---\nschema: 1\nkind: initiative\ntitle: Acme\ndate: 2026-12-21\nstate: open\n---\n'
  )

  // Write an existing priority.md with an unknown key
  const previousContent =
    '---\nschema: 1\nkind: priority\nupdated: 2026-12-01T10:00:00Z\nby: coordinator\nnote: "keep: me"\n---\n- demands/old-item\n'
  writeFileSync(join(dir, 'priority.md'), previousContent)

  const refs: Ref[] = ['backlog/new-item']
  const result = replacePriority(dir, previousContent, refs, fixedClock)

  assert.deepEqual(result, { ok: true })

  const content = readFileSync(join(dir, 'priority.md'), 'utf8')
  // The unknown key `note: "keep: me"` should be preserved after `by: plugin`
  assert(content.includes('note: "keep: me"'), 'unknown key should be preserved')
  // Old body lines are gone
  assert(!content.includes('demands/old-item'))
  // New body is there
  assert(content.includes('- backlog/new-item\n'))
  // by is now plugin
  assert(content.includes('by: plugin'))
})

test('replacePriority returns changed:true when shown differs', () => {
  const dir = tempDir()
  writeFileSync(
    join(dir, 'initiative.md'),
    '---\nschema: 1\nkind: initiative\ntitle: Acme\ndate: 2026-12-21\nstate: open\n---\n'
  )

  const fileContent = '---\nschema: 1\nkind: priority\nupdated: 2026-12-01T10:00:00Z\nby: plugin\n---\n- demands/x\n'
  writeFileSync(join(dir, 'priority.md'), fileContent)

  // shown differs by one byte
  const shownDifferent = fileContent.replace('demands/x', 'demands/y')
  const result1 = replacePriority(dir, shownDifferent, ['demands/z'], fixedClock)
  assert.deepEqual(result1, { ok: false, changed: true })

  // File unchanged
  assert.equal(readFileSync(join(dir, 'priority.md'), 'utf8'), fileContent)

  // shown is a string while file is missing
  const dir2 = tempDir()
  writeFileSync(
    join(dir2, 'initiative.md'),
    '---\nschema: 1\nkind: initiative\ntitle: Acme\ndate: 2026-12-21\nstate: open\n---\n'
  )
  const result2 = replacePriority(dir2, 'some content', ['demands/x'], fixedClock)
  assert.deepEqual(result2, { ok: false, changed: true })

  // shown is null while file exists
  const result3 = replacePriority(dir, null, ['demands/x'], fixedClock)
  assert.deepEqual(result3, { ok: false, changed: true })
  // File unchanged
  assert.equal(readFileSync(join(dir, 'priority.md'), 'utf8'), fileContent)
})

test('replacePriority handles symlinks and missing init folder', () => {
  // symlink case
  if (process.platform !== 'win32') {
    const dir = tempDir()
    const targetDir = tempDir()
    const targetFile = join(targetDir, 'target.txt')
    writeFileSync(targetFile, 'target content')

    writeFileSync(
      join(dir, 'initiative.md'),
      '---\nschema: 1\nkind: initiative\ntitle: Acme\ndate: 2026-12-21\nstate: open\n---\n'
    )
    symlinkSync(targetFile, join(dir, 'priority.md'))

    const result = replacePriority(dir, null, ['demands/x'], fixedClock)
    assert.deepEqual(result, { ok: false, changed: false, message: 'priority.md is not a plain file.' })

    // Target unchanged
    assert.equal(readFileSync(targetFile, 'utf8'), 'target content')
  }

  // missing init folder
  const result2 = replacePriority('/nonexistent/init/folder', null, ['demands/x'], fixedClock)
  assert.deepEqual(result2, { ok: false, changed: false, message: 'The initiative folder is gone.' })
})

test('replacePriority does not change other files in the folder', () => {
  const dir = tempDir()
  writeFileSync(
    join(dir, 'initiative.md'),
    '---\nschema: 1\nkind: initiative\ntitle: Acme\ndate: 2026-12-21\nstate: open\n---\n'
  )
  writeFileSync(join(dir, 'other.txt'), 'do not touch')
  mkdirSync(join(dir, 'backlog'))
  writeFileSync(join(dir, 'backlog', 'item.md'), 'backlog content')

  // Snapshot
  const otherBefore = readFileSync(join(dir, 'other.txt'), 'utf8')
  const backlogBefore = readFileSync(join(dir, 'backlog', 'item.md'), 'utf8')

  const result = replacePriority(dir, null, ['demands/x'], fixedClock)
  assert.deepEqual(result, { ok: true })

  // Other files unchanged
  assert.equal(readFileSync(join(dir, 'other.txt'), 'utf8'), otherBefore)
  assert.equal(readFileSync(join(dir, 'backlog', 'item.md'), 'utf8'), backlogBefore)
})

test('priorityContent generates correct output', () => {
  const refs: Ref[] = ['demands/2-b', 'backlog/20261221100000-dddddd']
  const content = priorityContent(null, refs, '2026-12-21T09:05:00Z')
  assert.equal(
    content,
    '---\nschema: 1\nkind: priority\nupdated: 2026-12-21T09:05:00Z\nby: plugin\n---\n- demands/2-b\n- backlog/20261221100000-dddddd\n'
  )
})

// Test: failed write removes the temp file
test('replacePriority removes temp file on write failure', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, () => {
  const dir = tempDir()
  writeFileSync(
    join(dir, 'initiative.md'),
    '---\nschema: 1\nkind: initiative\ntitle: Acme\ndate: 2026-12-21\nstate: open\n---\n'
  )
  const priorityContent = '---\nschema: 1\nkind: priority\nupdated: 2026-12-01T10:00:00Z\nby: plugin\n---\n- demands/x\n'
  writeFileSync(join(dir, 'priority.md'), priorityContent)

  // Make priority.md read-only so renameSync will fail
  chmodSync(dir, 0o555)
  try {
    const result = replacePriority(dir, priorityContent, ['demands/y'], fixedClock)
    assert.equal(result.ok, false)
    assert.equal('changed' in result && result.changed, false)

    // Check no .tmp files left
    const entries = readdirSync(dir)
    assert(!entries.some((e) => e.endsWith('.tmp')), 'temp file should be removed on failure')
  } finally {
    chmodSync(dir, 0o755)
  }
})

// Test: lstat parent directories (docs/initiatives and docs) at press time
test('replacePriority refuses when docs/initiatives is a symlink', { skip: process.platform === 'win32' }, () => {
  const root = tempDir()
  const realInitiatives = tempDir()
  mkdirSync(join(root, 'docs'))
  symlinkSync(realInitiatives, join(root, 'docs/initiatives'))

  // Create the initiative folder inside the symlinked directory
  const initDir = join(root, 'docs/initiatives/2026-12-21-acme')
  mkdirSync(initDir)
  writeFileSync(
    join(initDir, 'initiative.md'),
    '---\nschema: 1\nkind: initiative\ntitle: Acme\ndate: 2026-12-21\nstate: open\n---\n'
  )

  const result = replacePriority(initDir, null, ['demands/x'], fixedClock)
  assert.deepEqual(result, { ok: false, changed: false, message: 'The initiatives folder is not a plain folder.' })

  // No files created
  assert(!existsSync(join(initDir, 'priority.md')))
})

test('replacePriority refuses when docs is a symlink', { skip: process.platform === 'win32' }, () => {
  const root = tempDir()
  const realDocs = tempDir()
  mkdirSync(join(realDocs, 'initiatives'))
  symlinkSync(realDocs, join(root, 'docs'))

  // Create the initiative folder
  const initDir = join(root, 'docs/initiatives/2026-12-21-acme')
  mkdirSync(initDir)
  writeFileSync(
    join(initDir, 'initiative.md'),
    '---\nschema: 1\nkind: initiative\ntitle: Acme\ndate: 2026-12-21\nstate: open\n---\n'
  )

  const result = replacePriority(initDir, null, ['demands/x'], fixedClock)
  assert.deepEqual(result, { ok: false, changed: false, message: 'The docs folder is not a plain folder.' })

  // No files created
  assert(!existsSync(join(initDir, 'priority.md')))
})

