// Tests for src/view.ts: view model, pure functions over Folder data.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildViews,
  backlogLabel,
  moveRef,
  type Ref,
  type PriorityRow,
  type View,
} from './view'
import type {
  Folder,
  Initiative,
  Front,
  Demand,
  Plan,
  Backlog,
  Priority,
  Unreadable,
} from './folder'

// Helper: build a minimal ok Folder
function okFolder(opts: {
  id: string
  initiative: Partial<Initiative>
  fronts?: Front[]
  demands?: Demand[]
  plans?: Plan[]
  backlog?: Backlog[]
  priority?: Partial<Priority>
  unreadable?: Unreadable[]
}): Folder & { ok: true } {
  const initBase: Initiative = {
    id: opts.id,
    dir: `/tmp/${opts.id}`,
    schema: 1,
    title: 'Test Initiative',
    date: '2026-12-20',
    state: 'open',
    body: '',
    stale: false,
    readOnly: false,
  }
  const init: Initiative = { ...initBase, ...opts.initiative }
  const prio: Priority = {
    refs: [],
    text: null,
    writable: true,
    stale: false,
    ...opts.priority,
  }
  return {
    id: opts.id,
    dir: `/tmp/${opts.id}`,
    ok: true,
    initiative: init,
    fronts: opts.fronts ?? [],
    demands: opts.demands ?? [],
    plans: opts.plans ?? [],
    backlog: opts.backlog ?? [],
    priority: prio,
    unreadable: opts.unreadable ?? [],
  }
}

// Helper: build a minimal Front
function mkFront(id: string, state: Front['state'], work?: string[]): Front {
  return { id, title: `Front ${id}`, state, work: work ?? [], body: '', stale: false }
}

// Helper: build a minimal Demand
function mkDemand(id: string, front: string, state: Demand['state'], opts?: Partial<Demand>): Demand {
  const base: Demand = { id, title: `Demand ${id}`, front, state, body: '', stale: false }
  if (state === 'done' || state === 'dropped') {
    base.proof = 'proof'
  }
  return { ...base, ...opts }
}

// Helper: build a minimal Plan
function mkPlan(id: string, demand: string, state: Plan['state']): Plan {
  const p: Plan = { id, title: `Plan ${id}`, demand, state, body: '', stale: false }
  if (state === 'done' || state === 'dropped') {
    p.proof = 'proof'
  }
  return p
}

// Helper: build a minimal Backlog
function mkBacklog(id: string, state: Backlog['state'], created: string, opts?: Partial<Backlog>): Backlog {
  return {
    id,
    state,
    source: 'plugin',
    created,
    schema: 1,
    body: '',
    stale: false,
    ...opts,
  }
}

