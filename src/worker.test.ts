// Tests for src/worker.ts: the worker handlers and command.
import { test, afterEach } from 'node:test'
import { mockHost, mountWorker } from 'orca/testing'
import type { JsonValue } from 'orca/host'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync, readFileSync, chmodSync, renameSync, symlinkSync, cpSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { tempDir, removeTempDirs } from '../test-support/tmp'
import { nonJsonPath } from '../test-support/orca-json'
import { stubOrcaCli } from '../test-support/stub-orca-cli'
import * as main from './worker'
import type { CliRunner } from './orca-cli'
import type { Clock } from './backlog'
import type { PanelView } from './panel-view'

afterEach(async () => {
  main.setCliRunnerForTests(null)
  main.setHomeForTests(null)
  main.setClockForTests(null)
  await removeTempDirs()
})

// Fixed clock for reproducible backlog ids
const fixedClock: Clock = {
  now: () => new Date('2026-12-21T09:01:00.123Z'),
  hex6: () => 'a3f9c2',
}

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

  // fronts/1-module-a.md with work matching the worktree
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

  // demands/3-report.md (queued, can be moved)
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
`
  )

  return initDir
}

// Helper: set up the fixture with a temporary home
function setupFixture(): { root: string; home: string; initDir: string } {
  const home = tempDir()
  const root = join(home, 'root')
  mkdirSync(root)
  mkdirSync(join(root, '.git'))
  const initDir = writeAcmeInitiative(root)
  // Create the worktree at root/projects/acme-api with its own .git
  mkdirSync(join(root, 'projects/acme-api/.git'), { recursive: true })
  return { root, home, initDir }
}

// Mock CLI runner factory
function mockCliRunner(root: string): CliRunner {
  return async (args) => {
    if (args[0] === 'worktree' && args[1] === 'ps') {
      return {
        worktrees: [
          {
            address: { worktree: 'wt-1' },
            hostId: 'local',
            path: join(root, 'projects/acme-api'),
            branch: 'refs/heads/feat/login-form',
          },
        ],
      }
    }
    if (args[0] === 'plugin' && args[1] === 'open') {
      return { opened: true }
    }
    return {}
  }
}

// Mock host factory
function mockHostWithContext(workspaceId: string | null, displayName = 'acme-api', settings: Record<string, JsonValue> = {}) {
  return mockHost({
    settings,
    results: {
      'workspace.readContext':
        workspaceId === null
          ? null
          : { workspaceId, branch: 'feat/login-form', displayName, terminals: [] },
    },
  })
}

// Type for answers
type ReadAnswer = { state: string; worktree?: string | null; refreshSeconds: number; views?: unknown[]; message?: string }
type WriteAnswer = { ok: boolean; id?: string; message?: string; changed?: boolean }

// Test 1: ini.read answers state: 'ok' with one view whose matchedFront is 1-module-a
test('ini.read answers state: ok with matched front and correct refreshSeconds', async () => {
  const { root, home } = setupFixture()
  main.setCliRunnerForTests(mockCliRunner(root))
  main.setHomeForTests(home)

  const w = await mountWorker(main, { host: mockHostWithContext('wt-1') })
  const answer = (await w.request('ini.read', {})) as ReadAnswer

  assert.equal(answer.state, 'ok')
  assert.equal(answer.worktree, 'acme-api')
  assert.equal(answer.refreshSeconds, 20)
  assert.ok(Array.isArray(answer.views))
  assert.equal(answer.views.length, 1)
  const view = answer.views[0] as { id: string; matchedFront: string | null }
  assert.equal(view.id, '2026-12-21-acme-billing')
  assert.equal(view.matchedFront, '1-module-a')

  // Check no non-JSON values
  const badPath = nonJsonPath(answer)
  assert.equal(badPath, null, `Answer contains non-JSON value at ${badPath}`)

  // Check the answer does not contain the home path (no absolute paths)
  const json = JSON.stringify(answer)
  assert.ok(!json.includes(home), 'Answer should not contain the home path')

  await w.deactivate()
})

// Test 2: refreshSeconds clamping
test('refreshSeconds set to 3 answers 10; to 9999 answers 600', async () => {
  const { root, home } = setupFixture()
  main.setCliRunnerForTests(mockCliRunner(root))
  main.setHomeForTests(home)

  // Test low value (3 becomes 10)
  const w1 = await mountWorker(main, {
    host: mockHostWithContext('wt-1', 'acme-api', { refreshSeconds: 3 }),
  })
  const answer1 = (await w1.request('ini.read', {})) as ReadAnswer
  assert.equal(answer1.refreshSeconds, 10)
  await w1.deactivate()

  // Test high value (9999 becomes 600)
  const w2 = await mountWorker(main, {
    host: mockHostWithContext('wt-1', 'acme-api', { refreshSeconds: 9999 }),
  })
  const answer2 = (await w2.request('ini.read', {})) as ReadAnswer
  assert.equal(answer2.refreshSeconds, 600)
  await w2.deactivate()
})

// Test 3: Edge cases for ini.read
test('ini.read: no focus returns none with No workspace in focus.', async () => {
  const { root, home } = setupFixture()
  main.setCliRunnerForTests(mockCliRunner(root))
  main.setHomeForTests(home)

  const w = await mountWorker(main, { host: mockHostWithContext(null) })
  const answer = (await w.request('ini.read', {})) as ReadAnswer

  assert.equal(answer.state, 'none')
  assert.equal(answer.worktree, null)
  assert.equal(answer.message, 'No workspace in focus.')
  await w.deactivate()
})

test('ini.read: CLI runner rejects returns error with its message', async () => {
  const { home } = setupFixture()
  const errorRunner: CliRunner = async () => {
    throw new Error('Could not read the workspaces from Orca.')
  }
  main.setCliRunnerForTests(errorRunner)
  main.setHomeForTests(home)

  const w = await mountWorker(main, { host: mockHostWithContext('wt-1') })
  const answer = (await w.request('ini.read', {})) as ReadAnswer

  assert.equal(answer.state, 'error')
  assert.equal(answer.message, 'Could not read the workspaces from Orca.')
  await w.deactivate()
})

test('ini.read: row with hostId: ssh:x returns none with This workspace is not a local folder.', async () => {
  const { root, home } = setupFixture()
  const sshRunner: CliRunner = async (args) => {
    if (args[0] === 'worktree' && args[1] === 'ps') {
      return {
        worktrees: [
          {
            address: { worktree: 'wt-1' },
            hostId: 'ssh:x',
            path: join(root, 'projects/acme-api'),
            branch: 'refs/heads/feat/login-form',
          },
        ],
      }
    }
    return {}
  }
  main.setCliRunnerForTests(sshRunner)
  main.setHomeForTests(home)

  const w = await mountWorker(main, { host: mockHostWithContext('wt-1') })
  const answer = (await w.request('ini.read', {})) as ReadAnswer

  assert.equal(answer.state, 'none')
  assert.equal(answer.message, 'This workspace is not a local folder.')
  await w.deactivate()
})

test('ini.read: no docs/initiatives returns none with no initiative message', async () => {
  const home = tempDir()
  const root = join(home, 'root')
  mkdirSync(root)
  mkdirSync(join(root, '.git'))
  // No docs/initiatives folder

  const runner: CliRunner = async (args) => {
    if (args[0] === 'worktree' && args[1] === 'ps') {
      return {
        worktrees: [
          {
            address: { worktree: 'wt-1' },
            hostId: 'local',
            path: root,
            branch: 'refs/heads/feat/login-form',
          },
        ],
      }
    }
    return {}
  }
  main.setCliRunnerForTests(runner)
  main.setHomeForTests(home)

  const w = await mountWorker(main, { host: mockHostWithContext('wt-1') })
  const answer = (await w.request('ini.read', {})) as ReadAnswer

  assert.equal(answer.state, 'none')
  assert.equal(answer.message, 'No initiative for this worktree. A coordinator opens one in docs/initiatives/.')
  await w.deactivate()
})

// Test 4: ini.backlog.add
test('ini.backlog.add after a read with text and link', async () => {
  const { root, home, initDir } = setupFixture()
  main.setCliRunnerForTests(mockCliRunner(root))
  main.setHomeForTests(home)

  // Use a different hex to avoid collision with existing backlog item
  const addClock: Clock = {
    now: () => new Date('2026-12-21T09:01:00.123Z'),
    hex6: () => 'b4f0d3',
  }
  main.setClockForTests(addClock)

  const w = await mountWorker(main, { host: mockHostWithContext('wt-1') })

  // First do a read to populate known
  await w.request('ini.read', {})

  // Add a backlog item
  const answer = (await w.request('ini.backlog.add', {
    initiative: '2026-12-21-acme-billing',
    text: 'A new demand.',
    link: 'https://acme.example/n',
  })) as WriteAnswer

  assert.deepEqual(answer, { ok: true, id: '20261221090100-b4f0d3' })

  // Check the file exists
  const content = readFileSync(join(initDir, 'backlog/20261221090100-b4f0d3.md'), 'utf8')
  assert.ok(content.includes('A new demand.'))
  assert.ok(content.includes('https://acme.example/n'))

  await w.deactivate()
})

test('ini.backlog.add before any read returns no longer shown message', async () => {
  const { root, home, initDir } = setupFixture()
  main.setCliRunnerForTests(mockCliRunner(root))
  main.setHomeForTests(home)
  main.setClockForTests(fixedClock)

  const w = await mountWorker(main, { host: mockHostWithContext('wt-1') })

  // Try to add without reading first
  const answer = (await w.request('ini.backlog.add', {
    initiative: '2026-12-21-acme-billing',
    text: 'A new demand.',
  })) as WriteAnswer

  assert.equal(answer.ok, false)
  assert.equal(answer.message, 'This initiative is no longer shown. Read again.')

  await w.deactivate()
})

test('ini.backlog.add with initiative set to closing returns closing message', async () => {
  const { root, home, initDir } = setupFixture()
  main.setCliRunnerForTests(mockCliRunner(root))
  main.setHomeForTests(home)
  main.setClockForTests(fixedClock)

  const w = await mountWorker(main, { host: mockHostWithContext('wt-1') })

  // First do a read to populate known
  await w.request('ini.read', {})

  // Set the initiative to closing
  writeFileSync(
    join(initDir, 'initiative.md'),
    `---
