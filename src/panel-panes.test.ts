// Tests for the panes of panel-view.ts: Fronts, Priority and Backlog, and what is open in them.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { NOTHING_OPEN, PANEL_CSS, doneIsOpen, newItems, progress, shellHtml, viewHtml, type Opened, type PanelOkAnswer, type PanelView } from './panel-view'

const ID = '2026-12-21-acme-billing'
type Fronts = PanelView['fronts'][number]
type DemandGroup = Fronts['demands'][number]

const demand = (id: string, state: string, title = `Demand ${id}`, stale = false): DemandGroup =>
  ({ demand: { id, title, front: 'f', state: state as 'queued', stale }, plans: [] })
const front = (id: string, state: string, demands: DemandGroup[] = [], more: Partial<Fronts> = {}): Fronts =>
  ({ front: { id, title: `Front ${id}`, state: state as 'queued', work: [], stale: false }, matched: false, parallel: false, demands, ...more })
const view = (more: Partial<PanelView> = {}): PanelView => ({
  id: ID, ok: true,
  initiative: { id: ID, schema: 1, title: 'Acme Billing', date: '2026-12-21', state: 'open', stale: false, readOnly: false },
  matchedFront: null, writable: true, priorityWritable: true, fronts: [], noFront: [], noDemand: [], backlog: [], priority: [], unreadable: [], priorityText: null,
  ...more,
})
const answer = (...views: PanelView[]): PanelOkAnswer => ({ state: 'ok', worktree: 'acme-web', refreshSeconds: 20, views })
const html = (more: Partial<PanelView> = {}, opened: Opened = NOTHING_OPEN): string => viewHtml(answer(view(more)), opened)
const opened = (more: Partial<Opened>): Opened => ({ ...NOTHING_OPEN, ...more })
/** What stands in one pane, up to the next one or the end of the section. */
const pane = (all: string, name: string): string => {
  const start = all.indexOf(`<div class="pane ${name}">`)
  assert.notEqual(start, -1, `the ${name} pane is drawn`)
  const ends = [all.indexOf('<div class="pane ', start + 1), all.indexOf('</section>', start)].filter((i) => i !== -1)
  return all.slice(start, Math.min(...ends))
}
/** The first opening tag that holds this text. */
const tag = (all: string, part: string): string => {
  const at = all.indexOf(part)
  assert.notEqual(at, -1, `${part} is drawn`)
  return all.slice(all.lastIndexOf('<', at), all.indexOf('>', at) + 1)
}
/** The text a person reads, tags out, spaces joined. */
const text = (all: string): string => all.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ')

const dem = (id: string, movable = true, state = 'queued', stale = false): PanelView['priority'][number] =>
  ({ ref: `demands/${id}`, kind: 'demand', id, title: `Demand ${id}`, state, movable, stale })
const item = (id: string, state: 'new' | 'seen' = 'new', stale = false): PanelView['backlog'][number] => ({ id, state, stale, label: `Item ${id}` })

test('the three panes are drawn at once, in order, with the unreadable files after them', () => {
  const all = html({ unreadable: [{ file: 'demands/9-audit.md', reason: 'x' }] })
  const at = ['pane fronts', 'pane priority', 'pane backlog', 'Cannot read: demands/9-audit.md'].map((s) => all.indexOf(s))
  assert.ok(at.every((i) => i !== -1), `each is drawn: ${at}`)
  assert.deepEqual(at, [...at].sort((a, b) => a - b))
})

test('progress leaves the dropped demands out of the total', () => {
  const of = (...states: string[]) => progress(states.map((state) => ({ state })))
  assert.deepEqual(of('running', 'queued', 'done', 'done'), { done: 2, total: 4, dropped: 0, delivered: 0, text: '2 of 4 done' })
  assert.deepEqual(of('running', 'done', 'dropped'), { done: 1, total: 2, dropped: 1, delivered: 0, text: '1 of 2 done, 1 dropped' })
  assert.deepEqual(of('dropped'), { done: 0, total: 0, dropped: 1, delivered: 0, text: '1 dropped' })
  assert.deepEqual(of(), { done: 0, total: 0, dropped: 0, delivered: 0, text: 'No demands' })
})

test('a front card has its bar, and none when nothing counts', () => {
  const bar = tag(html({ fronts: [front('1', 'running', [demand('a', 'done'), demand('b', 'queued')])] }), '<progress')
  assert.match(bar, / max="2"/)
  assert.match(bar, / value="1"/)
  assert.match(bar, / aria-hidden="true"/)
  const dropped = html({ fronts: [front('1', 'running', [demand('a', 'dropped')])] })
  assert.ok(!dropped.includes('<progress'))
  assert.ok(dropped.includes('1 dropped'))
})

