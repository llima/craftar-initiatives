// Tests for the waits and the deliveries the panel draws (Spec 66, section 5.5).
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { NOTHING_OPEN, PANEL_CSS, frontsPaneHtml, headHtml, priorityPaneHtml, progress, type PanelView } from './panel-view'

type Row = PanelView['fronts'][number]
type D = Row['demands'][number]
type Keys = { waitsOn?: string; waitsSince?: string; delivered?: string }

const at = (h: number, m: number) => { const d = new Date(); d.setHours(h, m, 0, 0); return d.toISOString().replace(/\.\d+Z$/, 'Z') }
const SINCE = at(14, 20)
const demand = (id: string, title: string, front: string, state: D['demand']['state'], keys: Keys = {}, plans: D['plans'] = []): D =>
  ({ demand: { id, title, front, state, stale: false, ...keys }, plans })
const plan = (id: string, title: string, demandId: string, state: D['plans'][number]['state'], keys: Keys = {}) =>
  ({ id, title, demand: demandId, state, stale: false, ...keys })
const front = (id: string, title: string, state: Row['front']['state'], demands: D[], keys: Keys = {}): Row =>
  ({ front: { id, title, state, work: [], stale: false, ...keys }, matched: false, parallel: false, demands })
function view(fronts: Row[], more: Partial<PanelView> = {}): PanelView {
  const id = '2026-12-21-acme-billing'
  const all = [...fronts.flatMap((f) => f.demands), ...(more.noFront ?? [])].map((d) => d.demand)
  return {
    id, ok: true, initiative: { id, schema: 1, title: 'Acme billing', date: '2026-12-21', state: 'open', stale: false, readOnly: false },
    matchedFront: null, writable: true, priorityWritable: true, fronts, noFront: [], noDemand: [], backlog: [], unreadable: [], priorityText: null,
    priority: all.map((d) => ({ ref: `demands/${d.id}`, kind: 'demand', id: d.id, title: d.title, state: d.state, movable: d.state !== 'done', stale: false })),
    ...more,
  }
}

const PR = 'https://github.com/acme/acme-api/pull/12'
const approved = view([
  front('1-api', 'Billing API', 'running', [
    demand('1-export', 'Invoice export', '1-api', 'done', { waitsOn: 'user', delivered: PR }),
    demand('2-login', 'Login form', '1-api', 'running', { delivered: PR, waitsOn: 'user', waitsSince: SINCE }),
    demand('3-hook', 'Payment webhook', '1-api', 'running', {}, [plan('3-hook-1', 'Retries', '3-hook', 'draft', { waitsOn: 'user', waitsSince: SINCE })]),
    demand('4-import', 'Invoice import', '1-api', 'running', { delivered: PR, waitsOn: 'CI', waitsSince: SINCE }),
  ]),
  front('2-store', 'Store app', 'waiting', [demand('5-v2', 'Version 2', '2-store', 'running', {}, [plan('5-v2-1', 'Texts', '5-v2', 'running')])], { waitsOn: 'the app store review', waitsSince: SINCE }),
  front('3-reports', 'Reports', 'waiting', [demand('6-month', 'Monthly report', '3-reports', 'queued')], { waitsOn: 'fronts/1-api' }),
  front('4-help', 'Help pages', 'waiting', [demand('7-help', 'How to log in', '4-help', 'running', { delivered: 'projects/acme-web feat/help' })]),
])
const fronts = frontsPaneHtml(approved, NOTHING_OPEN)
/** The piece of HTML of one demand's row, or of one front's card, up to the next. */
const row = (title: string, html = fronts) => html.split('<div class="row').find((x) => x.includes(`>${title}`)) ?? ''
const card = (title: string) => fronts.split('<div class="card front').find((x) => x.includes(`<h4>${title}`)) ?? ''

describe('a demand in the fronts', () => {
  it('that waits on the person has the orange mark and word, and says since when', () => {
    const html = row('Login form')
    assert.match(html, /<svg class="mk waiting"/)
    assert.ok(html.includes('Login form<small>Delivered, waiting for you since 14:20</small></span><span class="rs waiting">waiting</span>'))
  })
  it('that waits on a third party has a mark of its own, with no colour', () => {
    const html = row('Invoice import')
    assert.match(html, /<svg class="mk elsewhere"/)
    assert.ok(html.includes('<small>Delivered, waiting for CI since 14:20</small></span><span class="rs elsewhere">waiting</span>'))
    assert.ok(!/\.elsewhere/.test(PANEL_CSS), 'the default colour, muted')
  })
  it('that is running in a front that waits says it waits with it, and so does its plan', () => {
    const html = row('Version 2')
    assert.ok(html.includes('<small>Waiting with its front</small></span><span class="rs elsewhere">waiting</span>'))
    assert.ok(html.includes('<small>plan, waiting with its front</small>'))
  })
  it('delivered and running again says so; one done says nothing of its old keys', () => {
    const again = frontsPaneHtml(view([front('1-api', 'API', 'running', [demand('2-login', 'Login', '1-api', 'running', { delivered: PR })])]), NOTHING_OPEN)
    assert.ok(again.includes('Login<small>Delivered</small></span><span class="rs running">running</span>'))
    assert.ok(row('Invoice export').includes('Invoice export</span><span class="rs done">done</span>'))
    assert.ok(row('How to log in').includes('<small>Delivered, waiting with its front</small></span><span class="rs waiting">waiting</span>'))
  })
  it('queued in a front that waits stays queued, but not when it waits on its own', () => {
    assert.ok(row('Monthly report').includes('Monthly report</span><span class="rs queued">queued</span>'))
    const own = frontsPaneHtml(view([front('1-api', 'API', 'running', [demand('8-x', 'Next', '1-api', 'queued', { waitsOn: 'user' })])]), NOTHING_OPEN)
    assert.ok(own.includes('Next<small>Waiting for you</small></span><span class="rs waiting">waiting</span>'))
  })
})