schema: 1
kind: initiative
title: The initiative of 21 December
date: 2026-12-21
state: closing
run: 2026-12-21-acme-billing
---
Initiative body text.
`
  )

  const answer = (await w.request('ini.backlog.add', {
    initiative: '2026-12-21-acme-billing',
    text: 'A new demand.',
  })) as WriteAnswer

  assert.equal(answer.ok, false)
  assert.equal(answer.message, 'This initiative is closing: new items go to the next initiative.')

  await w.deactivate()
})

test('ini.backlog.add with schema: 2 returns newer message', async () => {
  const { root, home, initDir } = setupFixture()
  main.setCliRunnerForTests(mockCliRunner(root))
  main.setHomeForTests(home)
  main.setClockForTests(fixedClock)

  const w = await mountWorker(main, { host: mockHostWithContext('wt-1') })

  // First do a read to populate known
  await w.request('ini.read', {})

  // Set the initiative to schema 2
  writeFileSync(
    join(initDir, 'initiative.md'),
    `---
schema: 2
kind: initiative
title: The initiative of 21 December
date: 2026-12-21
state: open
run: 2026-12-21-acme-billing
---
Initiative body text.
`
  )

  const answer = (await w.request('ini.backlog.add', {
    initiative: '2026-12-21-acme-billing',
    text: 'A new demand.',
  })) as WriteAnswer

  assert.equal(answer.ok, false)
  assert.equal(answer.message, 'This initiative needs a newer Craftar Initiatives.')

  await w.deactivate()
})

test('ini.backlog.add: two sequential requests both succeed', async () => {
  const { root, home } = setupFixture()
  main.setCliRunnerForTests(mockCliRunner(root))
  main.setHomeForTests(home)

  // Use a clock that increments the hex to avoid duplicate id
  let counter = 0
  const incClock: Clock = {
    now: () => new Date('2026-12-21T09:02:00.123Z'),
    hex6: () => {
      counter++
      return 'c' + counter.toString(16).padStart(5, '0')
    },
  }
  main.setClockForTests(incClock)

  const w = await mountWorker(main, { host: mockHostWithContext('wt-1') })
  await w.request('ini.read', {})

  // Fire two requests sequentially
  const r1 = (await w.request('ini.backlog.add', { initiative: '2026-12-21-acme-billing', text: 'First.' })) as WriteAnswer
  const r2 = (await w.request('ini.backlog.add', { initiative: '2026-12-21-acme-billing', text: 'Second.' })) as WriteAnswer

  // Both should succeed since operations are synchronous and serialized
  assert.equal(r1.ok, true)
  assert.equal(r2.ok, true)
  assert.ok(r1.id !== r2.id, 'Should have different ids')

  await w.deactivate()
})

// Test 5: ini.priority.move
test('ini.priority.move after a read, ref demands/3-report, how first', async () => {
  const { root, home, initDir } = setupFixture()
  main.setCliRunnerForTests(mockCliRunner(root))
  main.setHomeForTests(home)
  main.setClockForTests(fixedClock)

  const w = await mountWorker(main, { host: mockHostWithContext('wt-1') })

  // Read to get the priorityText
  const readAnswer = (await w.request('ini.read', {})) as ReadAnswer
  const view = (readAnswer.views as { priorityText: string | null }[])[0]
  const shown = view.priorityText

  const answer = (await w.request('ini.priority.move', {
    initiative: '2026-12-21-acme-billing',
    ref: 'demands/3-report',
    how: 'first',
    shown,
  })) as WriteAnswer

  assert.deepEqual(answer, { ok: true })

  // Check priority.md starts with - demands/3-report
  const content = readFileSync(join(initDir, 'priority.md'), 'utf8')
  const bodyStart = content.indexOf('---\n', 4) + 4
  const body = content.slice(bodyStart)
  assert.ok(body.startsWith('- demands/3-report'), `Body should start with demands/3-report, got: ${body.slice(0, 50)}`)

  await w.deactivate()
})

test('ini.priority.move with stale shown returns changed: true and file unchanged', async () => {
  const { root, home, initDir } = setupFixture()
  main.setCliRunnerForTests(mockCliRunner(root))
  main.setHomeForTests(home)
  main.setClockForTests(fixedClock)

  const w = await mountWorker(main, { host: mockHostWithContext('wt-1') })

  // Read to populate known
  const readAnswer = (await w.request('ini.read', {})) as ReadAnswer
  const view = (readAnswer.views as { priorityText: string | null }[])[0]
  const originalShown = view.priorityText

  // Modify the file on disk after the read
  const originalContent = readFileSync(join(initDir, 'priority.md'), 'utf8')
  writeFileSync(join(initDir, 'priority.md'), originalContent + '- demands/2-login-form\n')
  const modifiedContent = readFileSync(join(initDir, 'priority.md'), 'utf8')

  const answer = (await w.request('ini.priority.move', {
    initiative: '2026-12-21-acme-billing',
    ref: 'demands/3-report',
    how: 'first',
    shown: originalShown,
  })) as WriteAnswer

  assert.equal(answer.ok, false)
  assert.equal(answer.changed, true)
  assert.equal(answer.message, 'The order changed since it was shown. This is the new one.')

  // File should be unchanged from modified state
  const afterContent = readFileSync(join(initDir, 'priority.md'), 'utf8')
  assert.equal(afterContent, modifiedContent)

  await w.deactivate()
})

test('ini.priority.move with ref of a done demand returns cannot be moved', async () => {
  const { root, home } = setupFixture()
  main.setCliRunnerForTests(mockCliRunner(root))
  main.setHomeForTests(home)
  main.setClockForTests(fixedClock)

  const w = await mountWorker(main, { host: mockHostWithContext('wt-1') })
  const readAnswer = (await w.request('ini.read', {})) as ReadAnswer
  const view = (readAnswer.views as { priorityText: string | null }[])[0]

  const answer = (await w.request('ini.priority.move', {
    initiative: '2026-12-21-acme-billing',
    ref: 'demands/1-invoice-export', // This is state: done
    how: 'first',
    shown: view.priorityText,
  })) as WriteAnswer

  assert.equal(answer.ok, false)
  assert.equal(answer.message, 'This item cannot be moved.')

  await w.deactivate()
})

test('ini.priority.move with ref ../x returns cannot be moved', async () => {
  const { root, home } = setupFixture()
  main.setCliRunnerForTests(mockCliRunner(root))
  main.setHomeForTests(home)
  main.setClockForTests(fixedClock)

  const w = await mountWorker(main, { host: mockHostWithContext('wt-1') })
  const readAnswer = (await w.request('ini.read', {})) as ReadAnswer
  const view = (readAnswer.views as { priorityText: string | null }[])[0]

  const answer = (await w.request('ini.priority.move', {
    initiative: '2026-12-21-acme-billing',
    ref: '../x',
    how: 'first',
    shown: view.priorityText,
  })) as WriteAnswer

  assert.equal(answer.ok, false)
  assert.equal(answer.message, 'This item cannot be moved.')

  await w.deactivate()
})

test('ini.priority.move with how: sideways rejects with invalid_params', async () => {
  const { root, home } = setupFixture()
  main.setCliRunnerForTests(mockCliRunner(root))
  main.setHomeForTests(home)
  main.setClockForTests(fixedClock)

  const w = await mountWorker(main, { host: mockHostWithContext('wt-1') })
  const readAnswer = (await w.request('ini.read', {})) as ReadAnswer
  const view = (readAnswer.views as { priorityText: string | null }[])[0]

  await assert.rejects(
    () =>
      w.request('ini.priority.move', {
        initiative: '2026-12-21-acme-billing',
        ref: 'demands/3-report',
        how: 'sideways',
        shown: view.priorityText,
      }),
    (err: Error & { code?: string }) => {
      assert.equal(err.code, 'invalid_params')
      return true
    }
  )

  await w.deactivate()
})

// Test 6: Command craftar-initiatives.open
test('craftar-initiatives.open makes exactly one CLI call', async () => {
  const { root, home } = setupFixture()
  const calls: string[][] = []
  const trackingRunner: CliRunner = async (args) => {
    calls.push(args)
    if (args[0] === 'worktree' && args[1] === 'ps') {
      return {
        worktrees: [
          {
            address: { worktree: 'wt-1' },
            hostId: 'local',
            path: join(root, 'projects/acme-api'),
            branch: 'refs/heads/feat/login-form',
          },
        ],
      }
    }
    if (args[0] === 'plugin' && args[1] === 'open') {
      return { opened: true }
    }
    return {}
  }
  main.setCliRunnerForTests(trackingRunner)
  main.setHomeForTests(home)

  const w = await mountWorker(main, { host: mockHostWithContext('wt-1') })

  // Clear any calls from activation
  calls.length = 0

  const result = await w.command('craftar-initiatives.open', {})

  assert.equal(result, 'Opened.')
  assert.equal(calls.length, 1)
  assert.deepEqual(calls[0], ['plugin', 'open', 'local.craftar-initiatives', '--panel', 'initiatives'])

  await w.deactivate()
})

test('craftar-initiatives.open returns Could not open the panel. on failure', async () => {
  const { root, home } = setupFixture()
  const failRunner: CliRunner = async (args) => {
    if (args[0] === 'plugin' && args[1] === 'open') {
      throw new Error('No window')
    }
    return {}
  }
  main.setCliRunnerForTests(failRunner)
  main.setHomeForTests(home)

  const w = await mountWorker(main, { host: mockHostWithContext('wt-1') })
  const result = await w.command('craftar-initiatives.open', {})

  assert.equal(result, 'Could not open the panel.')

  await w.deactivate()
})

// Test 7: No answer or log line ever contains the pasted text or the link
test('no answer or log contains pasted text or link', async () => {
  const { root, home } = setupFixture()
  main.setCliRunnerForTests(mockCliRunner(root))
  main.setHomeForTests(home)
  main.setClockForTests(fixedClock)

  const w = await mountWorker(main, { host: mockHostWithContext('wt-1') })

  const secretText = 'SECRET_USER_DATA_12345'
  const secretLink = 'https://secret.example/private-link'

  // Read first
  const readAnswer = await w.request('ini.read', {})
  const view = ((readAnswer as ReadAnswer).views as { priorityText: string | null }[])[0]

  // Add a backlog item with secret text and link
  const addAnswer = await w.request('ini.backlog.add', {
    initiative: '2026-12-21-acme-billing',
    text: secretText,
    link: secretLink,
  })

  // Check all answers don't contain the secrets
  const answers = [readAnswer, addAnswer]
  for (const answer of answers) {
    const json = JSON.stringify(answer)
    assert.ok(!json.includes(secretText), 'Answer should not contain the secret text')
    assert.ok(!json.includes(secretLink), 'Answer should not contain the secret link')
  }

  // Check logs don't contain secrets
  const logs = w.logs
  for (const log of logs) {
    const logStr = JSON.stringify(log)
    assert.ok(!logStr.includes(secretText), 'Log should not contain the secret text')
    assert.ok(!logStr.includes(secretLink), 'Log should not contain the secret link')
  }

  await w.deactivate()
})

// Test 8: stale initiative (initiative.md unreadable) refuses writes
test('ini.backlog.add with initiative.md over 256 KiB writes nothing', async () => {
  const { root, home, initDir } = setupFixture()
  main.setCliRunnerForTests(mockCliRunner(root))
  main.setHomeForTests(home)
  main.setClockForTests(fixedClock)

  const w = await mountWorker(main, { host: mockHostWithContext('wt-1') })

  // First do a read to populate known
  await w.request('ini.read', {})

  // Snapshot the backlog folder
  const { readdirSync } = await import('node:fs')
  const backlogBefore = readdirSync(join(initDir, 'backlog'))

  // Replace initiative.md with a file over 256 KiB
  writeFileSync(join(initDir, 'initiative.md'), 'x'.repeat(262145))

  const answer = (await w.request('ini.backlog.add', {
    initiative: '2026-12-21-acme-billing',
    text: 'A new demand.',
  })) as WriteAnswer

  assert.equal(answer.ok, false)
  assert.equal(answer.message, 'Not saved: initiative.md cannot be read now.')

  // Backlog folder unchanged
  const backlogAfter = readdirSync(join(initDir, 'backlog'))
  assert.deepEqual(backlogAfter, backlogBefore)

  await w.deactivate()
})

test('ini.backlog.add with initiative.md as symlink writes nothing', { skip: process.platform === 'win32' }, async () => {
  const { root, home, initDir } = setupFixture()
  main.setCliRunnerForTests(mockCliRunner(root))
  main.setHomeForTests(home)
  main.setClockForTests(fixedClock)

  const w = await mountWorker(main, { host: mockHostWithContext('wt-1') })

  // First do a read to populate known
  await w.request('ini.read', {})

  // Snapshot the backlog folder
  const { readdirSync, symlinkSync, unlinkSync } = await import('node:fs')
  const backlogBefore = readdirSync(join(initDir, 'backlog'))
  const initMdPath = join(initDir, 'initiative.md')

  // Replace initiative.md with a symlink
  unlinkSync(initMdPath)
  symlinkSync(join(initDir, 'fronts/1-module-a.md'), initMdPath)

  const answer = (await w.request('ini.backlog.add', {
    initiative: '2026-12-21-acme-billing',
    text: 'A new demand.',
  })) as WriteAnswer

  assert.equal(answer.ok, false)
  assert.equal(answer.message, 'Not saved: initiative.md cannot be read now.')

  // Backlog folder unchanged
  const backlogAfter = readdirSync(join(initDir, 'backlog'))
  assert.deepEqual(backlogAfter, backlogBefore)

  await w.deactivate()
})

test('ini.priority.move with initiative.md over 256 KiB writes nothing', async () => {
  const { root, home, initDir } = setupFixture()
  main.setCliRunnerForTests(mockCliRunner(root))
  main.setHomeForTests(home)
  main.setClockForTests(fixedClock)

  const w = await mountWorker(main, { host: mockHostWithContext('wt-1') })

  // Read to get the priorityText
  const readAnswer = (await w.request('ini.read', {})) as ReadAnswer
  const view = (readAnswer.views as { priorityText: string | null }[])[0]
  const shown = view.priorityText

  // Snapshot priority.md
  const priorityBefore = readFileSync(join(initDir, 'priority.md'), 'utf8')

  // Replace initiative.md with a file over 256 KiB
  writeFileSync(join(initDir, 'initiative.md'), 'x'.repeat(262145))

  const answer = (await w.request('ini.priority.move', {
    initiative: '2026-12-21-acme-billing',
    ref: 'demands/3-report',
    how: 'first',
    shown,
  })) as WriteAnswer

  assert.equal(answer.ok, false)
  assert.equal(answer.message, 'Not saved: initiative.md cannot be read now.')

  // priority.md unchanged
  const priorityAfter = readFileSync(join(initDir, 'priority.md'), 'utf8')
  assert.equal(priorityAfter, priorityBefore)

  await w.deactivate()
})

test('ini.priority.move with initiative.md as symlink writes nothing', { skip: process.platform === 'win32' }, async () => {
  const { root, home, initDir } = setupFixture()
  main.setCliRunnerForTests(mockCliRunner(root))
  main.setHomeForTests(home)
  main.setClockForTests(fixedClock)

  const w = await mountWorker(main, { host: mockHostWithContext('wt-1') })

  // Read to get the priorityText
  const readAnswer = (await w.request('ini.read', {})) as ReadAnswer
  const view = (readAnswer.views as { priorityText: string | null }[])[0]
  const shown = view.priorityText

  // Snapshot priority.md
  const priorityBefore = readFileSync(join(initDir, 'priority.md'), 'utf8')

  // Replace initiative.md with a symlink
  const { symlinkSync, unlinkSync } = await import('node:fs')
  const initMdPath = join(initDir, 'initiative.md')
  unlinkSync(initMdPath)
  symlinkSync(join(initDir, 'fronts/1-module-a.md'), initMdPath)

  const answer = (await w.request('ini.priority.move', {
    initiative: '2026-12-21-acme-billing',
    ref: 'demands/3-report',
    how: 'first',
    shown,
  })) as WriteAnswer

  assert.equal(answer.ok, false)
  assert.equal(answer.message, 'Not saved: initiative.md cannot be read now.')

  // priority.md unchanged
  const priorityAfter = readFileSync(join(initDir, 'priority.md'), 'utf8')
  assert.equal(priorityAfter, priorityBefore)

  await w.deactivate()
})

test('ini.priority.move with closing initiative writes nothing', async () => {
  const { root, home, initDir } = setupFixture()
  main.setCliRunnerForTests(mockCliRunner(root))
  main.setHomeForTests(home)
  main.setClockForTests(fixedClock)

  const w = await mountWorker(main, { host: mockHostWithContext('wt-1') })

  // Read to get the priorityText
  const readAnswer = (await w.request('ini.read', {})) as ReadAnswer
  const view = (readAnswer.views as { priorityText: string | null }[])[0]
  const shown = view.priorityText

  // Snapshot priority.md
  const priorityBefore = readFileSync(join(initDir, 'priority.md'), 'utf8')

  // Set the initiative to closing
  writeFileSync(
    join(initDir, 'initiative.md'),
    `---