test('the head counts the fronts and every demand, those with no front too', () => {
  const two = text(html({ fronts: [front('1', 'running', [demand('a', 'done')]), front('2', 'queued', [demand('b', 'queued')])], noFront: [demand('c', 'queued')] }))
  assert.ok(two.includes('2 fronts \u00b7 1 of 3 demands done'), two)
  const one = text(html({ fronts: [front('1', 'running')] }))
  assert.ok(one.includes('1 front \u00b7 no demands'), one)
})

test('finished fronts are folded until they are opened', () => {
  const fronts = [front('live', 'running'), front('ended', 'done'), front('aside', 'parked')]
  const closed = html({ fronts })
  assert.ok(text(closed).includes('Done and parked 2'))
  assert.match(tag(closed, `data-toggle="done:${ID}"`), /aria-expanded="false"/)
  assert.ok(closed.includes('Front live'))
  assert.ok(!closed.includes('Front ended') && !closed.includes('Front aside'))
  const open = html({ fronts }, opened({ done: new Map([[ID, true]]) }))
  assert.match(tag(open, `data-toggle="done:${ID}"`), /aria-expanded="true"/)
  assert.ok(open.includes('Front ended') && open.includes('Front aside'))
})

test('with only finished fronts they are open, until closed by hand', () => {
  const only = view({ fronts: [front('ended', 'done')] })
  assert.equal(doneIsOpen(only, NOTHING_OPEN), true)
  assert.ok(viewHtml(answer(only)).includes('Front ended'))
  const closed = opened({ done: new Map([[ID, false]]) })
  assert.equal(doneIsOpen(only, closed), false)
  assert.ok(!viewHtml(answer(only), closed).includes('Front ended'))
  assert.equal(doneIsOpen(view({ fronts: only.fronts, noFront: [demand('a', 'queued')] }), NOTHING_OPEN), false)
})

test('the front of this worktree is in view even when it is done', () => {
  const all = html({ fronts: [front('live', 'running'), front('mine', 'done', [], { matched: true })] })
  assert.ok(all.includes('Front mine'))
  assert.ok(!all.includes('Done and parked'))
})

test('priority: a number and three buttons for each movable row only', () => {
  const p = pane(html({ priority: [dem('a'), { ref: 'demands/x', kind: 'gone', id: 'x', movable: false }, dem('b'), dem('c', false, 'done')] }), 'priority')
  assert.equal((p.match(/data-move=/g) ?? []).length, 6)
  assert.deepEqual([...p.matchAll(/<span class="no">(\d+)<\/span>/g)].map((m) => m[1]), ['1', '2'])
  assert.ok(p.includes('Demand c'))
  const up = tag(p, 'data-ref="demands/b"')
  assert.match(up, / title="Up"/)
  assert.match(up, / aria-label="Up: Demand b"/)
})

test('priority: each row says where it stands', () => {
  const p = text(pane(html({
    fronts: [{ ...front('1', 'running', [demand('a', 'queued')]), front: { ...front('1', 'running').front, title: 'Invoices' } }],
    noFront: [demand('b', 'queued')],
    priority: [dem('a'), dem('b'), { ref: 'backlog/i', kind: 'backlog', id: 'i', title: 'Item i', state: 'new', movable: true, stale: false }],
  }), 'priority'))
  for (const s of ['queued \u00b7 Invoices', 'queued \u00b7 No front', 'new \u00b7 Backlog']) assert.ok(p.includes(s), `${s} in ${p}`)
})

test('a row shown by its last good read says so, in every pane', () => {
  const written = (s: string): number => (s.match(/being written/g) ?? []).length
  const stale = html({
    fronts: [{ ...front('1', 'running', [demand('a', 'queued', 'A', true)]) }],
    priority: [dem('a', true, 'queued', true), { ref: 'backlog/i', kind: 'backlog', id: 'i', title: 'Item i', state: 'new', movable: true, stale: true }],
    backlog: [item('i', 'new', true)],
  })
  assert.equal(written(pane(stale, 'fronts')), 1)
  assert.equal(written(pane(stale, 'priority')), 2)
  assert.equal(written(pane(stale, 'backlog')), 1)
})

