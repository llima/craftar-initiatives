// Tests for src/locate.ts: worktree to initiative root lookup by file reads only.
import { after, describe, it, test } from 'node:test'
import assert from 'node:assert/strict'
import { platform } from 'node:os'
import { join, dirname } from 'node:path'
import { mkdirSync, writeFileSync, symlinkSync } from 'node:fs'
import { tempDir, removeTempDirs } from '../test-support/tmp'
import { mainCheckout, findRoot, workItem, focusFrom, holder, type Focus } from './locate'
import type { RawWorktree } from './orca-cli'

after(removeTempDirs)

// Test 1: A folder with a .git directory is its own main checkout
describe('mainCheckout with .git directory', () => {
  it('returns S when S/.git is a directory', () => {
    const dir = tempDir()
    mkdirSync(join(dir, '.git'))
    assert.equal(mainCheckout(dir), dir)
  })
})

// Test 1b: A folder with no .git at all is its own main checkout (Spec 66 section 9 step 1: "With neither, M is S")
describe('mainCheckout with no .git at all', () => {
  it('returns S when S has no .git file or folder', () => {
    const dir = tempDir()
    // No .git file or folder created
    assert.equal(mainCheckout(dir), dir)
  })
})

// Test 2: Linked worktree resolution
describe('mainCheckout with linked worktree', { skip: platform() === 'win32' }, () => {
  it('returns main when .git file points to worktree with commondir', () => {
    const dir = tempDir()
    const main = join(dir, 'main')
    const wt = join(dir, 'wt')
    mkdirSync(join(main, '.git', 'worktrees', 'wt1'), { recursive: true })
    mkdirSync(wt)
    // commondir contains relative path to common git folder
    writeFileSync(join(main, '.git', 'worktrees', 'wt1', 'commondir'), '../..\n')
    // .git file in worktree points to the worktree folder in main
    writeFileSync(join(wt, '.git'), `gitdir: ${main}/.git/worktrees/wt1\n`)
    assert.equal(mainCheckout(wt), main)
  })

  it('returns main with relative gitdir path', () => {
    const dir = tempDir()
    const main = join(dir, 'main')
    const wt = join(dir, 'wt')
    mkdirSync(join(main, '.git', 'worktrees', 'wt1'), { recursive: true })
    mkdirSync(wt)
    writeFileSync(join(main, '.git', 'worktrees', 'wt1', 'commondir'), '../..\n')
    // relative gitdir
    writeFileSync(join(wt, '.git'), 'gitdir: ../main/.git/worktrees/wt1\n')
    assert.equal(mainCheckout(wt), main)
  })

  it('returns wt when commondir is missing', () => {
    const dir = tempDir()
    const main = join(dir, 'main')
    const wt = join(dir, 'wt')
    mkdirSync(join(main, '.git', 'worktrees', 'wt1'), { recursive: true })
    mkdirSync(wt)
    // No commondir file
    writeFileSync(join(wt, '.git'), `gitdir: ${main}/.git/worktrees/wt1\n`)
    assert.equal(mainCheckout(wt), wt)
  })

  it('returns S when .git is a symlink to a folder', () => {
    const dir = tempDir()
    const gitDir = join(dir, 'git-target')
    const wt = join(dir, 'wt')
    mkdirSync(gitDir)
    mkdirSync(wt)
    symlinkSync(gitDir, join(wt, '.git'))
    assert.equal(mainCheckout(wt), wt)
  })
})

// Test 3: Bare-style common folder (commondir naming a folder not called .git)
describe('mainCheckout with bare-style common folder', () => {
  it('returns S when commondir names a folder not called .git', () => {
    const dir = tempDir()
    const bare = join(dir, 'acme.git') // Not called .git
    const wt = join(dir, 'wt')
    mkdirSync(join(bare, 'worktrees', 'wt1'), { recursive: true })
    mkdirSync(wt)
    writeFileSync(join(bare, 'worktrees', 'wt1', 'commondir'), '../..\n')
    writeFileSync(join(wt, '.git'), `gitdir: ${bare}/worktrees/wt1\n`)
    assert.equal(mainCheckout(wt), wt)
  })
})