describe('a plan and a front', () => {
  it('a draft that waits keeps the word draft', () => {
    assert.match(row('Payment webhook'), /<svg class="mk waiting"[^]*Retries <small>plan, draft, waiting for you since 14:20<\/small>/)
  })
  it('a plan with no demand has no front to wait with, and says what is delivered', () => {
    const html = frontsPaneHtml(view([], { noDemand: [plan('9-a', 'Alone', '9', 'running', { delivered: PR }), plan('9-b', 'Other', '9', 'running', { delivered: PR, waitsOn: 'CI' })] }), NOTHING_OPEN)
    assert.ok(html.includes('Alone <small>plan, running, delivered</small>'))
    assert.ok(html.includes('Other <small>plan, waiting for CI, delivered</small>'))
  })
  it('a front says on whom under its agent, by title for another front, and nothing when its file does not', () => {
    assert.ok(card('Store app').includes('<span class="chip elsewhere">waiting</span>'))
    assert.ok(card('Store app').includes('</div><div class="wt">Waiting for the app store review since 14:20</div><progress'))
    assert.ok(card('Reports').includes('<div class="wt">Waiting for Billing API</div>'))
    assert.ok(card('Help pages').includes('<span class="chip waiting">waiting</span>'))
    assert.ok(!card('Help pages').includes('class="wt"'))
  })
})

describe('the counters', () => {
  it('count what is delivered apart, never one done, and say nothing at zero', () => {
    const d = (state: string, delivered?: string) => ({ state, delivered })
    assert.deepEqual(progress([d('done', PR), d('running', PR), d('queued', PR), d('running')]), { done: 1, total: 4, dropped: 0, delivered: 2, text: '1 of 4 done, 2\u00a0delivered' })
    assert.equal(progress([d('done'), d('running', PR), d('dropped', PR)]).text, '1 of 2 done, 1\u00a0delivered, 1 dropped')
    assert.equal(progress([d('running')]).text, '0 of 1 done')
  })
  it('the bar still counts what is done', () => assert.match(card('Billing API'), /<progress class="bar" max="4" value="1"/))
  it('the head says it for the whole initiative', () => {
    assert.ok(headHtml(approved).includes('1 of 7 demands done, 3\u00a0delivered</span>'))
    assert.ok(headHtml(view([front('1-api', 'API', 'running', [demand('1-a', 'A', '1-api', 'running')])])).includes('0 of 1 demands done</span>'))
  })
})

describe('the priority', () => {
  const html = priorityPaneHtml(approved)
  it('says on whom each one waits, with no time', () => {
    assert.match(row('Login form', html), /<svg class="mk waiting"[^]*<\/svg>waiting for you \u00b7 Billing API<\/small>/)
    assert.match(row('Invoice import', html), /<svg class="mk elsewhere"[^]*<\/svg>waiting for CI \u00b7 Billing API<\/small>/)
    assert.match(row('Version 2', html), /<\/svg>waiting \u00b7 Store app<\/small>/)
    assert.match(row('Invoice export', html), /<\/svg>done \u00b7 Billing API<\/small>/)
  })
  it('finds a demand with no front', () => {
    const alone = priorityPaneHtml(view([], { noFront: [demand('9-x', 'Alone', '9-gone', 'running', { waitsOn: 'user' })] }))
    assert.match(alone, /<\/svg>waiting for you \u00b7 No front<\/small>/)
  })
})