schema: 1
kind: initiative
title: The initiative of 21 December
date: 2026-12-21
state: closing
run: 2026-12-21-acme-billing
---
Initiative body text.
`
  )

  const answer = (await w.request('ini.priority.move', {
    initiative: '2026-12-21-acme-billing',
    ref: 'demands/3-report',
    how: 'first',
    shown,
  })) as WriteAnswer

  assert.equal(answer.ok, false)
  assert.equal(answer.message, 'This initiative is closing: new items go to the next initiative.')

  // priority.md unchanged
  const priorityAfter = readFileSync(join(initDir, 'priority.md'), 'utf8')
  assert.equal(priorityAfter, priorityBefore)

  await w.deactivate()
})

test('ini.priority.move with schema 2 writes nothing', async () => {
  const { root, home, initDir } = setupFixture()
  main.setCliRunnerForTests(mockCliRunner(root))
  main.setHomeForTests(home)
  main.setClockForTests(fixedClock)

  const w = await mountWorker(main, { host: mockHostWithContext('wt-1') })

  // Read to get the priorityText
  const readAnswer = (await w.request('ini.read', {})) as ReadAnswer
  const view = (readAnswer.views as { priorityText: string | null }[])[0]
  const shown = view.priorityText

  // Snapshot priority.md
  const priorityBefore = readFileSync(join(initDir, 'priority.md'), 'utf8')

  // Set the initiative to schema 2
  writeFileSync(
    join(initDir, 'initiative.md'),
    `---
