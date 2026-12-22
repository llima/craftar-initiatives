// Tests for src/screen-view.ts: which initiative the screen shows, and its HTML.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { chosen, drawerHead, pickView, screenHtml, screenShellHtml } from './screen-view'
import { SCREEN_CSS } from './screen-styles'
import { NOTHING_OPEN, viewHtml, type PanelView } from './panel-view'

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

const demand = (id: string, title: string, state: 'queued' | 'running' | 'done' = 'queued') =>
  ({ demand: { id, title, front: '', state, stale: false }, plans: [] as PanelView['noDemand'] })
const front = (id: string, title: string, state: 'running' | 'done', demands: ReturnType<typeof demand>[] = []) =>
  ({ front: { id, title, state, work: [], stale: false }, matched: false, parallel: false, demands })
const X = '<b>x"</b>'
const full = view(A, X, {
  fronts: [front('1-api', 'API', 'running', [{ ...demand('1-login', 'Login'), plans: [{ id: '1-login-1', title: 'Login plan', demand: '1-login', state: 'draft', stale: false }] }]), front('2-old', 'Old', 'done')],
  noFront: [demand('2-loose', 'Loose')],
  noDemand: [{ id: '9-plan', title: 'Lone plan', demand: '9', state: 'draft', stale: false }],
  priority: [
    { kind: 'demand', id: '1-login', ref: 'demands/1-login', title: 'Login', state: 'queued', stale: false, movable: true },
    { kind: 'gone', id: '7-gone', ref: 'demands/7-gone', movable: false },
  ],
  backlog: [{ id: 'i1', state: 'new', stale: false, label: X }],
  unreadable: [{ file: 'plans/bad.md', reason: 'x' }],
})
const keys = (html: string) => [...html.matchAll(/data-item="([^"]*)" data-key="([^"]*)"/g)].map((m) => [m[1], m[2]])
const OPEN = { form: new Set<string>(), done: new Map([[A, true]]) }

describe('screenHtml', () => {
  const html = screenHtml(full, [full], OPEN)
  it('draws every group of the initiative at once', () => {
    for (const text of ['Fronts <span>1</span>', 'No front <span>1</span>', 'No demand <span>1</span>', 'Done and parked <span>1</span>',
      '<h3 class="sec">Priority</h3>', 'New item', 'Backlog <span class="n">1 new</span>', 'Cannot read: plans/bad.md', 'gone: demands/7-gone', '2 fronts']) {
      assert.ok(html.includes(text), text)
    }
    assert.ok(html.includes(`<section data-initiative="${A}">`), 'the forms and the moves find their initiative')
  })
  it('opens each item by a button whose key also says where it is', () => {
    assert.deepEqual(keys(html), [
      ['initiative', 'head:initiative'],
      ['fronts/1-api', 'front:fronts/1-api'],
      ['demands/1-login', 'demand:demands/1-login'],
      ['plans/1-login-1', 'plan:plans/1-login-1'],
      ['demands/2-loose', 'demand:demands/2-loose'],
      ['plans/9-plan', 'plan:plans/9-plan'],
      ['fronts/2-old', 'front:fronts/2-old'],
      ['demands/1-login', 'priority:demands/1-login'],
      ['backlog/i1', 'backlog:backlog/i1'],
    ])
  })
  it('escapes a title in the button, the head and the select', () => {
    const two = screenHtml(full, [full, b], OPEN)
    assert.ok(!two.includes('<b>'))
    assert.equal(two.split('&lt;b&gt;x&quot;&lt;/b&gt;').length - 1, 3, 'the head, the option and the backlog item')
  })
  it('has a select only with more than one initiative, also on an unreadable one', () => {
    assert.ok(!html.includes('<select'))
    const two = screenHtml(bad, [a, bad], OPEN)
    assert.match(two, /<select id="pick" data-key="pick">/)
    assert.ok(two.includes(`<option value="${A}">Billing</option>`))
    assert.ok(two.includes(`<option value="${bad.id}" selected>${bad.id}</option>`))
    assert.ok(two.includes('>unreadable</span>'))
  })
  it('does not offer to open itself', () => assert.ok(!html.includes('Open screen')))
  it('leaves the panel with no item button', () => {
    const panel = viewHtml({ state: 'ok', worktree: null, refreshSeconds: 20, views: [full] }, NOTHING_OPEN)
    assert.ok(!/data-item|data-key/.test(panel))
  })
})