// Test 4: findRoot
describe('findRoot', () => {
  it('finds root from S when root/docs/initiatives exists', () => {
    const dir = tempDir()
    const root = join(dir, 'root')
    const s = join(root, 'projects', 'acme-api')
    mkdirSync(join(root, 'docs', 'initiatives'), { recursive: true })
    mkdirSync(s, { recursive: true })
    // home is above root
    const home = dir
    assert.equal(findRoot(s, s, home), root)
  })

  it('finds root via M when S is outside the tree', () => {
    const dir = tempDir()
    const root = join(dir, 'root')
    const elsewhere = join(dir, 'elsewhere', 'wt')
    const m = join(root, 'projects', 'acme-api')
    mkdirSync(join(root, 'docs', 'initiatives'), { recursive: true })
    mkdirSync(m, { recursive: true })
    mkdirSync(elsewhere, { recursive: true })
    const home = dir
    assert.equal(findRoot(elsewhere, m, home), root)
  })

  it('returns null when neither S nor M finds a root', () => {
    const dir = tempDir()
    const s = join(dir, 'projects', 'acme-api')
    mkdirSync(s, { recursive: true })
    const home = dir
    assert.equal(findRoot(s, s, home), null)
  })

  it('does not find root when docs/initiatives is a symlink', { skip: platform() === 'win32' }, () => {
    const dir = tempDir()
    const root = join(dir, 'root')
    const s = join(root, 'projects', 'acme-api')
    const realInit = join(dir, 'real-initiatives')
    mkdirSync(join(root, 'docs'), { recursive: true })
    mkdirSync(realInit)
    mkdirSync(s, { recursive: true })
    symlinkSync(realInit, join(root, 'docs', 'initiatives'))
    const home = dir
    assert.equal(findRoot(s, s, home), null)
  })

  it('finds root at level 32 (31 parents above S)', () => {
    const dir = tempDir()
    // Build a path 32 levels deep: root is level 1, S is level 32
    let path = join(dir, 'root')
    mkdirSync(join(path, 'docs', 'initiatives'), { recursive: true })
    for (let i = 0; i < 31; i++) {
      path = join(path, 'd')
    }
    mkdirSync(path, { recursive: true })
    const home = dir
    assert.equal(findRoot(path, path, home), join(dir, 'root'))
  })

  it('does not find root at level 33 (32 parents above S)', () => {
    const dir = tempDir()
    // Build a path 33 levels deep: root is level 1, S is level 33
    let path = join(dir, 'root')
    mkdirSync(join(path, 'docs', 'initiatives'), { recursive: true })
    for (let i = 0; i < 32; i++) {
      path = join(path, 'd')
    }
    mkdirSync(path, { recursive: true })
    const home = dir
    assert.equal(findRoot(path, path, home), null)
  })

  it('does not find root above home', () => {
    const dir = tempDir()
    const root = join(dir, 'root')
    const home = join(root, 'projects')
    const s = join(home, 'acme-api')
    mkdirSync(join(root, 'docs', 'initiatives'), { recursive: true })
    mkdirSync(s, { recursive: true })
    // home is below root, so root should not be found
    assert.equal(findRoot(s, s, home), null)
  })
})

// Test 5: workItem
describe('workItem', () => {
  it('returns relative path and branch without refs/heads/', () => {
    const root = '/home/u/acme'
    const m = '/home/u/acme/projects/acme-api'
    const branch = 'refs/heads/feat/login-form'
    assert.equal(workItem(root, m, branch), 'projects/acme-api feat/login-form')
  })

  it('returns . for root itself', () => {
    const root = '/home/u/acme'
    const m = '/home/u/acme'
    const branch = 'chore/acme-spec'
    assert.equal(workItem(root, m, branch), '. chore/acme-spec')
  })
})