describe('buildViews', () => {
  it('1. two initiatives sort by date descending, then by folder id; matched front moves its initiative first', () => {
    // Initiative from 2026-12-20
    const f20 = okFolder({
      id: '2026-12-20-earlier',
      initiative: { date: '2026-12-20' },
      fronts: [mkFront('alpha', 'running', ['projects/acme feat/branch'])],
    })

    // Initiative from 2026-12-21
    const f21 = okFolder({
      id: '2026-12-21-later',
      initiative: { date: '2026-12-21' },
      fronts: [mkFront('beta', 'running')],
    })

    // Without workItem: 21st comes first (newer date)
    const viewsNoMatch = buildViews([f20, f21], null)
    assert.equal(viewsNoMatch.length, 2)
    assert.equal(viewsNoMatch[0].id, '2026-12-21-later')
    assert.equal(viewsNoMatch[1].id, '2026-12-20-earlier')
    assert.equal(viewsNoMatch[0].matchedFront, null)
    assert.equal(viewsNoMatch[1].matchedFront, null)

    // With workItem matching the 20th: 20th comes first
    const viewsMatch = buildViews([f20, f21], 'projects/acme feat/branch')
    assert.equal(viewsMatch.length, 2)
    assert.equal(viewsMatch[0].id, '2026-12-20-earlier')
    assert.equal(viewsMatch[1].id, '2026-12-21-later')
    assert.equal(viewsMatch[0].matchedFront, 'alpha')
    assert.equal(viewsMatch[1].matchedFront, null)
    // Check that the front is marked as matched
    assert.equal(viewsMatch[0].fronts[0].matched, true)
    assert.equal(viewsMatch[1].fronts[0].matched, false)
  })

  it('2. front order: running, waiting, queued, done, parked; parallel true when two running', () => {
    const f = okFolder({
      id: '2026-12-21-fronts',
      initiative: { date: '2026-12-21' },
      fronts: [
        mkFront('a-done', 'done'),
        mkFront('b-parked', 'parked'),
        mkFront('c-queued', 'queued'),
        mkFront('d-running', 'running'),
        mkFront('e-waiting', 'waiting'),
      ],
    })

    const views = buildViews([f], null)
    assert.equal(views.length, 1)
    const frontIds = views[0].fronts.map((f) => f.front.id)
    // Expected order: running, waiting, queued, done, parked
    assert.deepEqual(frontIds, ['d-running', 'e-waiting', 'c-queued', 'a-done', 'b-parked'])
    // Single running: parallel false
    assert.equal(views[0].fronts[0].parallel, false)

    // Add a second running front
    const f2 = okFolder({
      id: '2026-12-21-two-running',
      initiative: { date: '2026-12-21' },
      fronts: [
        mkFront('x-running', 'running'),
        mkFront('y-running', 'running'),
        mkFront('z-queued', 'queued'),
      ],
    })
    const views2 = buildViews([f2], null)
    const runningFronts = views2[0].fronts.filter((f) => f.front.state === 'running')
    assert.equal(runningFronts.length, 2)
    assert.equal(runningFronts[0].parallel, true)
    assert.equal(runningFronts[1].parallel, true)
    // Non-running front has parallel false
    const queuedFront = views2[0].fronts.find((f) => f.front.state === 'queued')
    assert.equal(queuedFront?.parallel, false)
  })

  it('3. demands and plans order; noFront and noDemand', () => {
    const f = okFolder({
      id: '2026-12-21-demands',
      initiative: { date: '2026-12-21' },
      fronts: [mkFront('valid-front', 'running')],
      demands: [
        mkDemand('a-done', 'valid-front', 'done'),
        mkDemand('b-dropped', 'valid-front', 'dropped'),
        mkDemand('c-queued', 'valid-front', 'queued'),
        mkDemand('d-running', 'valid-front', 'running'),
        mkDemand('e-orphan', '9-none', 'queued'), // front does not exist
      ],
      plans: [
        mkPlan('p1-done', 'd-running', 'done'),
        mkPlan('p2-dropped', 'd-running', 'dropped'),
        mkPlan('p3-draft', 'd-running', 'draft'),
        mkPlan('p4-running', 'd-running', 'running'),
        mkPlan('p5-orphan', '9-none', 'draft'), // demand does not exist
      ],
    })

    const views = buildViews([f], null)
    const v = views[0]

    // The front 'valid-front' should have demands sorted: running, queued, done, dropped
    const frontData = v.fronts.find((f) => f.front.id === 'valid-front')!
    const demandIds = frontData.demands.map((d) => d.demand.id)
    assert.deepEqual(demandIds, ['d-running', 'c-queued', 'a-done', 'b-dropped'])

    // Check plans under d-running: running, draft, done, dropped
    const dRunning = frontData.demands.find((d) => d.demand.id === 'd-running')!
    const planIds = dRunning.plans.map((p) => p.id)
    assert.deepEqual(planIds, ['p4-running', 'p3-draft', 'p1-done', 'p2-dropped'])

    // noFront should have the orphan demand
    assert.equal(v.noFront.length, 1)
    assert.equal(v.noFront[0].demand.id, 'e-orphan')

    // noDemand should have the orphan plan
    assert.equal(v.noDemand.length, 1)
    assert.equal(v.noDemand[0].id, 'p5-orphan')
  })

  it('4. backlog sort: new before seen, then by id; backlogLabel tests', () => {
    const f = okFolder({
      id: '2026-12-21-backlog',
      initiative: { date: '2026-12-21' },
      backlog: [
        mkBacklog('20261221090000-aaaaaa', 'seen', '2026-12-21T09:00:00Z'),
        mkBacklog('20261221100000-bbbbbb', 'new', '2026-12-21T10:00:00Z'),
      ],
    })

    const views = buildViews([f], null)
    const backlogIds = views[0].backlog.map((b) => b.id)
    // new comes before seen (even though seen has earlier id)
    assert.deepEqual(backlogIds, ['20261221100000-bbbbbb', '20261221090000-aaaaaa'])

    // backlogLabel tests
    // With title
    assert.equal(backlogLabel({ title: 'My Title', body: 'some body' }), 'My Title')

    // Without title, first non-empty line
    assert.equal(backlogLabel({ body: '\n  First line  \nsecond' }), 'First line')

    // Empty body
    assert.equal(backlogLabel({ body: '' }), '(no text)')
    assert.equal(backlogLabel({ body: '   \n  \n  ' }), '(no text)')

    // Cut to 120 characters
    const longLine = 'x'.repeat(130)
    assert.equal(backlogLabel({ body: longLine }).length, 120)
    assert.equal(backlogLabel({ body: longLine }), 'x'.repeat(120))

    // Empty title falls back to body
    assert.equal(backlogLabel({ title: '', body: 'Body content' }), 'Body content')
  })

  it('5. writable: closing, readOnly, ok:false, open/paused; priorityWritable', () => {
    // closing state
    const fClosing = okFolder({
      id: '2026-12-21-closing',
      initiative: { date: '2026-12-21', state: 'closing' },
    })
    const vClosing = buildViews([fClosing], null)[0]
    assert.equal(vClosing.writable, 'closing')

    // readOnly: 'newer schema'
    const fReadOnly = okFolder({
      id: '2026-12-21-readonly',
      initiative: { date: '2026-12-21', readOnly: 'newer schema' },
    })
    const vReadOnly = buildViews([fReadOnly], null)[0]
    assert.equal(vReadOnly.writable, 'newer schema')

    // ok: false
    const fFail: Folder = {
      id: '2026-12-21-fail',
      dir: '/tmp/2026-12-21-fail',
      ok: false,
      unreadable: [{ file: 'initiative.md', reason: 'not found' }],
    }
    const vFail = buildViews([fFail], null)[0]
    assert.equal(vFail.writable, 'unreadable')
    assert.equal(vFail.ok, false)

    // open state
    const fOpen = okFolder({
      id: '2026-12-21-open',
      initiative: { date: '2026-12-21', state: 'open' },
    })
    const vOpen = buildViews([fOpen], null)[0]
    assert.equal(vOpen.writable, true)

    // paused state
    const fPaused = okFolder({
      id: '2026-12-21-paused',
      initiative: { date: '2026-12-21', state: 'paused' },
    })
    const vPaused = buildViews([fPaused], null)[0]
    assert.equal(vPaused.writable, 'paused')

    // priorityWritable: false when priority.writable is false
    const fPrioNotWritable = okFolder({
      id: '2026-12-21-prio',
      initiative: { date: '2026-12-21', state: 'open' },
      priority: { writable: false },
    })
    const vPrioNotWritable = buildViews([fPrioNotWritable], null)[0]
    assert.equal(vPrioNotWritable.writable, true)
    assert.equal(vPrioNotWritable.priorityWritable, false)

    // priorityWritable: true when writable === true and priority.writable is true
    const fPrioWritable = okFolder({
      id: '2026-12-21-prio-ok',
      initiative: { date: '2026-12-21', state: 'open' },
      priority: { writable: true },
    })
    const vPrioWritable = buildViews([fPrioWritable], null)[0]
    assert.equal(vPrioWritable.priorityWritable, true)

    // priorityWritable: false when writable is not true (e.g., closing)
    const fClosingPrio = okFolder({
      id: '2026-12-21-closing-prio',
      initiative: { date: '2026-12-21', state: 'closing' },
      priority: { writable: true },
    })
    const vClosingPrio = buildViews([fClosingPrio], null)[0]
    assert.equal(vClosingPrio.writable, 'closing')
    assert.equal(vClosingPrio.priorityWritable, false)
  })

  it('6. priority: listed refs expand, gone rows, creation order for unlisted', () => {
    // Demands:
    // 1-a: created 2026-12-21T08:00:00Z, done
    // 2-b: created 2026-12-21T09:00:00Z, queued
    // 3-c: no created, running, from backlog/20261221070000-cccccc
    // 4-d: created 2026-12-21T07:30:00Z, queued, from backlog/20261221070000-cccccc
    // Backlog: 20261221100000-dddddd (created 2026-12-21T10:00:00Z)
    // Listed refs: demands/2-b, backlog/20261221070000-cccccc (no such file: triaged), demands/9-gone, demands/2-b (dup)
    const f = okFolder({
      id: '2026-12-21-priority',
      initiative: { date: '2026-12-21' },
      fronts: [mkFront('the-front', 'running')],
      demands: [
        mkDemand('1-a', 'the-front', 'done', { created: '2026-12-21T08:00:00Z' }),
        mkDemand('2-b', 'the-front', 'queued', { created: '2026-12-21T09:00:00Z' }),
        mkDemand('3-c', 'the-front', 'running', { from: 'backlog/20261221070000-cccccc' }),
        mkDemand('4-d', 'the-front', 'queued', { created: '2026-12-21T07:30:00Z', from: 'backlog/20261221070000-cccccc' }),
      ],
      backlog: [
        mkBacklog('20261221100000-dddddd', 'new', '2026-12-21T10:00:00Z'),
      ],
      priority: {
        refs: [
          { folder: 'demands', id: '2-b' },
          { folder: 'backlog', id: '20261221070000-cccccc' }, // triaged: no such file, expands to demands with that from
          { folder: 'demands', id: '9-gone' },
          { folder: 'demands', id: '2-b' }, // duplicate
        ],
        writable: true,
      },
    })

    const views = buildViews([f], null)
    const v = views[0]
    const prio = v.priority

    // Expected order:
    // 1. demands/2-b (movable: queued)
    // 2. demands/4-d (via backlog/20261221070000-cccccc, created 07:30, movable: queued)
    // 3. demands/3-c (via backlog/20261221070000-cccccc, no created, movable: running)
    // 4. gone 9-gone (not movable)
    // 5. demands/1-a (unlisted, created 08:00, not movable: done)
    // 6. backlog/20261221100000-dddddd (unlisted, movable: always)

    assert.equal(prio.length, 6)

    // Row 0: demands/2-b
    assert.equal(prio[0].ref, 'demands/2-b')
    assert.equal(prio[0].kind, 'demand')
    assert.equal(prio[0].id, '2-b')
    assert.equal(prio[0].movable, true)
    assert.equal('via' in prio[0], false)

    // Row 1: demands/4-d (via backlog)
    assert.equal(prio[1].ref, 'demands/4-d')
    assert.equal(prio[1].kind, 'demand')
    assert.equal(prio[1].id, '4-d')
    assert.equal(prio[1].movable, true)
    assert.equal((prio[1] as { via?: string }).via, 'backlog/20261221070000-cccccc')

    // Row 2: demands/3-c (via backlog)
    assert.equal(prio[2].ref, 'demands/3-c')
    assert.equal(prio[2].kind, 'demand')
    assert.equal(prio[2].id, '3-c')
    assert.equal(prio[2].movable, true)
    assert.equal((prio[2] as { via?: string }).via, 'backlog/20261221070000-cccccc')

    // Row 3: gone 9-gone
    assert.equal(prio[3].ref, 'demands/9-gone')
    assert.equal(prio[3].kind, 'gone')
    assert.equal(prio[3].id, '9-gone')
    assert.equal(prio[3].movable, false)

    // Row 4: demands/1-a (unlisted, done, not movable)
    assert.equal(prio[4].ref, 'demands/1-a')
    assert.equal(prio[4].kind, 'demand')
    assert.equal(prio[4].id, '1-a')
    assert.equal(prio[4].movable, false) // done

    // Row 5: backlog/20261221100000-dddddd
    assert.equal(prio[5].ref, 'backlog/20261221100000-dddddd')
    assert.equal(prio[5].kind, 'backlog')
    assert.equal(prio[5].id, '20261221100000-dddddd')
    assert.equal(prio[5].movable, true)
  })

  it('7. listed triaged backlog with no matching demands gives one gone row', () => {
    const f = okFolder({
      id: '2026-12-21-gone-backlog',
      initiative: { date: '2026-12-21' },
      demands: [],
      backlog: [],
      priority: {
        refs: [
          { folder: 'backlog', id: '20261221070000-nonexistent' },
        ],
        writable: true,
      },
    })

    const views = buildViews([f], null)
    const prio = views[0].priority

    assert.equal(prio.length, 1)
    assert.equal(prio[0].ref, 'backlog/20261221070000-nonexistent')
    assert.equal(prio[0].kind, 'gone')
    assert.equal(prio[0].id, '20261221070000-nonexistent')
    assert.equal(prio[0].movable, false)
  })
})