describe('what does not change', () => {
  it('every text of a wait is escaped', () => {
    const X = '<b>&"'
    const v = view([
      front('1-a', X, 'waiting', [demand('1-d', X, '1-a', 'running', { waitsOn: X, delivered: X }, [plan('1-p', X, '1-d', 'draft', { waitsOn: X })])], { waitsOn: X }),
      front('2-b', 'B', 'waiting', [demand('2-d', 'D', '2-b', 'running', { waitsOn: 'fronts/1-a' })], { waitsOn: 'fronts/1-a' }),
    ])
    for (const html of [frontsPaneHtml(v, NOTHING_OPEN), priorityPaneHtml(v)]) {
      assert.ok(!html.includes('<b>'))
      assert.ok(html.includes('aiting for &lt;b&gt;&amp;&quot;'))
    }
  })
  it('an initiative with none of the keys is drawn as before', () => {
    const old = view([
      front('1-api', 'API', 'running', [demand('1-a', 'A', '1-api', 'running', {}, [plan('1-a-1', 'P', '1-a', 'draft')]), demand('1-b', 'B', '1-api', 'done')]),
      front('2-web', 'Web', 'waiting', [demand('2-a', 'C', '2-web', 'queued')]),
    ])
    assert.equal(frontsPaneHtml(old, NOTHING_OPEN) + priorityPaneHtml(old) + headHtml(old), BEFORE)
  })
})

// What 0.3.2 (6e4a71c) drew for that view
const BEFORE = '<h3 class="sec">Fronts <span>2</span></h3><div class="card front"><div class="ft"><h4>API</h4><span class="chip running">running</span></div><div class="fm"><span class="pg">1 of 2 done</span></div><progress class="bar" max="2" value="1" aria-hidden="true"></progress><div class="rows"><div class="row"><svg class="mk running" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="6"/><path d="M8 4.5a3.5 3.5 0 0 1 0 7z" fill="currentColor" stroke="none"/></svg><span class="rt">A</span><span class="rs running">running</span></div><div class="plan"><svg class="mk draft" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="6"/></svg><span>P <small>plan, draft</small></span></div><div class="row done"><svg class="mk done" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="6"/><path d="M5.3 8.2l1.9 1.9 3.5-3.9"/></svg><span class="rt">B</span><span class="rs done">done</span></div></div></div><div class="card front"><div class="ft"><h4>Web</h4><span class="chip waiting">waiting</span></div><div class="fm"><span class="pg">0 of 1 done</span></div><progress class="bar" max="1" value="0" aria-hidden="true"></progress><div class="rows"><div class="row"><svg class="mk queued" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="6"/></svg><span class="rt">C</span><span class="rs queued">queued</span></div></div></div><p class="hint">The coordinator starts from the top. Moving an item stops nothing already running.</p><div class="card rows"><div class="row q"><span class="no">1</span><span class="rt">A<small><svg class="mk running" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="6"/><path d="M8 4.5a3.5 3.5 0 0 1 0 7z" fill="currentColor" stroke="none"/></svg>running · API</small></span><span class="mv"><button type="button" title="Up" aria-label="Up: A" data-move="up" data-ref="demands/1-a" data-initiative="2026-12-21-acme-billing" disabled><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 12V4M4.5 7.5L8 4l3.5 3.5"/></svg></button><button type="button" title="Down" aria-label="Down: A" data-move="down" data-ref="demands/1-a" data-initiative="2026-12-21-acme-billing"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 4v8M4.5 8.5L8 12l3.5-3.5"/></svg></button><button type="button" title="First" aria-label="First: A" data-move="first" data-ref="demands/1-a" data-initiative="2026-12-21-acme-billing" disabled><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 13V6M4.5 9.5L8 6l3.5 3.5M4 3h8"/></svg></button></span></div><div class="row q"><span class="no"></span><span class="rt">B<small><svg class="mk done" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="6"/><path d="M5.3 8.2l1.9 1.9 3.5-3.9"/></svg>done · API</small></span></div><div class="row q"><span class="no">2</span><span class="rt">C<small><svg class="mk queued" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="6"/></svg>queued · Web</small></span><span class="mv"><button type="button" title="Up" aria-label="Up: C" data-move="up" data-ref="demands/2-a" data-initiative="2026-12-21-acme-billing"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 12V4M4.5 7.5L8 4l3.5 3.5"/></svg></button><button type="button" title="Down" aria-label="Down: C" data-move="down" data-ref="demands/2-a" data-initiative="2026-12-21-acme-billing" disabled><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 4v8M4.5 8.5L8 12l3.5-3.5"/></svg></button><button type="button" title="First" aria-label="First: C" data-move="first" data-ref="demands/2-a" data-initiative="2026-12-21-acme-billing"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 13V6M4.5 9.5L8 6l3.5 3.5M4 3h8"/></svg></button></span></div></div><div class="priority-message" id="priorityMsg-2026-12-21-acme-billing" role="status"></div><div class="ih"><div class="it"><h2>Acme billing</h2><span class="chip open">open</span></div><div class="im">2026-12-21<span class="sum"> · 2 fronts · 1 of 3 demands done</span></div><button type="button" class="btn" data-screen="2026-12-21-acme-billing">Open screen</button><div class="save-message" id="screenMsg-2026-12-21-acme-billing" role="status"></div></div>'