// Test 6: focusFrom
describe('focusFrom', () => {
  it('returns matching row with path and branch', () => {
    const rows: RawWorktree[] = [
      { branch: 'main', path: '/home/u/acme', hostId: 'local', address: { worktree: 'wt_1' } },
      { branch: 'feat/x', path: '/home/u/wt', hostId: 'local', address: { worktree: 'wt_2' } },
    ]
    const result = focusFrom(rows, 'wt_2', undefined)
    assert.deepEqual(result, { path: '/home/u/wt', branch: 'feat/x' })
  })

  it('returns null for non local hostId', () => {
    const rows: RawWorktree[] = [
      { branch: 'main', path: '/home/u/acme', hostId: 'ssh:x', address: { worktree: 'wt_1' } },
    ]
    assert.equal(focusFrom(rows, 'wt_1', undefined), null)
  })

  it('returns null for relative path', () => {
    const rows: RawWorktree[] = [
      { branch: 'main', path: 'relative/path', hostId: 'local', address: { worktree: 'wt_1' } },
    ]
    assert.equal(focusFrom(rows, 'wt_1', undefined), null)
  })

  it('returns null for path starting with //', () => {
    const rows: RawWorktree[] = [
      { branch: 'main', path: '//server/share', hostId: 'local', address: { worktree: 'wt_1' } },
    ]
    assert.equal(focusFrom(rows, 'wt_1', undefined), null)
  })

  it('returns null for non string or empty workspaceId', () => {
    const rows: RawWorktree[] = [
      { branch: 'main', path: '/home/u/acme', hostId: 'local', address: { worktree: 'wt_1' } },
    ]
    assert.equal(focusFrom(rows, '', undefined), null)
    assert.equal(focusFrom(rows, 123 as unknown as string, undefined), null)
    assert.equal(focusFrom(rows, null as unknown as string, undefined), null)
  })

  it('uses contextBranch when row has no branch', () => {
    const rows: RawWorktree[] = [
      { branch: null, path: '/home/u/acme', hostId: 'local', address: { worktree: 'wt_1' } },
    ]
    const result = focusFrom(rows, 'wt_1', 'refs/heads/main')
    assert.deepEqual(result, { path: '/home/u/acme', branch: 'refs/heads/main' })
  })

  it('uses empty string when row has no branch and no contextBranch', () => {
    const rows: RawWorktree[] = [
      { branch: null, path: '/home/u/acme', hostId: 'local', address: { worktree: 'wt_1' } },
    ]
    const result = focusFrom(rows, 'wt_1', undefined)
    assert.deepEqual(result, { path: '/home/u/acme', branch: '' })
  })
})

// Test 7: .git file over 256 KiB not read
describe('mainCheckout with oversized .git file', () => {
  it('returns S when .git file is over 256 KiB', () => {
    const dir = tempDir()
    const wt = join(dir, 'wt')
    mkdirSync(wt)
    // Create a .git file over 256 KiB
    writeFileSync(join(wt, '.git'), 'x'.repeat(262145))
    assert.equal(mainCheckout(wt), wt)
  })
})

// Test 8: commondir as symlink not followed
describe('mainCheckout with commondir as symlink', { skip: platform() === 'win32' }, () => {
  it('returns S when commondir is a symlink', () => {
    const dir = tempDir()
    const main = join(dir, 'main')
    const wt = join(dir, 'wt')
    mkdirSync(join(main, '.git', 'worktrees', 'wt1'), { recursive: true })
    mkdirSync(wt)
    // Create a real commondir file and a symlink at a different location
    const realCommon = join(dir, 'real-commondir')
    writeFileSync(realCommon, '../..\n')
    // Replace commondir with a symlink
    symlinkSync(realCommon, join(main, '.git', 'worktrees', 'wt1', 'commondir'))
    // .git file in worktree points to the worktree folder in main
    writeFileSync(join(wt, '.git'), `gitdir: ${main}/.git/worktrees/wt1\n`)
    // Should return wt because commondir is a symlink
    assert.equal(mainCheckout(wt), wt)
  })
})

