// Tests for panel-view.ts: pure functions for drawing the initiative panel.
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  esc,
  shellHtml,
  viewHtml,
  noneHtml,
  errorHtml,
  PANEL_CSS,
  LOGO_ICON,
  type PanelOkAnswer,
  type PanelView,
} from './panel-view'

// Helper: build a minimal ok view for testing
function minimalView(overrides: Partial<PanelView> = {}): PanelView {
  return {
    id: '2026-12-21-acme-billing',
    ok: true,
    initiative: {
      id: '2026-12-21-acme-billing',
      schema: 1,
      title: 'Acme Billing',
      date: '2026-12-21',
      state: 'open',
      stale: false,
      readOnly: false,
    },
    matchedFront: null,
    writable: true,
    priorityWritable: true,
    fronts: [],
    noFront: [],
    noDemand: [],
    backlog: [],
    priority: [],
    unreadable: [],
    priorityText: null,
    ...overrides,
  }
}

// Helper: build a minimal ok answer for testing
function okAnswer(views: PanelView[]): PanelOkAnswer {
  return {
    state: 'ok',
    worktree: 'acme-web',
    refreshSeconds: 20,
    views,
  }
}

describe('escaping: XSS and special characters', () => {
  test('a title <img src=x onerror=alert(1)> and a body, label, file name and link with special chars appear only escaped', () => {
    const view = minimalView({
      initiative: {
        id: '2026-12-21-acme-billing',
        schema: 1,
        title: '<img src=x onerror=alert(1)>',
        date: '2026-12-21',
        state: 'open',
        stale: false,
        readOnly: false,
      },
      backlog: [
        {
          id: 'b1',
          stale: false,
          state: 'new',
          label: 'Test <script>alert(1)</script>',
          link: 'https://acme.example/<test>&"test"',
        },
      ],
      unreadable: [{ file: 'bad<file>.md', reason: 'not found' }],
      priority: [
        {
          ref: 'backlog/b1',
          kind: 'backlog',
          id: 'b1',
          title: "Test \"quotes\" & 'apostrophes'",
          state: 'new',
          movable: true,
          stale: false,
        },
      ],
    })
    const answer = okAnswer([view])
    const html = viewHtml(answer)

    // Check that XSS payload is escaped
    assert.ok(html.includes('&lt;img'), 'title XSS is escaped with &lt;')
    assert.ok(!html.includes('<img src=x'), 'title XSS raw tag is absent')
    assert.ok(html.includes('&lt;script&gt;'), 'script tag is escaped')
    assert.ok(!html.includes('<script>'), 'script tag raw is absent')

    // Check special chars in link (shown as text)
    assert.ok(html.includes('&lt;test&gt;'), 'link < > are escaped')
    assert.ok(html.includes('&amp;'), 'ampersand is escaped')
    assert.ok(html.includes('&quot;'), 'quotes are escaped')

    // Check file name escaping
    assert.ok(html.includes('bad&lt;file&gt;.md'), 'file name is escaped')

    // Check apostrophe escaping in priority title
    assert.ok(html.includes('&#39;'), 'apostrophes are escaped')
  })
})

describe('backlog links', () => {
  test('a backlog link https://acme.example/x appears as text and the HTML holds no <a at all', () => {
    const view = minimalView({
      backlog: [
        { id: 'b1', stale: false, state: 'new', label: 'Test item', link: 'https://acme.example/x' },
      ],
    })
    const html = viewHtml(okAnswer([view]))

    // Link appears as text
    assert.ok(html.includes('https://acme.example/x'), 'link text is present')
    // No anchor element
    assert.ok(!html.includes('<a'), 'no <a element')
    assert.ok(!html.includes('href='), 'no href attribute')
  })
})