schema: 2
kind: initiative
title: The initiative of 21 December
date: 2026-12-21
state: open
run: 2026-12-21-acme-billing
---
Initiative body text.
`
  )

  const answer = (await w.request('ini.priority.move', {
    initiative: '2026-12-21-acme-billing',
    ref: 'demands/3-report',
    how: 'first',
    shown,
  })) as WriteAnswer

  assert.equal(answer.ok, false)
  assert.equal(answer.message, 'This initiative needs a newer Craftar Initiatives.')

  // priority.md unchanged
  const priorityAfter = readFileSync(join(initDir, 'priority.md'), 'utf8')
  assert.equal(priorityAfter, priorityBefore)

  await w.deactivate()
})

test('ini.priority.move refuses when a listed demand is a symlink with no cache', { skip: process.platform === 'win32' }, async () => {
  // This tests the case where a demand file listed in priority.md is a symlink
  // and has never been read successfully (no cache), so the move should be refused.
  const home = tempDir()
  const root = join(home, 'root')
  mkdirSync(root)
  mkdirSync(join(root, '.git'))

  // Create initiative folder
  const initDir = join(root, 'docs/initiatives/2026-12-21-acme-billing')
  mkdirSync(initDir, { recursive: true })
  mkdirSync(join(initDir, 'fronts'))
  mkdirSync(join(initDir, 'demands'))
  mkdirSync(join(initDir, 'backlog'))

  // initiative.md
  writeFileSync(
    join(initDir, 'initiative.md'),
    `---
schema: 1
kind: initiative
title: Test initiative
date: 2026-12-21
state: open
---
`
  )

  // Create a valid demand that IS readable
  writeFileSync(
    join(initDir, 'demands/1-valid.md'),
    `---
kind: demand
title: Valid Demand
front: none
state: queued
---
`
  )

  // Create a symlink demand (unreadable from the start)
  const { symlinkSync } = await import('node:fs')
  symlinkSync('/nonexistent/target', join(initDir, 'demands/2-broken.md'))

  // priority.md lists the symlink demand
  const priorityContent = `---
schema: 1
kind: priority
updated: 2026-12-21T09:00:00Z
by: plugin
---
- demands/1-valid
- demands/2-broken
`
  writeFileSync(join(initDir, 'priority.md'), priorityContent)

  // Create worktree
  mkdirSync(join(root, 'projects/acme-api/.git'), { recursive: true })

  const runner: CliRunner = async (args) => {
    if (args[0] === 'worktree' && args[1] === 'ps') {
      return {
        worktrees: [
          {
            address: { worktree: 'wt-1' },
            hostId: 'local',
            path: join(root, 'projects/acme-api'),
            branch: 'refs/heads/feat/login-form',
          },
        ],
      }
    }
    return {}
  }

  main.setCliRunnerForTests(runner)
  main.setHomeForTests(home)
  main.setClockForTests(fixedClock)

  const w = await mountWorker(main, { host: mockHostWithContext('wt-1') })

  // Read to get the priorityText (this is the FIRST read, so no cache for the broken demand)
  const readAnswer = (await w.request('ini.read', {})) as ReadAnswer
  assert.equal(readAnswer.state, 'ok')
  const view = (readAnswer.views as { priorityText: string | null }[])[0]
  const shown = view.priorityText

  // Snapshot priority.md bytes
  const priorityBefore = readFileSync(join(initDir, 'priority.md'))

  // Try to move the valid demand
  const answer = (await w.request('ini.priority.move', {
    initiative: '2026-12-21-acme-billing',
    ref: 'demands/1-valid',
    how: 'first',
    shown,
  })) as WriteAnswer

  assert.equal(answer.ok, false)
  assert.equal(answer.message, 'Not moved: a listed item cannot be read now.')

  // priority.md bytes unchanged
  const priorityAfter = readFileSync(join(initDir, 'priority.md'))
  assert.deepEqual(priorityAfter, priorityBefore)

  await w.deactivate()
})

test('ini.backlog.add with paused initiative succeeds', async () => {
  const { root, home, initDir } = setupFixture()
  main.setCliRunnerForTests(mockCliRunner(root))
  main.setHomeForTests(home)

  // Use a different hex to avoid collision with existing backlog item
  const addClock: Clock = {
    now: () => new Date('2026-12-21T09:01:00.123Z'),
    hex6: () => 'e1e2e3',
  }
  main.setClockForTests(addClock)

  const w = await mountWorker(main, { host: mockHostWithContext('wt-1') })

  // First do a read to populate known
  await w.request('ini.read', {})

  // Set the initiative to paused
  writeFileSync(
    join(initDir, 'initiative.md'),
    `---
schema: 1
kind: initiative
title: The initiative of 21 December
date: 2026-12-21
state: paused
run: 2026-12-21-acme-billing
---
Initiative body text.
`
  )

  const answer = (await w.request('ini.backlog.add', {
    initiative: '2026-12-21-acme-billing',
    text: 'A new demand.',
  })) as WriteAnswer

  assert.deepEqual(answer, { ok: true, id: '20261221090100-e1e2e3' })

  await w.deactivate()
})

test('ini.backlog.add in closing also asserts backlog listing unchanged', async () => {
  const { root, home, initDir } = setupFixture()
  main.setCliRunnerForTests(mockCliRunner(root))
  main.setHomeForTests(home)
  main.setClockForTests(fixedClock)

  const w = await mountWorker(main, { host: mockHostWithContext('wt-1') })

  // First do a read to populate known
  await w.request('ini.read', {})

  // Snapshot the backlog folder
  const { readdirSync } = await import('node:fs')
  const backlogBefore = readdirSync(join(initDir, 'backlog'))

  // Set the initiative to closing
  writeFileSync(
    join(initDir, 'initiative.md'),
    `---
schema: 1
kind: initiative
title: The initiative of 21 December
date: 2026-12-21
state: closing
run: 2026-12-21-acme-billing
---
Initiative body text.
`
  )

  const answer = (await w.request('ini.backlog.add', {
    initiative: '2026-12-21-acme-billing',
    text: 'A new demand.',
  })) as WriteAnswer

  assert.equal(answer.ok, false)
  assert.equal(answer.message, 'This initiative is closing: new items go to the next initiative.')

  // Backlog folder unchanged
  const backlogAfter = readdirSync(join(initDir, 'backlog'))
  assert.deepEqual(backlogAfter, backlogBefore)

  await w.deactivate()
})

test('ini.backlog.add in schema 2 also asserts backlog listing unchanged', async () => {
  const { root, home, initDir } = setupFixture()
  main.setCliRunnerForTests(mockCliRunner(root))
  main.setHomeForTests(home)
  main.setClockForTests(fixedClock)

  const w = await mountWorker(main, { host: mockHostWithContext('wt-1') })

  // First do a read to populate known
  await w.request('ini.read', {})

  // Snapshot the backlog folder
  const { readdirSync } = await import('node:fs')
  const backlogBefore = readdirSync(join(initDir, 'backlog'))

  // Set the initiative to schema 2
  writeFileSync(
    join(initDir, 'initiative.md'),
    `---
