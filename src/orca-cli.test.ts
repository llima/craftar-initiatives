// Tests for src/orca-cli.ts: Orca CLI runner with an allow list.
import { after, describe, it, test } from 'node:test'
import assert from 'node:assert/strict'
import { platform } from 'node:os'
import { join } from 'node:path'
import { mkdirSync, writeFileSync, chmodSync } from 'node:fs'
import { tempDir, removeTempDirs } from '../test-support/tmp'
import { assertAllowed, ownPluginKey, makeCliRunner, readWorktrees, findOrcaCli, orcaCliName } from './orca-cli'
import { stubOrcaCli } from '../test-support/stub-orca-cli'

after(removeTempDirs)

// Test 1: assertAllowed accepts exactly the three allowed forms
describe('assertAllowed accepts allowed commands', () => {
  it('accepts worktree ps --limit 500', () => {
    assert.doesNotThrow(() => assertAllowed(['worktree', 'ps', '--limit', '500'], 'local.craftar-initiatives'))
  })

  it('accepts plugin open local.craftar-initiatives --panel initiatives', () => {
    assert.doesNotThrow(() => assertAllowed(['plugin', 'open', 'local.craftar-initiatives', '--panel', 'initiatives'], 'local.craftar-initiatives'))
  })

  it('accepts plugin open llima.craftar-initiatives --panel initiatives with that ownKey', () => {
    assert.doesNotThrow(() => assertAllowed(['plugin', 'open', 'llima.craftar-initiatives', '--panel', 'initiatives'], 'llima.craftar-initiatives'))
  })

  it('accepts worktree ps --limit with 1 to 4 digits', () => {
    assert.doesNotThrow(() => assertAllowed(['worktree', 'ps', '--limit', '1'], 'local.craftar-initiatives'))
    assert.doesNotThrow(() => assertAllowed(['worktree', 'ps', '--limit', '99'], 'local.craftar-initiatives'))
    assert.doesNotThrow(() => assertAllowed(['worktree', 'ps', '--limit', '999'], 'local.craftar-initiatives'))
    assert.doesNotThrow(() => assertAllowed(['worktree', 'ps', '--limit', '9999'], 'local.craftar-initiatives'))
  })
})

const KEY = 'local.craftar-initiatives'
const FILE = '/w/docs/initiatives/2026-12-21-acme-billing/initiative.md'
const editor = (file: string, key = KEY): string[] => ['plugin', 'open', key, '--editor', file]

describe('assertAllowed: the own screen over an initiative.md, and no other file', () => {
  it('accepts an absolute initiative.md of an initiative folder', () => {
    assert.doesNotThrow(() => assertAllowed(editor(FILE), KEY))
    assert.doesNotThrow(() => assertAllowed(editor('/w/my work' + FILE), KEY))
  })
  const refused: [string, string[]][] = [
    ['another plugin', editor(FILE, 'local.craftar-graph')],
    ['a relative path', editor(FILE.slice(1))],
    ['another file name', editor(FILE.replace('initiative.md', 'priority.md'))],
    ['a file of a subfolder', editor(FILE.replace('initiative.md', 'demands/initiative.md'))],
    ['a folder name that is no initiative', editor('/w/docs/initiatives/acme/initiative.md')],
    ['a folder outside docs/initiatives', editor('/w/docs/2026-12-21-acme-billing/initiative.md')],
    ['a parent segment', editor('/w/x/..' + FILE)],
    ['a dot segment', editor('/w/.' + FILE)],
    ['a line break', editor('/w\n' + FILE)],
    ['a control character', editor('/w\u007f' + FILE)],
    ['a network path', editor('/' + FILE)],
    ['an extra argument', [...editor(FILE), '--environment']],
    ['a panel with a file', ['plugin', 'open', KEY, '--panel', FILE]],
    ['no file', ['plugin', 'open', KEY, '--editor']],
    ['a key of the right form that is not a plugin of ours', ['plugin', 'open', 'x.other', '--editor', FILE]],
  ]
  for (const [what, args] of refused) {
    it(`refuses ${what}`, () => {
      assert.throws(() => assertAllowed(args, args[2] === 'x.other' ? 'x.other' : KEY), /^Error: not allowed: /)
    })
  }
})