describe('matched front and parallel', () => {
  test('the matched front row has class matched and This worktree; two parallel fronts both show In parallel', () => {
    const view = minimalView({
      matchedFront: 'f1',
      fronts: [
        {
          front: {
            id: 'f1',
            title: 'Front 1',
            state: 'running',
            work: ['acme-web'],
            stale: false,
          },
          matched: true,
          parallel: true,
          demands: [],
        },
        {
          front: {
            id: 'f2',
            title: 'Front 2',
            state: 'running',
            work: ['acme-api'],
            stale: false,
          },
          matched: false,
          parallel: true,
          demands: [],
        },
      ],
    })
    const html = viewHtml(okAnswer([view]))

    // Check matched class and badge
    assert.ok(html.includes('class="card front matched"'), 'matched class present')
    assert.ok(html.includes('This worktree'), 'This worktree badge present')

    // Check both parallel fronts have In parallel
    const parallelMatches = html.match(/In parallel/g)
    assert.equal(parallelMatches?.length, 2, 'both fronts show In parallel')
  })
})

describe('writable notes and disabled state', () => {
  test('each writable value gives its exact note; with writable !== true the textarea, input and Save are disabled', () => {
    // Test closing note
    const closingView = minimalView({ writable: 'closing' })
    const closingHtml = viewHtml(okAnswer([closingView]))
    assert.ok(closingHtml.includes('Closing: new items go to the next initiative.'), 'closing note present')
    assert.ok(closingHtml.includes('disabled'), 'form is disabled when closing')

    // Test newer schema note
    const newerSchemaView = minimalView({ writable: 'newer schema' })
    const newerHtml = viewHtml(okAnswer([newerSchemaView]))
    assert.ok(newerHtml.includes('Read only: this initiative needs a newer Craftar Initiatives.'), 'newer schema note present')

    // Test unreadable note
    const unreadableView = minimalView({ writable: 'unreadable' })
    const unreadHtml = viewHtml(okAnswer([unreadableView]))
    assert.ok(unreadHtml.includes('initiative.md cannot be read right now.'), 'unreadable note present')

    // Test stale initiative note
    const staleView = minimalView({
      writable: true,
      initiative: {
        id: '2026-12-21-acme-billing',
        schema: 1,
        title: 'Acme Billing',
        date: '2026-12-21',
        state: 'open',
        stale: true,
        readOnly: false,
      },
    })
    const staleHtml = viewHtml(okAnswer([staleView]))
    assert.ok(staleHtml.includes('Being written: showing the last good read.'), 'stale note present')

    // Test writable: true has no disabled
    const writableView = minimalView({ writable: true })
    const writableHtml = viewHtml(okAnswer([writableView]))
    // The textarea, input and Save should NOT have disabled when writable: true
    const textareaMatch = writableHtml.match(/<textarea[^>]*>/g)
    const inputMatch = writableHtml.match(/<input[^>]*type="url"[^>]*>/g)
    const saveMatch = writableHtml.match(/<button[^>]*data-save[^>]*>/g)
    assert.ok(textareaMatch && !textareaMatch[0].includes('disabled'), 'textarea not disabled when writable')
    assert.ok(inputMatch && !inputMatch[0].includes('disabled'), 'input not disabled when writable')
    assert.ok(saveMatch && !saveMatch[0].includes('disabled'), 'save button not disabled when writable')
  })
})