schema: 2
kind: initiative
title: The initiative of 21 December
date: 2026-12-21
state: open
run: 2026-12-21-acme-billing
---
Initiative body text.
`
  )

  const answer = (await w.request('ini.backlog.add', {
    initiative: '2026-12-21-acme-billing',
    text: 'A new demand.',
  })) as WriteAnswer

  assert.equal(answer.ok, false)
  assert.equal(answer.message, 'This initiative needs a newer Craftar Initiatives.')

  // Backlog folder unchanged
  const backlogAfter = readdirSync(join(initDir, 'backlog'))
  assert.deepEqual(backlogAfter, backlogBefore)

  await w.deactivate()
})

// Test 9: known cleared on any read
test('after ok read then none read, ini.backlog.add with the earlier id is refused and writes nothing', async () => {
  const { root, home, initDir } = setupFixture()
  let callCount = 0
  
  // Runner that returns ok on first call, then no worktrees after
  const changingRunner: CliRunner = async (args) => {
    if (args[0] === 'worktree' && args[1] === 'ps') {
      callCount++
      if (callCount === 1) {
        return {
          worktrees: [
            {
              address: { worktree: 'wt-1' },
              hostId: 'local',
              path: join(root, 'projects/acme-api'),
              branch: 'refs/heads/feat/login-form',
            },
          ],
        }
      }
      // Second call: return empty worktrees
      return { worktrees: [] }
    }
    return {}
  }
  
  main.setCliRunnerForTests(changingRunner)
  main.setHomeForTests(home)
  main.setClockForTests(fixedClock)

  const w = await mountWorker(main, { host: mockHostWithContext('wt-1') })

  // First read (ok)
  const readAnswer1 = (await w.request('ini.read', {})) as ReadAnswer
  assert.equal(readAnswer1.state, 'ok')

  // Snapshot the backlog folder
  const { readdirSync } = await import('node:fs')
  const backlogBefore = readdirSync(join(initDir, 'backlog'))

  // Second read (none because no matching worktree)
  const readAnswer2 = (await w.request('ini.read', {})) as ReadAnswer
  assert.equal(readAnswer2.state, 'none')

  // Try to add with the earlier id: should be refused
  const answer = (await w.request('ini.backlog.add', {
    initiative: '2026-12-21-acme-billing',
    text: 'A new demand.',
  })) as WriteAnswer

  assert.equal(answer.ok, false)
  assert.equal(answer.message, 'This initiative is no longer shown. Read again.')

  // Backlog folder unchanged
  const backlogAfter = readdirSync(join(initDir, 'backlog'))
  assert.deepEqual(backlogAfter, backlogBefore)

  await w.deactivate()
})

test('ini.backlog.add with id shaped as path ../x is refused and writes nothing', async () => {
  const { root, home, initDir } = setupFixture()
  main.setCliRunnerForTests(mockCliRunner(root))
  main.setHomeForTests(home)
  main.setClockForTests(fixedClock)

  const w = await mountWorker(main, { host: mockHostWithContext('wt-1') })

  // First do a read to populate known
  await w.request('ini.read', {})

  // Snapshot the backlog folder
  const { readdirSync } = await import('node:fs')
  const backlogBefore = readdirSync(join(initDir, 'backlog'))

  const answer = (await w.request('ini.backlog.add', {
    initiative: '../x',
    text: 'A new demand.',
  })) as WriteAnswer

  assert.equal(answer.ok, false)
  assert.equal(answer.message, 'This initiative is no longer shown. Read again.')

  // Backlog folder unchanged
  const backlogAfter = readdirSync(join(initDir, 'backlog'))
  assert.deepEqual(backlogAfter, backlogBefore)

  await w.deactivate()
})

test('ini.backlog.add with id shaped as path /tmp/x is refused and writes nothing', async () => {
  const { root, home, initDir } = setupFixture()
  main.setCliRunnerForTests(mockCliRunner(root))
  main.setHomeForTests(home)
  main.setClockForTests(fixedClock)

  const w = await mountWorker(main, { host: mockHostWithContext('wt-1') })

  // First do a read to populate known
  await w.request('ini.read', {})

  // Snapshot the backlog folder
  const { readdirSync } = await import('node:fs')
  const backlogBefore = readdirSync(join(initDir, 'backlog'))

  const answer = (await w.request('ini.backlog.add', {
    initiative: '/tmp/x',
    text: 'A new demand.',
  })) as WriteAnswer

  assert.equal(answer.ok, false)
  assert.equal(answer.message, 'This initiative is no longer shown. Read again.')

  // Backlog folder unchanged
  const backlogAfter = readdirSync(join(initDir, 'backlog'))
  assert.deepEqual(backlogAfter, backlogBefore)

  await w.deactivate()
})

test('no answer after add contains the pasted text or link', async () => {
  const { root, home, initDir } = setupFixture()
  main.setCliRunnerForTests(mockCliRunner(root))
  main.setHomeForTests(home)
  
  // Use a different hex to avoid collision
  const addClock: Clock = {
    now: () => new Date('2026-12-21T09:01:00.123Z'),
    hex6: () => 'f1f2f3',
  }
  main.setClockForTests(addClock)

  const w = await mountWorker(main, { host: mockHostWithContext('wt-1') })

  const secretText = 'SECRET_DATA_XYZ_12345'
  const secretLink = 'https://secret.example/private-data'

  // Read first
  const readAnswer1 = await w.request('ini.read', {})

  // Add a backlog item with secret text and link
  const addAnswer = await w.request('ini.backlog.add', {
    initiative: '2026-12-21-acme-billing',
    text: secretText,
    link: secretLink,
  }) as WriteAnswer

  assert.equal(addAnswer.ok, true)

  // Check that the add answer does not echo the pasted text or link
  const addJson = JSON.stringify(addAnswer)
  assert.ok(!addJson.includes(secretText), 'add answer should not contain the secret text')
  assert.ok(!addJson.includes(secretLink), 'add answer should not contain the secret link')

  // Check that the first read answer (before add) doesn't contain the secrets
  const readJson1 = JSON.stringify(readAnswer1)
  assert.ok(!readJson1.includes(secretText), 'first read answer should not contain the secret text')
  assert.ok(!readJson1.includes(secretLink), 'first read answer should not contain the secret link')

  await w.deactivate()
})

test('two ini.backlog.add started without awaiting: second runs after first (write lock)', async () => {
  const { root, home } = setupFixture()
  main.setCliRunnerForTests(mockCliRunner(root))
  main.setHomeForTests(home)

  // Use a clock that increments the hex to avoid duplicate id
  let counter = 0
  const incClock: Clock = {
    now: () => new Date('2026-12-21T09:03:00.123Z'),
    hex6: () => {
      counter++
      return 'd' + counter.toString(16).padStart(5, '0')
    },
  }
  main.setClockForTests(incClock)

  const w = await mountWorker(main, { host: mockHostWithContext('wt-1') })
  await w.request('ini.read', {})

  // Fire two requests without awaiting: they run in sequence due to writeLock
  const p1 = w.request('ini.backlog.add', { initiative: '2026-12-21-acme-billing', text: 'First item.' })
  const p2 = w.request('ini.backlog.add', { initiative: '2026-12-21-acme-billing', text: 'Second item.' })

  const [r1, r2] = await Promise.all([p1, p2]) as [WriteAnswer, WriteAnswer]

  // Both should succeed: the second waited for the first to release the lock
  assert.equal(r1.ok, true, 'first request succeeded')
  assert.equal(r2.ok, true, 'second request succeeded')
  assert.ok(r1.id !== r2.id, 'different ids')

  await w.deactivate()
})

test('schema 0 makes initiative.md unreadable and both writes refuse', async () => {
  const { root, home, initDir } = setupFixture()
  main.setCliRunnerForTests(mockCliRunner(root))
  main.setHomeForTests(home)
  main.setClockForTests(fixedClock)
  writeFileSync(
    join(initDir, 'initiative.md'),
    '---\nschema: 0\nkind: initiative\ntitle: Zero\ndate: 2026-12-21\nstate: open\nrun: 2026-12-21-acme-billing\n---\n'
  )
  const w = await mountWorker(main, { host: mockHostWithContext('wt-1') })
  const readAnswer = (await w.request('ini.read', {})) as ReadAnswer
  const view = (readAnswer.views as { writable: unknown; priorityText: string | null }[])[0]
  assert.notEqual(view.writable, true)
  assert.notEqual(view.writable, 'paused')
  const { readdirSync } = await import('node:fs')
  const backlogBefore = readdirSync(join(initDir, 'backlog'))
  const priorityBefore = readFileSync(join(initDir, 'priority.md'), 'utf8')
  const add = (await w.request('ini.backlog.add', { initiative: '2026-12-21-acme-billing', text: 'X.' })) as WriteAnswer
  const move = (await w.request('ini.priority.move', {
    initiative: '2026-12-21-acme-billing', ref: 'demands/3-report', how: 'first', shown: view.priorityText,
  })) as WriteAnswer
  assert.equal(add.ok, false)
  assert.equal(move.ok, false)
  assert.deepEqual(readdirSync(join(initDir, 'backlog')), backlogBefore)
  assert.equal(readFileSync(join(initDir, 'priority.md'), 'utf8'), priorityBefore)
  await w.deactivate()
})

for (const initiative of ['2026-12-21-other', '../x', '/tmp/x']) {
  test(`ini.priority.move with never shown id ${initiative} is refused and writes nothing`, async () => {
    const { root, home, initDir } = setupFixture()
    main.setCliRunnerForTests(mockCliRunner(root))
    main.setHomeForTests(home)
    main.setClockForTests(fixedClock)
    const w = await mountWorker(main, { host: mockHostWithContext('wt-1') })
    const readAnswer = (await w.request('ini.read', {})) as ReadAnswer
    const shown = (readAnswer.views as { priorityText: string | null }[])[0].priorityText
    const before = readFileSync(join(initDir, 'priority.md'), 'utf8')
    const answer = (await w.request('ini.priority.move', { initiative, ref: 'demands/3-report', how: 'first', shown })) as WriteAnswer
    assert.equal(answer.ok, false)
    assert.equal(readFileSync(join(initDir, 'priority.md'), 'utf8'), before)
    await w.deactivate()
  })
}

test('after ok read then none read, ini.priority.move with the earlier id is refused and writes nothing', async () => {
  const { root, home, initDir } = setupFixture()
  let calls = 0
  main.setCliRunnerForTests(async (args) => {
    if (args[0] === 'worktree' && args[1] === 'ps') {
      calls++
      if (calls === 1) {
        return { worktrees: [{ address: { worktree: 'wt-1' }, hostId: 'local', path: join(root, 'projects/acme-api'), branch: 'refs/heads/feat/login-form' }] }
      }
      return { worktrees: [] }
    }
    return {}
  })
  main.setHomeForTests(home)
  main.setClockForTests(fixedClock)
  const w = await mountWorker(main, { host: mockHostWithContext('wt-1') })
  const first = (await w.request('ini.read', {})) as ReadAnswer
  const shown = (first.views as { priorityText: string | null }[])[0].priorityText
  const second = (await w.request('ini.read', {})) as ReadAnswer
  assert.equal(second.state, 'none')
  const before = readFileSync(join(initDir, 'priority.md'), 'utf8')
  const answer = (await w.request('ini.priority.move', {
    initiative: '2026-12-21-acme-billing', ref: 'demands/3-report', how: 'first', shown,
  })) as WriteAnswer
  assert.equal(answer.ok, false)
  assert.equal(answer.message, 'This initiative is no longer shown. Read again.')
  assert.equal(readFileSync(join(initDir, 'priority.md'), 'utf8'), before)
  await w.deactivate()
})

// A link that took the place of the initiative folder, or of a folder above it, is never read through
function swapForLink(target: string, linkTo: string): void {
  renameSync(target, `${target}.moved`)
  symlinkSync(linkTo, target)
}

function closingCopy(home: string, initDir: string): string {
  const copy = join(home, 'closing-copy')
  cpSync(initDir, copy, { recursive: true })
  writeFileSync(
    join(copy, 'initiative.md'),
    '---\nschema: 1\nkind: initiative\ntitle: Elsewhere\ndate: 2026-12-21\nstate: closing\nrun: 2026-12-21-acme-billing\n---\n'
  )
  return copy
}

for (const level of ['initiative', 'initiatives', 'docs'] as const) {
  for (const press of ['ini.backlog.add', 'ini.priority.move'] as const) {
    test(`${press} refuses when the ${level} folder became a link after the read, reading nothing through it`, { skip: process.platform === 'win32' }, async () => {
      const { root, home, initDir } = setupFixture()
      main.setCliRunnerForTests(mockCliRunner(root))
      main.setHomeForTests(home)
      main.setClockForTests(fixedClock)
      const w = await mountWorker(main, { host: mockHostWithContext('wt-1') })
      const readAnswer = (await w.request('ini.read', {})) as ReadAnswer
      const shown = (readAnswer.views as { priorityText: string | null }[])[0].priorityText

      if (level === 'initiative') {
        swapForLink(initDir, closingCopy(home, initDir))
      } else {
        const target = level === 'initiatives' ? join(root, 'docs/initiatives') : join(root, 'docs')
        const copy = join(home, `${level}-copy`)
        cpSync(target, copy, { recursive: true })
        const inCopy = level === 'initiatives' ? join(copy, '2026-12-21-acme-billing') : join(copy, 'initiatives/2026-12-21-acme-billing')
        writeFileSync(
          join(inCopy, 'initiative.md'),
          '---\nschema: 1\nkind: initiative\ntitle: Elsewhere\ndate: 2026-12-21\nstate: closing\nrun: 2026-12-21-acme-billing\n---\n'
        )
        swapForLink(target, copy)
      }

      const answer = (press === 'ini.backlog.add'
        ? await w.request(press, { initiative: '2026-12-21-acme-billing', text: 'X.' })
        : await w.request(press, { initiative: '2026-12-21-acme-billing', ref: 'demands/3-report', how: 'first', shown })) as WriteAnswer
      assert.deepEqual(answer, { ok: false, message: 'The initiative folder is gone.' })
      await w.deactivate()
    })
  }
}

test('a stale priority.md: moves are not offered, the initiative is not marked, and a move is refused', async () => {
  const { root, home, initDir } = setupFixture()
  main.setCliRunnerForTests(mockCliRunner(root))
  main.setHomeForTests(home)
  main.setClockForTests(fixedClock)
  const w = await mountWorker(main, { host: mockHostWithContext('wt-1') })
  await w.request('ini.read', {})
  // Half written: the last good read is shown
  writeFileSync(join(initDir, 'priority.md'), '---\nschema: 1\nkind: prio')
  const before = readFileSync(join(initDir, 'priority.md'), 'utf8')
  const readAnswer = (await w.request('ini.read', {})) as ReadAnswer
  const view = (readAnswer.views as { priorityWritable: boolean; priorityStale?: boolean; initiative: { stale: boolean }; priorityText: string | null }[])[0]
  assert.equal(view.priorityWritable, false)
  assert.equal(view.priorityStale, true)
  assert.equal(view.initiative.stale, false)
  const answer = (await w.request('ini.priority.move', {
    initiative: '2026-12-21-acme-billing', ref: 'demands/3-report', how: 'first', shown: view.priorityText,
  })) as WriteAnswer
  assert.deepEqual(answer, { ok: false, message: 'Not moved: priority.md is being written.' })
  assert.equal(readFileSync(join(initDir, 'priority.md'), 'utf8'), before)
  await w.deactivate()
})

test('a listed demand that cannot be read shows as unreadable by its file name, not gone', { skip: process.platform === 'win32' }, async () => {
  const { root, home, initDir } = setupFixture()
  main.setCliRunnerForTests(mockCliRunner(root))
  main.setHomeForTests(home)
  main.setClockForTests(fixedClock)
  // Before any read, so no last good read exists
  renameSync(join(initDir, 'demands/3-report.md'), join(home, '3-report.md'))
  symlinkSync(join(home, '3-report.md'), join(initDir, 'demands/3-report.md'))
  const w = await mountWorker(main, { host: mockHostWithContext('wt-1') })
  const readAnswer = (await w.request('ini.read', {})) as ReadAnswer
  const rows = (readAnswer.views as { priority: { ref: string; kind: string; file?: string; movable: boolean }[] }[])[0].priority
  const row = rows.find((r) => r.ref === 'demands/3-report')
  assert.deepEqual(row && { kind: row.kind, file: row.file, movable: row.movable }, { kind: 'unreadable', file: 'demands/3-report.md', movable: false })
  await w.deactivate()
})

test('a demands folder swapped for a link is unreadable, and a move is refused without dropping its items', { skip: process.platform === 'win32' }, async () => {
  const { root, home, initDir } = setupFixture()
  main.setCliRunnerForTests(mockCliRunner(root))
  main.setHomeForTests(home)
  main.setClockForTests(fixedClock)
  cpSync(join(initDir, 'demands'), join(home, 'demands-copy'), { recursive: true })
  renameSync(join(initDir, 'demands'), join(home, 'demands-moved'))
  symlinkSync(join(home, 'demands-copy'), join(initDir, 'demands'))
  const w = await mountWorker(main, { host: mockHostWithContext('wt-1') })
  const readAnswer = (await w.request('ini.read', {})) as ReadAnswer
  const view = (readAnswer.views as { unreadable: { file: string }[]; priorityText: string | null; priority: { ref: string }[] }[])[0]
  assert.ok(view.unreadable.some((u) => u.file === 'demands/'), 'the linked folder is listed as unreadable')
  const before = readFileSync(join(initDir, 'priority.md'), 'utf8')
  const movable = view.priority.find((r) => r.ref.startsWith('backlog/'))?.ref ?? 'demands/3-report'
  const answer = (await w.request('ini.priority.move', {
    initiative: '2026-12-21-acme-billing', ref: movable, how: 'first', shown: view.priorityText,
  })) as WriteAnswer
  assert.equal(answer.ok, false)
  assert.equal(readFileSync(join(initDir, 'priority.md'), 'utf8'), before)
  await w.deactivate()
})

test('a demands folder that cannot be listed after a good read: a move is refused and priority.md keeps its items', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, async () => {
  const { root, home, initDir } = setupFixture()
  main.setCliRunnerForTests(mockCliRunner(root))
  main.setHomeForTests(home)
  main.setClockForTests(fixedClock)
  const w = await mountWorker(main, { host: mockHostWithContext('wt-1') })
  await w.request('ini.read', {})
  chmodSync(join(initDir, 'demands'), 0o000)
  try {
    const readAnswer = (await w.request('ini.read', {})) as ReadAnswer
    const view = (readAnswer.views as { unreadable: { file: string }[]; priorityText: string | null }[])[0]
    assert.ok(view.unreadable.some((u) => u.file === 'demands/'), 'the folder that cannot be listed is told')
    const before = readFileSync(join(initDir, 'priority.md'), 'utf8')
    const answer = (await w.request('ini.priority.move', {
      initiative: '2026-12-21-acme-billing', ref: 'backlog/20261221090100-a3f9c2', how: 'first', shown: view.priorityText,
    })) as WriteAnswer
    assert.deepEqual(answer, { ok: false, message: 'Not moved: a listed item cannot be read now.' })
    assert.equal(readFileSync(join(initDir, 'priority.md'), 'utf8'), before)
  } finally {
    chmodSync(join(initDir, 'demands'), 0o755)
  }
  await w.deactivate()
})

test('a listed backlog item turned into a demand that cannot be read: not gone, and a move is refused', { skip: process.platform === 'win32' }, async () => {
  const { root, home, initDir } = setupFixture()
  main.setCliRunnerForTests(mockCliRunner(root))
  main.setHomeForTests(home)
  main.setClockForTests(fixedClock)
  // The coordinator triaged the backlog item into demand 4-triaged, whose file is now a link
  renameSync(join(initDir, 'backlog/20261221090100-a3f9c2.md'), join(home, 'triaged-backlog.md'))
  writeFileSync(
    join(home, '4-triaged.md'),
    '---\nkind: demand\ntitle: Triaged\nfront: 1-module-a\nstate: queued\nfrom: backlog/20261221090100-a3f9c2\n---\n'
  )
  symlinkSync(join(home, '4-triaged.md'), join(initDir, 'demands/4-triaged.md'))
  const w = await mountWorker(main, { host: mockHostWithContext('wt-1') })
  const readAnswer = (await w.request('ini.read', {})) as ReadAnswer
  const view = (readAnswer.views as { priority: { ref: string; kind: string }[]; priorityText: string | null }[])[0]
  const row = view.priority.find((r) => r.ref === 'backlog/20261221090100-a3f9c2')
  assert.equal(row?.kind, 'unreadable')
  const before = readFileSync(join(initDir, 'priority.md'), 'utf8')
  const answer = (await w.request('ini.priority.move', {
    initiative: '2026-12-21-acme-billing', ref: 'demands/3-report', how: 'down', shown: view.priorityText,
  })) as WriteAnswer
  assert.deepEqual(answer, { ok: false, message: 'Not moved: a listed item cannot be read now.' })
  assert.equal(readFileSync(join(initDir, 'priority.md'), 'utf8'), before)
  await w.deactivate()
})

test('a stray file under demands/ whose name is not an id holds no move and makes no listed item unreadable', async () => {
  const { root, home, initDir } = setupFixture()
  main.setCliRunnerForTests(mockCliRunner(root))
  main.setHomeForTests(home)
  main.setClockForTests(fixedClock)
  writeFileSync(join(initDir, 'demands/Notes.md'), 'Not a demand.\n')
  // The listed backlog item is gone and became no demand: it is gone, not unreadable
  renameSync(join(initDir, 'backlog/20261221090100-a3f9c2.md'), join(home, 'gone.md'))
  const w = await mountWorker(main, { host: mockHostWithContext('wt-1') })
  const readAnswer = (await w.request('ini.read', {})) as ReadAnswer
  const view = (readAnswer.views as { priority: { ref: string; kind: string }[]; priorityText: string | null }[])[0]
  assert.equal(view.priority.find((r) => r.ref === 'backlog/20261221090100-a3f9c2')?.kind, 'gone')
  const answer = (await w.request('ini.priority.move', {
    initiative: '2026-12-21-acme-billing', ref: 'demands/3-report', how: 'first', shown: view.priorityText,
  })) as WriteAnswer
  assert.deepEqual(answer, { ok: true })
  await w.deactivate()
})

test('a gone listed backlog item with another demand unreadable names demands/, not that file', { skip: process.platform === 'win32' }, async () => {
  const { root, home, initDir } = setupFixture()
  main.setCliRunnerForTests(mockCliRunner(root))
  main.setHomeForTests(home)
  main.setClockForTests(fixedClock)
  renameSync(join(initDir, 'backlog/20261221090100-a3f9c2.md'), join(home, 'gone.md'))
  writeFileSync(join(home, '5-other.md'), '---\nkind: demand\ntitle: Other\nfront: 1-module-a\nstate: queued\n---\n')
  symlinkSync(join(home, '5-other.md'), join(initDir, 'demands/5-other.md'))
  const w = await mountWorker(main, { host: mockHostWithContext('wt-1') })
  const readAnswer = (await w.request('ini.read', {})) as ReadAnswer
  const rows = (readAnswer.views as { priority: { ref: string; kind: string; file?: string }[] }[])[0].priority
  const row = rows.find((r) => r.ref === 'backlog/20261221090100-a3f9c2')
  assert.deepEqual(row && { kind: row.kind, file: row.file }, { kind: 'unreadable', file: 'demands/' })
  await w.deactivate()
})

// Reads whose `worktree ps` the test answers by hand, one resolver per read
function heldReads(): { runner: CliRunner; held: ((v: unknown) => void)[]; waiting: (n: number) => Promise<void> } {
  const held: ((v: unknown) => void)[] = []
  const runner: CliRunner = () => new Promise((resolve) => held.push(resolve))
  const waiting = async (n: number): Promise<void> => {
    for (let i = 0; i < 1000 && held.length < n; i++) await new Promise((r) => setImmediate(r))
    assert.equal(held.length, n, `${n} reads should be waiting on worktree ps`)
  }
  return { runner, held, waiting }
}

const ACME = '2026-12-21-acme-billing'
const OTHER = '2026-12-20-acme-site'
const GONE = 'This initiative is no longer shown. Read again.'

/** A second root in the same home, holding one other initiative. */
function writeOtherRoot(home: string): string {
  const root = join(home, 'other')
  mkdirSync(join(root, '.git'), { recursive: true })
  const dir = join(root, 'docs/initiatives', OTHER)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'initiative.md'), '---\nschema: 1\nkind: initiative\ntitle: Site\ndate: 2026-12-20\nstate: open\n---\n')
  return root
}

const rowAt = (path: string): unknown => ({
  worktrees: [{ address: { worktree: 'wt-1' }, hostId: 'local', path, branch: 'refs/heads/feat/login-form' }],
})

test('ini.read sends no text of any item, and keeps a backlog item label', async () => {
  const { root, home } = setupFixture()
  main.setCliRunnerForTests(mockCliRunner(root))
  main.setHomeForTests(home)
  const w = await mountWorker(main, { host: mockHostWithContext('wt-1') })
  const answer = (await w.request('ini.read', {})) as ReadAnswer
  const json = JSON.stringify(answer)
  for (const text of ['Initiative body text.', 'Front A body.', 'Demand 1 body.', 'Plan body.']) {
    assert.ok(!json.includes(text), `ini.read should not send "${text}"`)
  }
  assert.ok(!json.includes('"body"'), 'no body key')
  const view = answer.views![0] as { backlog: { label: string }[] }
  assert.equal(view.backlog[0].label, 'Backlog body.')
  await w.deactivate()
})

test('a press is accepted while the next read still runs', async () => {
  const { root, home } = setupFixture()
  const { runner, held, waiting } = heldReads()
  main.setCliRunnerForTests(mockCliRunner(root))
  main.setHomeForTests(home)
  const w = await mountWorker(main, { host: mockHostWithContext('wt-1') })
  await w.request('ini.read', {})
  main.setCliRunnerForTests(runner)
  const second = w.request('ini.read', {})
  await waiting(1)
  const saved = (await w.request('ini.backlog.add', { initiative: ACME, text: 'x' })) as WriteAnswer
  assert.deepEqual([saved.ok, saved.message], [true, undefined])
  held[0]({ worktrees: [] })
  await second
  await w.deactivate()
})

test('two reads at once: the later one wins, whichever answers last', async () => {
  const { root, home } = setupFixture()
  const other = writeOtherRoot(home)
  const { runner, held, waiting } = heldReads()
  main.setCliRunnerForTests(runner)
  main.setHomeForTests(home)
  const w = await mountWorker(main, { host: mockHostWithContext('wt-1') })
  const first = w.request('ini.read', {})
  await waiting(1)
  const second = w.request('ini.read', {})
  await waiting(2)
  held[1](rowAt(join(root, 'projects/acme-api')))
  assert.equal(((await second) as ReadAnswer).state, 'ok')
  held[0](rowAt(other))
  assert.equal(((await first) as ReadAnswer).state, 'ok')
  const late = (await w.request('ini.backlog.add', { initiative: OTHER, text: 'x' })) as WriteAnswer
  assert.equal(late.message, GONE)
  const saved = (await w.request('ini.backlog.add', { initiative: ACME, text: 'x' })) as WriteAnswer
  assert.equal(saved.ok, true)
  await w.deactivate()
})

test('two reads at once: what the first to end showed is accepted while the other waits', async () => {
  const { root, home } = setupFixture()
  const { runner, held, waiting } = heldReads()
  main.setCliRunnerForTests(runner)
  main.setHomeForTests(home)
  const w = await mountWorker(main, { host: mockHostWithContext('wt-1') })
  const first = w.request('ini.read', {})
  await waiting(1)
  const second = w.request('ini.read', {})
  await waiting(2)
  held[0](rowAt(join(root, 'projects/acme-api')))
  await first
  const saved = (await w.request('ini.backlog.add', { initiative: ACME, text: 'x' })) as WriteAnswer
  assert.equal(saved.ok, true)
  held[1]({ worktrees: [] })
  await second
  await w.deactivate()
})

test('a failed read keeps what was shown; a read that finds none forgets it', async () => {
  const { root, home } = setupFixture()
  main.setCliRunnerForTests(mockCliRunner(root))
  main.setHomeForTests(home)
  const w = await mountWorker(main, { host: mockHostWithContext('wt-1') })
  await w.request('ini.read', {})
  main.setCliRunnerForTests(async () => {
    throw new Error('no')
  })
  assert.equal(((await w.request('ini.read', {})) as ReadAnswer).state, 'error')
  const saved = (await w.request('ini.backlog.add', { initiative: ACME, text: 'x' })) as WriteAnswer
  assert.equal(saved.ok, true)
  main.setCliRunnerForTests(async () => ({ worktrees: [] }))
  assert.equal(((await w.request('ini.read', {})) as ReadAnswer).state, 'none')
  const after = (await w.request('ini.backlog.add', { initiative: ACME, text: 'x' })) as WriteAnswer
  assert.equal(after.message, GONE)
  await w.deactivate()
})

type TextAnswer = { ok: boolean; text?: string; stale?: boolean; message?: string }

/** Every file under a folder with its bytes, to show that nothing was written. */
function snapshot(dir: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const e of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (e.isFile()) out[join(e.parentPath, e.name)] = readFileSync(join(e.parentPath, e.name), 'utf8')
  }
  return out
}

test('ini.text answers the text of one item of each kind, and writes nothing', async () => {
  const { root, home, initDir } = setupFixture()
  main.setCliRunnerForTests(mockCliRunner(root))
  main.setHomeForTests(home)
  const w = await mountWorker(main, { host: mockHostWithContext('wt-1') })
  const ask = async (ref: unknown, initiative = ACME) =>
    (await w.request('ini.text', { initiative, ref } as Record<string, JsonValue>)) as TextAnswer
  const before = snapshot(initDir)

  assert.deepEqual(await ask('initiative'), { ok: false, message: GONE }, 'nothing was shown yet')
  await w.request('ini.read', {})
  const expected: [string, string][] = [
    ['initiative', 'Initiative body text.'],
    ['fronts/1-module-a', 'Front A body.'],
    ['demands/1-invoice-export', 'Demand 1 body.'],
    ['plans/2-login-form-1', 'Plan body.'],
    ['backlog/20261221090100-a3f9c2', 'Backlog body.'],
  ]
  for (const [ref, text] of expected) {
    const a = await ask(ref)
    assert.deepEqual([a.ok, a.text?.trim(), a.stale], [true, text, false], ref)
  }
  for (const ref of ['../x', 'demands/../x', 'demands/1-invoice-export.md', 'priority', 'other/x', '', 5, null]) {
    assert.deepEqual(await ask(ref), { ok: false, message: 'This item is not shown here.' }, String(ref))
  }
  assert.deepEqual(await ask('demands/9-none'), { ok: false, message: 'This item is no longer there.' })
  assert.deepEqual(await ask('initiative', OTHER), { ok: false, message: GONE })
  assert.deepEqual(snapshot(initDir), before)
  await w.deactivate()
})

test('ini.text: a last good text is marked stale; an item never read well says it cannot be read', async () => {
  const { root, home, initDir } = setupFixture()
  main.setCliRunnerForTests(mockCliRunner(root))
  main.setHomeForTests(home)
  writeFileSync(join(initDir, 'demands/4-half.md'), '---\nkind: demand\n')
  const w = await mountWorker(main, { host: mockHostWithContext('wt-1') })
  await w.request('ini.read', {})
  const ask = async (ref: string) => (await w.request('ini.text', { initiative: ACME, ref })) as TextAnswer
  const CANNOT = { ok: false, message: 'This item cannot be read right now.' }

  assert.deepEqual(await ask('demands/4-half'), CANNOT)
  writeFileSync(join(initDir, 'demands/3-report.md'), '---\nkind: demand\n')
  const stale = await ask('demands/3-report')
  assert.deepEqual([stale.ok, stale.text?.trim(), stale.stale], [true, 'Demand 3 body.', true])

  // A folder that is a link is not read, so nothing is known about what it holds
  renameSync(join(initDir, 'plans'), join(home, 'plans-away'))
  symlinkSync(join(home, 'plans-away'), join(initDir, 'plans'))
  assert.deepEqual(await ask('plans/9-none'), CANNOT)
  await w.deactivate()
})

test('ini.text refuses an initiative that cannot be read, and one that became a link', async () => {
  const { root, home, initDir } = setupFixture()
  main.setCliRunnerForTests(mockCliRunner(root))
  main.setHomeForTests(home)
  // Never read well since the worker started: shown by its id alone
  writeFileSync(join(initDir, 'initiative.md'), '---\nkind: initiative\n')
  const w = await mountWorker(main, { host: mockHostWithContext('wt-1') })
  await w.request('ini.read', {})
  const ask = async (ref: string) => (await w.request('ini.text', { initiative: ACME, ref })) as TextAnswer

  for (const ref of ['initiative', 'demands/3-report', 'demands/9-none']) {
    assert.deepEqual(await ask(ref), { ok: false, message: 'This initiative cannot be read right now.' }, ref)
  }
  renameSync(initDir, join(home, 'away'))
  symlinkSync(join(home, 'away'), initDir)
  assert.deepEqual(await ask('initiative'), { ok: false, message: 'The initiative folder is gone.' })
  await w.deactivate()
})

const rootRow = (root: string) => ({ address: { worktree: 'wt-0' }, hostId: 'local', path: root, branch: 'refs/heads/main' })
const apiRow = (root: string) => ({
  address: { worktree: 'wt-1' }, hostId: 'local', path: join(root, 'projects/acme-api'), branch: 'refs/heads/feat/login-form',
})

test('ini.screen.open runs one plugin open, through the allow list, and writes nothing', { skip: process.platform === 'win32' }, async () => {
  const { root, home, initDir } = setupFixture()
  const stub = stubOrcaCli({ ps: { id: 'x', ok: true, result: { worktrees: [rootRow(root), apiRow(root)] } } })
  main.setHomeForTests(home)
  const w = await mountWorker(main, { host: mockHostWithContext('wt-1', 'acme-api', { orcaCli: stub.bin }) })
  assert.equal(((await w.request('ini.read', {})) as ReadAnswer).state, 'ok')
  const before = snapshot(initDir)
  assert.deepEqual(await w.request('ini.screen.open', { initiative: ACME }), { ok: true })
  assert.deepEqual(stub.calls(), [
    'worktree ps --limit 500 --json',
    'worktree ps --limit 500 --json',
    `plugin open local.craftar-initiatives --editor ${join(initDir, 'initiative.md')} --json`,
  ])
  assert.deepEqual(snapshot(initDir), before)
  await w.deactivate()
})

/** A worker that read the fixture, whose CLI the test then changes; `opens` counts its `plugin open`. */
async function screenSetup() {
  const { root, home, initDir } = setupFixture()
  const state = { ps: async (): Promise<unknown> => ({ worktrees: [rootRow(root), apiRow(root)] }), open: async (): Promise<unknown> => ({}), opens: 0 }
  main.setHomeForTests(home)
  main.setCliRunnerForTests(async (args) => {
    if (args[0] === 'worktree') return state.ps()
    state.opens++
    return state.open()
  })
  const w = await mountWorker(main, { host: mockHostWithContext('wt-1') })
  await w.request('ini.read', {})
  const press = async (initiative: JsonValue = ACME) => (await w.request('ini.screen.open', { initiative })) as WriteAnswer
  return { w, state, press, root, home, initDir }
}

test('ini.screen.open refuses with its reason, and never with a path', async () => {
  const { w, state, press, root, home, initDir } = await screenSetup()
  const refused = async (message: string, initiative?: JsonValue) => {
    const opens = state.opens
    assert.deepEqual(await press(initiative), { ok: false, message })
    return state.opens - opens
  }
  assert.equal(await refused(GONE, OTHER), 0)
  assert.equal(await refused(GONE, join(initDir, 'initiative.md')), 0)

  const ps = state.ps
  state.ps = async () => ({ worktrees: [apiRow(root)] })
  assert.equal(await refused('No open workspace on this computer holds this initiative.'), 0)
  state.ps = async () => { throw new Error(`no ${root}`) }
  assert.equal(await refused('Could not read the workspaces from Orca.'), 0)
  state.ps = ps

  state.open = async () => { throw new Error(`no ${root}`) }
  assert.equal(await refused('Orca did not open the screen.'), 1)
  state.open = async () => ({})
  assert.deepEqual(await press(), { ok: true }, 'a failed open leaves the next one free')

  const file = join(initDir, 'initiative.md')
  renameSync(file, join(home, 'away.md'))
  assert.equal(await refused('initiative.md cannot be read right now.'), 0)
  symlinkSync(join(home, 'away.md'), file)
  assert.equal(await refused('initiative.md cannot be read right now.'), 0)

  renameSync(initDir, join(home, 'away'))
  symlinkSync(join(home, 'away'), initDir)
  assert.equal(await refused('The initiative folder is gone.'), 0)
  await w.deactivate()
})

test('ini.screen.open refuses when Orca would open the file in a workspace that shows other initiatives', async () => {
  const { w, state, press, root, home } = await screenSetup()
  const outer = { ...rootRow(home), path: join(root, '..') }
  const WRONG = 'Orca would open this file in a workspace that does not show this initiative. Open its own repository in Orca first.'
  state.ps = async () => ({ worktrees: [apiRow(root), outer] })
  assert.deepEqual(await press(), { ok: false, message: WRONG })
  assert.equal(state.opens, 0)
  state.ps = async () => ({ worktrees: [outer, rootRow(root)] })
  assert.deepEqual(await press(), { ok: true })
  await w.deactivate()
})

test('ini.screen.open: one at a time', async () => {
  const { w, state, press } = await screenSetup()
  let end: (v: unknown) => void = () => {}
  state.open = () => new Promise((r) => { end = r })
  const first = press()
  for (let i = 0; i < 1000 && state.opens === 0; i++) await new Promise((r) => setImmediate(r))
  assert.deepEqual(await press(), { ok: false, message: 'The screen is already opening.' })
  end({})
  assert.deepEqual(await first, { ok: true })
  assert.equal(state.opens, 1)
  await w.deactivate()
})

test('ini.screen.open: an initiative that takes no write opens too', async () => {
  const { w, press, initDir } = await screenSetup()
  const file = join(initDir, 'initiative.md')
  const text = readFileSync(file, 'utf8')
  for (const changed of [text.replace('state: open', 'state: closing'), text.replace('schema: 1', 'schema: 9'), '---\nhalf']) {
    writeFileSync(file, changed)
    assert.deepEqual(await press(), { ok: true })
  }
  await w.deactivate()
})

test('ini.read carries on whom an item waits, since when, and what is delivered', async () => {
  const { root, home, initDir: dir } = setupFixture()
  const keys = 'waits-on: user\nwaits-since: 2026-12-26T17:20:00Z\n'
  const add = (file: string, lines: string) => {
    const path = join(dir, file)
    writeFileSync(path, readFileSync(path, 'utf8').replace(/\nstate: /, `\n${lines}state: `))
  }
  add('fronts/2-module-b.md', keys)
  add('demands/2-login-form.md', `${keys}delivered: https://github.com/acme/acme-api/pull/12\n`)
  main.setCliRunnerForTests(mockCliRunner(root))
  main.setHomeForTests(home)
  const w = await mountWorker(main, { host: mockHostWithContext('wt-1') })
  const answer = (await w.request('ini.read', {})) as ReadAnswer
  const { fronts } = answer.views![0] as PanelView
  const { waitsOn, waitsSince } = fronts.find((f) => f.front.id === '2-module-b')!.front
  assert.deepEqual([waitsOn, waitsSince], ['user', '2026-12-26T17:20:00Z'])
  const login = fronts.flatMap((f) => f.demands).find((d) => d.demand.id === '2-login-form')!.demand
  assert.deepEqual([login.waitsOn, login.waitsSince, login.delivered], ['user', '2026-12-26T17:20:00Z', 'https://github.com/acme/acme-api/pull/12'])
})