describe('moveRef', () => {
  it('8. up swaps with previous, down with next, first moves to 0; edge cases return equal copy', () => {
    const order: Ref[] = ['demands/a', 'demands/b', 'demands/c']

    // up swaps b and a
    const upResult = moveRef(order, 'demands/b', 'up')
    assert.deepEqual(upResult, ['demands/b', 'demands/a', 'demands/c'])

    // down swaps b and c
    const downResult = moveRef(order, 'demands/b', 'down')
    assert.deepEqual(downResult, ['demands/a', 'demands/c', 'demands/b'])

    // first moves b to index 0
    const firstResult = moveRef(order, 'demands/b', 'first')
    assert.deepEqual(firstResult, ['demands/b', 'demands/a', 'demands/c'])

    // up on first element returns equal copy
    const upOnFirst = moveRef(order, 'demands/a', 'up')
    assert.deepEqual(upOnFirst, order)
    assert.notEqual(upOnFirst, order) // must be a new array

    // down on last element returns equal copy
    const downOnLast = moveRef(order, 'demands/c', 'down')
    assert.deepEqual(downOnLast, order)
    assert.notEqual(downOnLast, order)

    // first on first element returns equal copy
    const firstOnFirst = moveRef(order, 'demands/a', 'first')
    assert.deepEqual(firstOnFirst, order)
    assert.notEqual(firstOnFirst, order)

    // unknown ref returns equal copy
    const unknownRef = moveRef(order, 'demands/unknown', 'up')
    assert.deepEqual(unknownRef, order)
    assert.notEqual(unknownRef, order)

    // original array not mutated
    assert.deepEqual(order, ['demands/a', 'demands/b', 'demands/c'])
  })
})