describe('priority buttons', () => {
  test('first movable row Up and First disabled, last Down disabled; all disabled when priorityWritable false; gone row shows gone: ref', () => {
    const view = minimalView({
      priorityWritable: true,
      priority: [
        { ref: 'demands/1-first', kind: 'demand', id: '1-first', title: 'First', state: 'queued', movable: true, stale: false },
        { ref: 'demands/2-middle', kind: 'demand', id: '2-middle', title: 'Middle', state: 'queued', movable: true, stale: false },
        { ref: 'demands/3-last', kind: 'demand', id: '3-last', title: 'Last', state: 'queued', movable: true, stale: false },
        { ref: 'demands/9-gone', kind: 'gone', id: '9-gone', movable: false },
      ],
    })
    const html = viewHtml(okAnswer([view]))

    // Check gone row
    assert.ok(html.includes('gone: demands/9-gone'), 'gone row shows gone: ref')
    // Gone row should have no buttons
    assert.ok(!html.includes('data-ref="demands/9-gone"'), 'gone row has no move buttons')

    // Check first row: Up and First disabled (match buttons by data-move and data-ref in any order)
    const firstUpMatch = html.match(/<button[^>]*data-move="up"[^>]*data-ref="demands\/1-first"[^>]*>/g)
    const firstFirstMatch = html.match(/<button[^>]*data-move="first"[^>]*data-ref="demands\/1-first"[^>]*>/g)
    assert.ok(firstUpMatch && firstUpMatch[0].includes('disabled'), 'first row Up is disabled')
    assert.ok(firstFirstMatch && firstFirstMatch[0].includes('disabled'), 'first row First is disabled')

    // Check last row: Down disabled
    const lastDownMatch = html.match(/<button[^>]*data-move="down"[^>]*data-ref="demands\/3-last"[^>]*>/g)
    assert.ok(lastDownMatch && lastDownMatch[0].includes('disabled'), 'last row Down is disabled')

    // Test priorityWritable: false disables all buttons
    const noWriteView = minimalView({
      priorityWritable: false,
      priority: [
        { ref: 'demands/1-first', kind: 'demand', id: '1-first', title: 'First', state: 'queued', movable: true, stale: false },
      ],
    })
    const noWriteHtml = viewHtml(okAnswer([noWriteView]))
    const allMoveButtons = noWriteHtml.match(/<button[^>]*data-move[^>]*>/g) || []
    assert.ok(allMoveButtons.length > 0, 'has move buttons')
    for (const btn of allMoveButtons) {
      assert.ok(btn.includes('disabled'), 'all move buttons disabled when priorityWritable false')
    }
  })

  test('data-ref values are escaped', () => {
    const view = minimalView({
      priorityWritable: true,
      priority: [
        { ref: 'demands/test-with-"quotes"' as `demands/${string}`, kind: 'demand', id: 'test-with-"quotes"', title: 'Test', state: 'queued', movable: true, stale: false },
      ],
    })
    const html = viewHtml(okAnswer([view]))
    // The ref should be escaped
    assert.ok(html.includes('&quot;'), 'ref with quotes is escaped')
    assert.ok(!html.includes('data-ref="demands/test-with-"'), 'raw quotes in ref are not present')
  })
})

describe('state none and error', () => {
  test('state: none and state: error draw their message', () => {
    const noneHtmlResult = noneHtml({ state: 'none', worktree: 'acme-web', refreshSeconds: 20, message: 'No workspace in focus.' })
    assert.ok(noneHtmlResult.includes('No workspace in focus.'), 'none message shown')

    const errorHtmlResult = errorHtml({ state: 'error', refreshSeconds: 20, message: 'Could not read the workspaces from Orca.' })
    assert.ok(errorHtmlResult.includes('Could not read the workspaces from Orca.'), 'error message shown')
  })

  test('no text holds U+2013 or U+2014 (scan module strings)', async () => {
    // Import the module source to check for em/en dashes
    const { readFileSync } = await import('node:fs')
    const source = readFileSync(new URL('./panel-view.ts', import.meta.url), 'utf8')

    assert.ok(!source.includes('\u2013'), 'no en dash in source')
    assert.ok(!source.includes('\u2014'), 'no em dash in source')
  })
})

describe('CSS rules', () => {
  test('the CSS holds overflow-x: hidden and overflow-wrap: anywhere', () => {
    assert.ok(PANEL_CSS.includes('overflow-x: hidden'), 'overflow-x: hidden present')
    assert.ok(PANEL_CSS.includes('overflow-wrap: anywhere'), 'overflow-wrap: anywhere present')
  })

  /** The body of the first rule of this selector that starts a line, in the base sheet or in the wide block. */
  const wideAt = PANEL_CSS.indexOf('@media (min-width: 520px) {')
  const baseCss = wideAt === -1 ? PANEL_CSS : PANEL_CSS.slice(0, wideAt)
  const wideCss = wideAt === -1 ? '' : PANEL_CSS.slice(wideAt)
  const rule = (css: string, selector: string): string => {
    const lines = css.split('\n')
    const start = lines.findIndex((l) => l.trim() === `${selector} {`)
    assert.notEqual(start, -1, `${selector} has a rule`)
    const end = lines.findIndex((l, i) => i > start && l.trim() === '}')
    return lines.slice(start + 1, end).map((l) => l.trim()).join(' ')
  }

  test('the panel keeps the padding of Craftar Graph, narrow, with a top inset of its own', () => {
    assert.match(rule(baseCss, 'header'), /(^| )padding: 10px 12px;/)
    const content = rule(baseCss, '.content')
    assert.match(content, /(^| )padding: 10px 2px 24px 12px;/)
    assert.match(content, /(^| )gap: 10px;/)
    assert.match(rule(baseCss, '.card'), /(^| )padding: 10px 12px;/)
  })

  test('the scroll bar has its room kept, so the right margin does not move when the page scrolls', () => {
    const content = rule(baseCss, '.content')
    assert.match(content, /(^| )scrollbar-gutter: stable;/)
    assert.match(content, /(^| )scrollbar-width: thin;/)
  })

  test('the panel keeps the padding of Craftar Graph from 520 px on, with a top inset of its own', () => {
    assert.match(rule(wideCss, 'header'), /(^| )padding-inline: 24px;/)
    assert.match(rule(wideCss, '.content'), /(^| )padding: 12px 13px 24px 24px;/)
    assert.match(rule(wideCss, '.content'), /(^| )gap: 12px;/)
    assert.match(rule(wideCss, '.card'), /(^| )padding: 12px 16px;/)
  })
})