// Test 9: start outside home walks up but skips ancestors of home
describe('findRoot with start outside home', () => {
  it('start at <tmp>/srv/x with docs/initiatives at <tmp> (ancestor of home) finds nothing', () => {
    const tmp = tempDir()
    // Set up home at <tmp>/home/u
    const home = join(tmp, 'home', 'u')
    mkdirSync(home, { recursive: true })
    // Create docs/initiatives at <tmp> (which is ancestor of home)
    mkdirSync(join(tmp, 'docs', 'initiatives'), { recursive: true })
    // Start at <tmp>/srv/x
    const start = join(tmp, 'srv', 'x')
    mkdirSync(start, { recursive: true })
    // Should NOT find the root at <tmp> because that is an ancestor of home
    assert.equal(findRoot(start, start, home), null)
  })

  it('start at <tmp>/srv/x with docs/initiatives at <tmp>/srv finds it', () => {
    const tmp = tempDir()
    // Set up home at <tmp>/home/u
    const home = join(tmp, 'home', 'u')
    mkdirSync(home, { recursive: true })
    // Create docs/initiatives at <tmp>/srv (which is NOT ancestor of home)
    const root = join(tmp, 'srv')
    mkdirSync(join(root, 'docs', 'initiatives'), { recursive: true })
    // Start at <tmp>/srv/x
    const start = join(tmp, 'srv', 'x')
    mkdirSync(start, { recursive: true })
    // Should find the root at <tmp>/srv
    assert.equal(findRoot(start, start, home), root)
  })
})

test('a linked worktree of the root, outside it, finds the root and its work item is ". <branch>"', () => {
  const home = tempDir()
  const root = join(home, 'root')
  mkdirSync(join(root, '.git', 'worktrees', 'x'), { recursive: true })
  mkdirSync(join(root, 'docs', 'initiatives'), { recursive: true })
  writeFileSync(join(root, '.git', 'worktrees', 'x', 'commondir'), '../..\n')
  const wt = join(home, 'wt-x')
  mkdirSync(wt)
  writeFileSync(join(wt, '.git'), `gitdir: ${join(root, '.git', 'worktrees', 'x')}\n`)
  const m = mainCheckout(wt)
  assert.equal(m, root)
  assert.equal(findRoot(wt, m, home), root)
  assert.equal(workItem(root, m, 'feat/x'), '. feat/x')
})

describe('holder: the open workspace on this computer that Orca would open the file in, the deepest', () => {
  const FILE = '/w/acme-web/docs/initiatives/2026-12-21-acme-billing/initiative.md'
  const row = (path: string, more: Partial<RawWorktree> = {}): RawWorktree => ({ hostId: 'local', path, ...more })
  const cases: [string, RawWorktree[], string | null][] = [
    ['a folder above it', [row('/w/acme-web')], '/w/acme-web'],
    ['a folder above it, with a slash at the end', [row('/w/acme-web/')], '/w/acme-web/'],
    ['one of several', [row('/x'), row('/w')], '/w'],
    ['the deepest, whatever the order', [row('/w'), row('/w/acme-web'), row('/')], '/w/acme-web'],
    ['the deepest that is not archived', [row('/w'), row('/w/acme-web', { isArchived: true })], '/w'],
    ['a folder whose name only starts the same', [row('/w/acme')], null],
    ['a longer name beside it', [row('/w/acme-web2')], null],
    ['a project inside it', [row('/w/acme-web/projects/acme-api')], null],
    ['another host', [row('/w/acme-web', { hostId: 'ssh:x' })], null],
    ['no host', [row('/w/acme-web', { hostId: null })], null],
    ['a relative path', [row('w/acme-web')], null],
    ['a network path', [row('//w/acme-web')], null],
    ['no path', [{ hostId: 'local' }], null],
    // Orca opens no file in these two: with only them it would add a folder to the person's projects
    ['an archived workspace', [row('/w/acme-web', { isArchived: true })], null],
    ['a workspace being removed', [row('/w/acme-web', { removing: true })], null],
    ['one being removed holds it too, so Orca opens nothing', [row('/w'), row('/w/acme-web', { removing: true })], null],
    ['one being removed elsewhere', [row('/w/acme-web'), row('/x', { removing: true })], '/w/acme-web'],
    ['no workspace', [], null],
  ]
  for (const [what, rows, held] of cases) {
    it(`${what}: ${held}`, () => assert.equal(holder(rows, FILE), held))
  }
})