// Test 2: assertAllowed throws for disallowed commands
describe('assertAllowed throws for disallowed commands', () => {
  const cases: [string[], string][] = [
    [['worktree', 'ps'], 'worktree ps without --limit'],
    [['worktree', 'ps', '--limit', 'abc'], 'worktree ps --limit with non-digits'],
    [['worktree', 'ps', '--limit', '500', '--environment', 'x'], 'worktree ps with extra flag'],
    [['worktree', 'list'], 'worktree list (wrong subcommand)'],
    [['plugin', 'open', 'local.craftar-graph', '--panel', 'initiatives'], 'plugin open with wrong plugin key'],
    [['plugin', 'open', 'local.craftar-initiatives', '--panel', 'tree'], 'plugin open with wrong panel'],
    [['plugin', 'open', 'local.craftar-initiatives', '--editor', '/x.md'], 'plugin open with --editor'],
    [['terminal', 'send', '--terminal', 'term_a', '--text', 'x'], 'terminal send'],
    [['plugin', 'install', 'x'], 'plugin install'],
    [[], 'empty array'],
    [['worktree', 'ps', '--limit', '12345'], 'worktree ps --limit with 5 digits'],
  ]

  for (const [args, desc] of cases) {
    it(`throws for ${desc}`, () => {
      assert.throws(
        () => assertAllowed(args, 'local.craftar-initiatives'),
        (e: Error) => e.message.startsWith('not allowed: ')
      )
    })
  }
})

// Test 3: ownPluginKey extracts key from installed plugin path
describe('ownPluginKey', () => {
  it('extracts llima.craftar-initiatives from path with forward slashes', () => {
    const path = '/home/u/.config/orca/plugins/llima.craftar-initiatives/' + 'a'.repeat(64) + '/src/worker.ts'
    assert.equal(ownPluginKey(path), 'llima.craftar-initiatives')
  })

  it('extracts llima.craftar-initiatives from path with backslashes', () => {
    const path = 'C:\\Users\\u\\.config\\orca\\plugins\\llima.craftar-initiatives\\' + 'a'.repeat(64) + '\\src\\worker.ts'
    assert.equal(ownPluginKey(path), 'llima.craftar-initiatives')
  })

  it('returns local.craftar-initiatives for development path', () => {
    assert.equal(ownPluginKey('/tmp/dev/src/worker.ts'), 'local.craftar-initiatives')
  })
})

// Test 4: CLI runner integration with stub (skip on win32)
describe('CLI runner with stub', { skip: platform() === 'win32' }, () => {
  it('readWorktrees returns the stub rows and records the call', async () => {
    const rows = [
      { branch: 'main', path: '/home/u/acme', hostId: 'local', address: { worktree: 'wt_1' } },
    ]
    const stub = stubOrcaCli({ ps: { id: 'x', ok: true, result: { worktrees: rows } } })
    const run = makeCliRunner(() => stub.bin, () => 'local.craftar-initiatives')
    const result = await readWorktrees(run)
    assert.deepEqual(result, rows)
    assert.deepEqual(stub.calls(), ['worktree ps --limit 500 --json'])
  })

  it('rejects with error message and code when ok: false', async () => {
    const stub = stubOrcaCli({ ps: { id: 'x', ok: false, error: { message: 'no', code: 'x' } } })
    const run = makeCliRunner(() => stub.bin, () => 'local.craftar-initiatives')
    try {
      await readWorktrees(run)
      assert.fail('should have rejected')
    } catch (e) {
      assert.equal((e as Error).message, 'no')
      assert.equal((e as { code?: string }).code, 'x')
    }
  })

  it('rejects before calling stub for disallowed command', async () => {
    const stub = stubOrcaCli()
    const run = makeCliRunner(() => stub.bin, () => 'local.craftar-initiatives')
    try {
      await run(['terminal', 'send', '--terminal', 'term_a', '--text', 'x'], 5000)
      assert.fail('should have rejected')
    } catch (e) {
      assert.match((e as Error).message, /not allowed/)
    }
    assert.deepEqual(stub.calls(), [])
  })

  it('rejects with Orca CLI not found when path is null', async () => {
    const run = makeCliRunner(() => null, () => 'local.craftar-initiatives')
    try {
      await readWorktrees(run)
      assert.fail('should have rejected')
    } catch (e) {
      assert.equal((e as Error).message, 'Orca CLI not found')
    }
  })
})

// Test 5: findOrcaCli finds the CLI in PATH
describe('findOrcaCli', () => {
  it('finds orca-ide on linux in an absolute PATH entry, not a relative one', { skip: platform() === 'win32' }, () => {
    const dir = tempDir()
    const bin = join(dir, 'orca-ide')
    writeFileSync(bin, '#!/bin/sh\necho ok')
    chmodSync(bin, 0o755)
    // relative entry first, then absolute
    const result = findOrcaCli('', '/a:relative/b:' + dir, 'linux')
    assert.equal(result, bin)
  })

  it('returns null for relative configured path', () => {
    const result = findOrcaCli('relative/orca-ide', '/usr/bin', 'linux')
    assert.equal(result, null)
  })
})