// The store icon's markup (the logo's squares as list bullets with three grey lines, on the dark tile)
const EXPECTED_LOGO = '<svg class="logo" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><rect width="64" height="64" rx="10" fill="#0A0E13"/><g transform="translate(4.48 4.48) scale(2.29)"><path d="M2.2 2h3.6a1.2 1.2 0 0 1 1.2 1.2v3.6a1.2 1.2 0 0 1 -1.2 1.2h-3.6a1.2 1.2 0 0 1 -1.2 -1.2v-3.6a1.2 1.2 0 0 1 1.2 -1.2z" fill="#E7ECF1"/><path d="M2.2 9h3.6a1.2 1.2 0 0 1 1.2 1.2v3.6a1.2 1.2 0 0 1 -1.2 1.2h-3.6a1.2 1.2 0 0 1 -1.2 -1.2v-3.6a1.2 1.2 0 0 1 1.2 -1.2z" fill="#E9915A"/><path d="M2.2 16h3.6a1.2 1.2 0 0 1 1.2 1.2v3.6a1.2 1.2 0 0 1 -1.2 1.2h-3.6a1.2 1.2 0 0 1 -1.2 -1.2v-3.6a1.2 1.2 0 0 1 1.2 -1.2z" fill="#7FB4D6"/><path d="M11 4h11a1 1 0 0 1 1 1a1 1 0 0 1 -1 1h-11a1 1 0 0 1 -1 -1a1 1 0 0 1 1 -1zM11 11h11a1 1 0 0 1 1 1a1 1 0 0 1 -1 1h-11a1 1 0 0 1 -1 -1a1 1 0 0 1 1 -1zM11 18h7a1 1 0 0 1 1 1a1 1 0 0 1 -1 1h-7a1 1 0 0 1 -1 -1a1 1 0 0 1 1 -1z" fill="#8A96A3"/></g></svg>'

