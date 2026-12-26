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
  it('the pick, else the opened file\'s, else none: never a guess', () => {
    assert.equal(chosen([a, b], A, B)?.id, A)
    assert.equal(chosen([a, b], null, B)?.id, B)
    assert.equal(chosen([a, b], null, null), null)
    assert.equal(chosen([], A, B), null)
  })
  it('a pick that is gone gives way until it is back', () => {
    assert.equal(chosen([b], A, B)?.id, B)
    assert.equal(chosen([a, b], A, B)?.id, A)
    assert.equal(chosen([a], null, B), null)
  })
})

const demand = (id: string, title: string, state: 'queued' | 'running' | 'done' = 'queued') =>
  ({ demand: { id, title, front: '', state, stale: false }, plans: [] as PanelView['noDemand'] })
const front = (id: string, title: string, state: 'running' | 'waiting' | 'done', demands: ReturnType<typeof demand>[] = []) =>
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

describe('drawerHead: on whom an item waits, and what is delivered', () => {
  const at = new Date()
  at.setHours(14, 20, 0, 0)
  const waitsSince = at.toISOString().replace(/\.\d+Z$/, 'Z')
  const PR = 'https://github.com/acme/acme-api/pull/12'
  const forYou = { waitsOn: 'user', waitsSince }
  const v = view(A, 'Billing', {
    fronts: [
      { ...front('1-api', 'API', 'running'), demands: [
        { demand: { id: '1-login', title: 'Login', front: '1-api', state: 'running', delivered: PR, stale: false, ...forYou },
          plans: [{ id: '1-login-1', title: 'Form', demand: '1-login', state: 'draft', stale: false, ...forYou }] },
        { demand: { id: '2-export', title: 'Export', front: '1-api', state: 'done', proof: PR, delivered: PR, stale: false, ...forYou }, plans: [] },
        { demand: { id: '3-hook', title: 'Hook', front: '1-api', state: 'running', delivered: X, waitsOn: X, stale: false }, plans: [] },
        { demand: { id: '4-import', title: 'Import', front: '1-api', state: 'running', delivered: 'projects/acme-api feat/import', stale: false }, plans: [] },
      ] },
      { ...front('2-store', 'Store', 'waiting'), front: { id: '2-store', title: 'Store', state: 'waiting', work: ['. feat/store'], waitsOn: 'fronts/1-api', stale: false },
        demands: [{ demand: { id: '5-v2', title: 'Version 2', front: '2-store', state: 'running', stale: false },
          plans: [{ id: '5-v2-1', title: 'Texts', demand: '5-v2', state: 'running', stale: false }] }] },
    ],
    noFront: [{ demand: { id: '6-loose', title: 'Loose', front: '9-none', state: 'queued', stale: false, waitsOn: 'CI' }, plans: [] }],
    noDemand: [{ id: '9-a', title: 'Alone', demand: '9-gone', state: 'running', delivered: PR, stale: false }],
  })
  const read = (ref: string) => {
    const head = drawerHead(v, ref)!
    return [head.match(/<span class="chip([^"]*)">([^<]*)</)!.slice(1).join(' ').trim(), ...[...head.matchAll(/<dt>(.*?)<\/dt><dd>(.*?)<\/dd>/g)].map((m) => `${m[1]}: ${m[2]}`)]
  }
  it('says it of a front, a demand and a plan, with the word and the colour of their row', () => {
    assert.deepEqual(read('fronts/2-store'), ['elsewhere waiting', 'Work: . feat/store', 'Waits: for API'])
    assert.deepEqual(read('demands/1-login'), ['waiting waiting', 'Front: API', 'Waits: for you since 14:20', `Delivered: ${PR}`])
    assert.deepEqual(read('plans/1-login-1'), ['waiting waiting', 'Demand: Login', 'Waits: for you since 14:20'])
  })
  it('says a running demand and its plan wait with their front', () => {
    assert.deepEqual(read('demands/5-v2'), ['elsewhere waiting', 'Front: Store', 'Waits: with its front'])
    assert.deepEqual(read('plans/5-v2-1'), ['elsewhere waiting', 'Demand: Version 2', 'Waits: with its front'])
  })
  it('finds an item with no front or no demand', () => {
    assert.deepEqual(read('demands/6-loose'), ['elsewhere waiting', 'Front: 9-none', 'Waits: for CI'])
    assert.deepEqual(read('plans/9-a'), ['running running', 'Demand: 9-gone', `Delivered: ${PR}`])
  })
  it('says what is delivered with no wait, and nothing of the old keys of one done', () => {
    assert.deepEqual(read('demands/4-import'), ['running running', 'Front: API', 'Delivered: projects/acme-api feat/import'])
    assert.deepEqual(read('demands/2-export'), ['done done', 'Front: API', `Proof: ${PR}`])
  })
  it('escapes both, with no link to press', () => {
    const E = '&lt;b&gt;x&quot;&lt;/b&gt;'
    assert.deepEqual(read('demands/3-hook'), ['elsewhere waiting', 'Front: API', `Waits: for ${E}`, `Delivered: ${E}`])
    assert.ok(!/<b>|<a[ >]/.test(drawerHead(v, 'demands/3-hook')!))
  })
})
