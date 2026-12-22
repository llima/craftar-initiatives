// Tests for src/screen-view.ts: which initiative the screen shows, and its HTML.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { chosen, pickView } from './screen-view'
import type { PanelView } from './panel-view'

const A = '2026-12-21-acme-billing'
const B = '2026-12-22-acme-web'
const view = (id: string, title: string, more: Partial<PanelView> = {}, run?: string): PanelView => ({
  id, ok: true,
  initiative: { id, schema: 1, title, date: id.slice(0, 10), state: 'open', stale: false, readOnly: false, ...(run ? { run } : {}) },
  matchedFront: null, writable: true, priorityWritable: true, fronts: [], noFront: [], noDemand: [], backlog: [],
  priority: [], unreadable: [], priorityText: null, ...more,
})
const a = view(A, 'Billing')
const b = view(B, 'Web: "2"', {}, 'r-1')
const bad: PanelView = { ...view('2026-12-20-acme-old', ''), ok: false, initiative: undefined, writable: 'unreadable' }
const doc = (title: string, date: string, run?: string) =>
  `---\nschema: 1\nkind: initiative\ntitle: ${title}\ndate: ${date}\nstate: open\n${run ? `run: ${run}\n` : ''}---\nText.\n`

describe('pickView: the initiative of the opened file', () => {
  it('matches title, date and run', () => {
    assert.equal(pickView([bad, a, b], doc('Billing', '2026-12-21')), A)
    assert.equal(pickView([bad, a, b], doc('"Web: \\"2\\""', '2026-12-22', 'r-1')), B)
  })
  it('gives none when a key differs, or a run is on one side only', () => {
    assert.equal(pickView([a, b], doc('Billing 2', '2026-12-21')), null)
    assert.equal(pickView([a, b], doc('Billing', '2026-12-22')), null)
    assert.equal(pickView([a, b], doc('Billing', '2026-12-21', 'r-9')), null)
    assert.equal(pickView([b], doc('"Web: \\"2\\""', '2026-12-22')), null)
  })
  it('gives none when several match, or the text does not parse', () => {
    assert.equal(pickView([a, { ...a, id: '2026-12-21-acme-twin' }], doc('Billing', '2026-12-21')), null)
    assert.equal(pickView([a], 'no frontmatter'), null)
    assert.equal(pickView([bad], ''), null)
  })
})

describe('chosen: what the screen shows', () => {
  it('the pick, else the opened file\'s, else the first, else none', () => {
    assert.equal(chosen([a, b], A, B)?.id, A)
    assert.equal(chosen([a, b], null, B)?.id, B)
    assert.equal(chosen([a, b], null, null)?.id, A)
    assert.equal(chosen([], A, B), null)
  })
  it('a pick that is gone gives way until it is back', () => {
    assert.equal(chosen([b], A, B)?.id, B)
    assert.equal(chosen([a, b], A, B)?.id, A)
    assert.equal(chosen([a], null, B)?.id, A)
  })
})