describe('shell and header', () => {
  test('shell has Craftar Initiatives header and Read again button', () => {
    const shell = shellHtml('acme-web')
    assert.ok(shell.includes('Craftar Initiatives'), 'header has title')
    assert.ok(shell.includes('Read again'), 'Read again button present')
    assert.ok(shell.includes('acme-web'), 'worktree name shown')
  })

  test('shell contains the logo SVG with correct attributes before h1', () => {
    const shell = shellHtml('acme-web')
    assert.ok(shell.includes('<svg class="logo" viewBox="0 0 64 64" aria-hidden="true" focusable="false">'), 'logo SVG with correct attributes')
    assert.equal(LOGO_ICON, EXPECTED_LOGO, 'the logo markup is exactly the chosen one')
    assert.ok(shell.includes(LOGO_ICON), 'the shell holds the logo markup')
    const headerIdx = shell.indexOf('<header>')
    const logoIdx = shell.indexOf('class="logo"')
    const h1Idx = shell.indexOf('<h1>')
    assert.ok(logoIdx > headerIdx, 'logo is after header')
    assert.ok(logoIdx < h1Idx, 'logo is before h1')
  })

  test('shell contains the logo colours exactly once each', () => {
    const shell = shellHtml('acme-web')
    const whiteMatches = shell.match(/fill="#E7ECF1"/g)
    const orangeMatches = shell.match(/fill="#E9915A"/g)
    const blueMatches = shell.match(/fill="#7FB4D6"/g)
    const greyMatches = shell.match(/fill="#8A96A3"/g)
    assert.equal(whiteMatches?.length, 1, 'white colour appears once')
    assert.equal(orangeMatches?.length, 1, 'orange colour appears once')
    assert.equal(blueMatches?.length, 1, 'blue colour appears once')
    assert.equal(greyMatches?.length, 1, 'grey colour appears once')
  })

  test('shell with null worktree still contains the logo', () => {
    const shell = shellHtml(null)
    assert.ok(shell.includes('<svg class="logo" viewBox="0 0 64 64" aria-hidden="true" focusable="false">'), 'logo present with null worktree')
  })

  test('PANEL_CSS contains svg.logo rule with width, height and flex: none', () => {
    assert.ok(PANEL_CSS.includes('svg.logo {'), 'svg.logo rule exists')
    const logoRuleStart = PANEL_CSS.indexOf('svg.logo {')
    const logoRuleEnd = PANEL_CSS.indexOf('}', logoRuleStart)
    const logoRule = PANEL_CSS.slice(logoRuleStart, logoRuleEnd + 1)
    assert.ok(logoRule.includes('width: 20px'), 'logo rule has width: 20px')
    assert.ok(logoRule.includes('height: 20px'), 'logo rule has height: 20px')
    assert.ok(logoRule.includes('flex: none'), 'logo rule has flex: none')
  })

  test('LOGO_ICON holds the same shapes as assets/icon.svg', () => {
    const svgFile = readFileSync(join(import.meta.dirname, '..', 'assets/icon.svg'), 'utf8')

    // Every tag in document order, the XML comment dropped, the opening <svg> tag dropped (its attributes differ by design)
    const tags = (text: string): string[] =>
      (text.replace(/<!--[\s\S]*?-->/g, '').match(/<\/?[a-z][^>]*>/g) ?? []).filter((t) => !t.startsWith('<svg'))

    assert.deepEqual(tags(LOGO_ICON), tags(svgFile), 'the header and store icon cannot drift apart')
  })
})

describe('esc function', () => {
  test('esc escapes all five special characters', () => {
    assert.equal(esc('<'), '&lt;')
    assert.equal(esc('>'), '&gt;')
    assert.equal(esc('&'), '&amp;')
    assert.equal(esc('"'), '&quot;')
    assert.equal(esc("'"), '&#39;')
    assert.equal(esc('<script>alert("xss")</script>'), '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;')
  })
})

// Test: a view whose front state is <b>x</b> shows &lt;b&gt;x&lt;/b&gt;
describe('paused and stale writable notes', () => {
  test('a paused view shows the paused notice and its New form is enabled', () => {
    const view = minimalView({
      writable: 'paused' as PanelView['writable'],
      initiative: {
        id: '2026-12-21-acme-billing',
        schema: 1,
        title: 'Acme Billing',
        date: '2026-12-21',
        state: 'paused',
        stale: false,
        readOnly: false,
      },
    })
    const html = viewHtml(okAnswer([view]))

    // Check the paused notice appears
    assert.ok(html.includes('Paused: writes still allowed.'), 'paused notice present')

    // Check the New form is enabled (not disabled)
    const textareaMatch = html.match(/<textarea[^>]*>/g)
    const inputMatch = html.match(/<input[^>]*type="url"[^>]*>/g)
    const saveMatch = html.match(/<button[^>]*data-save[^>]*>/g)
    assert.ok(textareaMatch && !textareaMatch[0].includes('disabled'), 'textarea not disabled when paused')
    assert.ok(inputMatch && !inputMatch[0].includes('disabled'), 'input not disabled when paused')
    assert.ok(saveMatch && !saveMatch[0].includes('disabled'), 'save button not disabled when paused')
  })

  test('a stale view shows the stale notice, not the unreadable one, and Save is disabled', () => {
    const view = minimalView({
      writable: 'unreadable',
      initiative: {
        id: '2026-12-21-acme-billing',
        schema: 1,
        title: 'Acme Billing',
        date: '2026-12-21',
        state: 'open',
        stale: true,
        readOnly: false,
      },
    })
    const html = viewHtml(okAnswer([view]))

    // Check the stale notice appears, not the unreadable one
    assert.ok(html.includes('Being written: showing the last good read.'), 'stale notice present')
    assert.ok(!html.includes('initiative.md cannot be read right now.'), 'unreadable notice absent')

    // Check the Save button is disabled (writable is not true)
    const saveMatch = html.match(/<button[^>]*data-save[^>]*>/g)
    assert.ok(saveMatch && saveMatch[0].includes('disabled'), 'save button disabled when stale')
  })
})