describe('the screen\'s shell and CSS', () => {
  it('holds what the page needs', () => {
    const shell = screenShellHtml()
    for (const id of ['content', 'readAgain', 'drawer']) assert.ok(shell.includes(`id="${id}"`), id)
    assert.ok(!shell.includes('data-show'), 'no pane is hidden')
    assert.match(shell, /<aside[^>]*id="drawer"[^>]*hidden/)
  })
  it('uses no variable that is not defined', () => {
    const used = new Set([...SCREEN_CSS.matchAll(/var\((--ini-[a-z-]+)/g)].map((m) => m[1]))
    const defined = new Set([...SCREEN_CSS.matchAll(/^\s*(--ini-[a-z-]+):/gm)].map((m) => m[1]))
    assert.deepEqual([...used].filter((v) => !defined.has(v)), [])
    assert.ok(!SCREEN_CSS.includes('--sg-'))
  })
})

describe('drawerHead: what is known of the open item', () => {
  const rich = view(A, 'Billing', {
    fronts: [{ ...front('1-api', 'API', 'running'), front: { id: '1-api', title: 'API', state: 'running', agent: 'agent 2', work: ['. feat/a', 'projects/acme-api feat/a'], stale: false },
      demands: [{ demand: { id: '1-login', title: X, front: '1-api', state: 'done', proof: 'https://acme.example/pull/1', from: 'backlog/i1', link: 'https://acme.example/x', created: '2026-12-21T09:00:00Z', stale: false },
        plans: [{ id: '1-login-1', title: 'Login plan', demand: '1-login', state: 'draft', stale: false }] }] }],
    noFront: [{ demand: { id: '2-loose', title: 'Loose', front: '9-none', state: 'queued', stale: false }, plans: [] }],
    backlog: [{ id: 'i1', state: 'new', stale: false, label: 'Idea', created: '2026-12-21T09:01:00Z' }],
  }, 'r-1')
  const pairs = (ref: string) => [...drawerHead(rich, ref)!.matchAll(/<dt>(.*?)<\/dt><dd>(.*?)<\/dd>/g)].map((m) => `${m[1]}: ${m[2]}`)
  it('holds only what the item has', () => {
    assert.deepEqual(pairs('initiative'), ['Date: 2026-12-21', 'Run: r-1'])
    assert.deepEqual(pairs('fronts/1-api'), ['Agent: agent 2', 'Work: . feat/a', 'Work: projects/acme-api feat/a'])
    assert.deepEqual(pairs('demands/1-login'), ['Front: API', 'Proof: https://acme.example/pull/1', 'From: backlog/i1', 'Link: https://acme.example/x', 'Created: 2026-12-21T09:00:00Z'])
    assert.deepEqual(pairs('demands/2-loose'), ['Front: 9-none'], 'a front that does not exist shows by its id')
    assert.deepEqual(pairs('plans/1-login-1'), ['Demand: &lt;b&gt;x&quot;&lt;/b&gt;'])
    assert.deepEqual(pairs('backlog/i1'), ['Created: 2026-12-21T09:01:00Z'])
  })
  it('is null for an item that is not there, and escapes, with no link to press', () => {
    assert.equal(drawerHead(rich, 'demands/9-gone'), null)
    const head = drawerHead(rich, 'demands/1-login')!
    assert.ok(!/<b>|<a[ >]/.test(head))
  })
})