test('the New item form is closed until opened, and its message stands outside it', () => {
  const closed = pane(html({ backlog: [item('i')] }), 'backlog')
  assert.match(tag(closed, 'class="card form"'), / hidden/)
  assert.match(tag(closed, `data-toggle="form:${ID}"`), /aria-expanded="false"/)
  assert.doesNotMatch(tag(closed, `data-toggle="form:${ID}"`), / hidden| disabled/)
  const open = pane(html({ backlog: [item('i')] }, opened({ form: new Set([ID]) })), 'backlog')
  assert.doesNotMatch(tag(open, 'class="card form"'), / hidden/)
  assert.match(tag(open, `data-toggle="form:${ID}"`), / hidden/)
  assert.doesNotMatch(tag(open, `data-close="${ID}"`), / disabled/)
  const order = [`data-close="${ID}"`, `id="saveMsg-${ID}"`, 'Item i'].map((s) => open.indexOf(s))
  assert.deepEqual(order, [...order].sort((a, b) => a - b))
  // Outside the form: every <div> opened from the form's own on is closed before the message
  const form = open.slice(open.indexOf('<div class="card form"'), open.lastIndexOf('<', order[1]))
  assert.equal((form.match(/<div/g) ?? []).length, (form.match(/<\/div>/g) ?? []).length)
  assert.match(tag(html({ writable: 'closing' }), `data-toggle="form:${ID}"`), / disabled/)
})

test('the backlog heading says how many are new', () => {
  assert.ok(text(html({ backlog: [item('a'), item('b'), item('c', 'seen')] })).includes('Backlog 2 new'))
  assert.match(text(pane(html({ backlog: [item('c', 'seen')] }), 'backlog')), /Backlog 1 /)
})

test('an empty pane says so, and the move message has its place all the same', () => {
  const all = html()
  assert.ok(pane(all, 'fronts').includes('No fronts yet.'))
  assert.ok(pane(all, 'priority').includes('Nothing to order yet.'))
  assert.ok(pane(all, 'priority').includes(`id="priorityMsg-${ID}"`))
  assert.ok(pane(all, 'backlog').includes('No backlog items.'))
})

test('no inline style, and a state that is not known is text only', () => {
  const bad = 'x" onclick="y'
  const plan = { id: 'p', title: 'Plan', demand: 'a', state: bad as 'draft', stale: false }
  const all = html({ fronts: [front('1', bad, [{ ...demand('a', bad), plans: [plan] }])], noDemand: [plan], backlog: [item('i')], priority: [dem('a')] })
  assert.ok(!all.includes('style="'))
  assert.ok(!all.includes('onclick="'))
  assert.equal((all.match(/x&quot; onclick=&quot;y/g) ?? []).length, 4)
  for (const m of all.matchAll(/class="([^"]*)"/g)) assert.ok(!m[1].includes('onclick'), m[1])
})

test('newItems counts the new ones over every view', () => {
  assert.equal(newItems(answer(view({ backlog: [item('a'), item('b'), item('c', 'seen')] }), view({ backlog: [item('d')] }))), 3)
  assert.equal(newItems({ state: 'none', worktree: null, refreshSeconds: 20, message: 'x' }), 0)
})

test('the shell has the three tabs, hidden until there is something to show', () => {
  const shell = shellHtml(null)
  assert.deepEqual([...shell.matchAll(/data-tab="(\w+)"/g)].map((m) => m[1]), ['fronts', 'priority', 'backlog'])
  assert.equal((shell.match(/aria-pressed="true"/g) ?? []).length, 1)
  assert.match(tag(shell, 'data-tab="fronts"'), /aria-pressed="true"/)
  assert.match(tag(shell, 'id="tabs"'), / hidden/)
  assert.match(tag(shell, 'id="content"'), /data-show="fronts"/)
})

test('the sheet shows one pane, spaces it, and lets hidden win', () => {
  for (const p of ['fronts', 'priority', 'backlog']) assert.ok(PANEL_CSS.includes(`.content[data-show="${p}"] .pane:not(.${p})`), p)
  assert.match(PANEL_CSS, /\[hidden\] \{\s*display: none !important;/)
  assert.match(PANEL_CSS, /\n\.pane \{[^}]*display: flex;[^}]*flex-direction: column;[^}]*gap: 10px;/)
  assert.match(PANEL_CSS, /\n\.bar \{[^}]*appearance: none;/)
})

test('a backlog state that is not known is text only too', () => {
  const bad = 'x" onclick="y' as 'new'
  const p = pane(html({ backlog: [item('i', bad)], priority: [{ ref: 'backlog/i', kind: 'backlog', id: 'i', title: 'Item i', state: bad, movable: true, stale: false }] }), 'backlog')
  assert.ok(!p.includes('onclick="'), p)
  assert.ok(p.includes('x&quot; onclick=&quot;y'))
})

test('the head says no demands when all were dropped', () => {
  const all = text(html({ fronts: [front('1', 'parked', [demand('a', 'dropped')])] }))
  assert.ok(all.includes('1 front \u00b7 no demands'), all)
  assert.ok(!all.includes('0 of 0'))
})

test('what is hidden from sight only stays inside the scrolled area', () => {
  assert.match(PANEL_CSS, /\n\.content \{[^}]*position: relative;/)
})