describe('state value escaping', () => {
  test('a front with state <b>x</b> shows it escaped', () => {
    // Build a view with a front that has a malicious state value (simulated)
    // Since states are constrained, we test that any state value passed through is escaped
    const view = minimalView({
      fronts: [
        {
          front: {
            id: 'f1',
            title: 'Front 1',
            state: '<b>x</b>' as 'running', // simulating a bad state for XSS testing
            work: [],
            stale: false,
          },
          matched: false,
          parallel: false,
          demands: [],
        },
      ],
    })
    const html = viewHtml(okAnswer([view]))
    // The state should be escaped
    assert.ok(html.includes('&lt;b&gt;x&lt;/b&gt;'), 'front state is escaped')
    assert.ok(!html.includes('<b>x</b>'), 'raw <b> tag is not present')
  })
})

describe('a stale priority.md', () => {
  test('the priority section says it is being written, no initiative note appears, and the move buttons are disabled', () => {
    const rows: PanelView['priority'] = [
      { ref: 'demands/1-a', kind: 'demand', id: '1-a', title: 'A', state: 'queued', movable: true, stale: false },
      { ref: 'demands/2-b', kind: 'demand', id: '2-b', title: 'B', state: 'queued', movable: true, stale: false },
    ]
    const html = viewHtml(okAnswer([minimalView({ priority: rows, priorityWritable: false, priorityStale: true })]))
    assert.ok(html.includes('priority.md is being written: showing the last good read.'))
    assert.ok(!html.includes('Being written: showing the last good read.'))
    const moves = html.match(/<button[^>]*data-move[^>]*>/g) ?? []
    assert.equal(moves.length, 6)
    assert.ok(moves.every((b) => / disabled/.test(b)))
  })
})

describe('an unreadable priority row', () => {
  test('a folder says the item may be behind something in it; a file is named', () => {
    const rows: PanelView['priority'] = [
      { ref: 'backlog/20261221090100-a3f9c2', kind: 'unreadable', id: '20261221090100-a3f9c2', file: 'demands/', movable: false },
      { ref: 'demands/3-report', kind: 'unreadable', id: '3-report', file: 'demands/3-report.md', movable: false },
    ]
    const html = viewHtml(okAnswer([minimalView({ priority: rows })]))
    assert.ok(html.includes('backlog/20261221090100-a3f9c2: may be behind something in demands/ that cannot be read'))
    assert.ok(html.includes('cannot be read: demands/3-report.md'))
  })
})

describe('Open screen', () => {
  const ID = '2026-12-21-acme-billing'
  const at = (more: Partial<PanelView>): string =>
    viewHtml({ state: 'ok', worktree: null, refreshSeconds: 20, views: [{
      id: ID, ok: true,
      initiative: { id: ID, schema: 1, title: 'Billing', date: '2026-12-21', state: 'open', stale: false, readOnly: false },
      matchedFront: null, writable: true, priorityWritable: true, fronts: [], noFront: [], noDemand: [], backlog: [],
      priority: [], unreadable: [], priorityText: null, ...more,
    }] })
  const BUTTON = `<button type="button" class="btn" data-screen="${ID}">Open screen</button>`
  test('is in the head, which every tab shows, whatever the initiative takes', () => {
    for (const writable of [true, 'paused', 'closing', 'newer schema'] as const) {
      const html = at({ writable })
      const head = html.slice(0, html.indexOf('<div class="pane'))
      assert.ok(head.includes(BUTTON), String(writable))
      assert.ok(head.includes(`id="screenMsg-${ID}" role="status"`), String(writable))
    }
  })
  test('is not on an initiative that cannot be read', () => {
    assert.ok(!at({ ok: false, initiative: undefined, writable: 'unreadable' }).includes('Open screen'))
  })
})
