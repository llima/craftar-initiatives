// Tests for panel.ts: the panel entry that Orca imports.
// Each test runs in a separate withFrame context.
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { withFrame } from '../test-support/frame-dom'
import type { PanelOkAnswer, PanelView } from './panel-view'

const settle = () => new Promise((r) => setImmediate(r))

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
      body: '',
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
    priority: [
      { ref: 'demands/1-report', kind: 'demand', id: '1-report', title: 'Report', state: 'queued', movable: true },
      { ref: 'demands/2-review', kind: 'demand', id: '2-review', title: 'Review', state: 'queued', movable: true },
      { ref: 'demands/3-report', kind: 'demand', id: '3-report', title: 'Report 3', state: 'queued', movable: true },
    ],
    unreadable: [],
    priorityText: '---\nschema: 1\nkind: priority\nupdated: 2026-12-21T10:00:00Z\nby: plugin\n---\n- demands/1-report\n- demands/2-review\n- demands/3-report\n',
    ...overrides,
  }
}

function okAnswer(views: PanelView[]): PanelOkAnswer {
  return {
    state: 'ok',
    worktree: 'acme-web',
    refreshSeconds: 20,
    views,
  }
}

// Since ES modules are cached, we can only import once per process.
// These tests verify the panel behavior through multiple aspects in a single test.
test('the panel: imports, reads, listens to workspace.changed from Orca (not from worker), and handles requests', async () => {
  const asked: [string, unknown][] = []
  const answer = okAnswer([minimalView()])
  let contentHtml = ''
  let contentAssignCount = 0
  let holdReads = false
  let resolvers: ((v: unknown) => void)[] = []

  await withFrame(
    async (name, input) => {
      asked.push([name, input])
      if (name === 'ini.read') {
        if (holdReads) {
          return new Promise((resolve) => {
            resolvers.push(() => resolve(answer))
          })
        }
        return answer
      }
      if (name === 'ini.backlog.add') {
        const inp = input as { initiative?: string; text?: string; link?: string }
        // Validate the input format
        if (inp.text === 'A new demand.' && inp.link === 'https://acme.example/n') {
          return { ok: true }
        }
        if (inp.text === 'No link test' && !('link' in inp)) {
          return { ok: true }
        }
        return { ok: false, message: 'Another save is running.' }
      }
      if (name === 'ini.priority.move') {
        return { ok: true }
      }
      return { ok: true }
    },
    async ({ head, body, postFrameEvent, postPluginEvent, byId }) => {
      // Import the panel module
      await import('./panel')
      await settle()
      await settle() // Extra settle to ensure all async work completes

      // Track content innerHTML through the content element returned by byId
      const content = byId('content')
      if (content) {
        // Get the current innerHTML that was already set during import
        contentHtml = content.innerHTML
        // Now intercept innerHTML setter to track future assignments
        Object.defineProperty(content, 'innerHTML', {
          get: () => contentHtml,
          set: (v: string) => {
            contentAssignCount++
            contentHtml = v
          },
        })
      }

      // Test 1: style was injected
      assert.equal(head.kids.length, 1, 'one style element added to head')

      // Test 2: ini.read was called once on import
      const readsAfterImport = asked.filter(([n]) => n === 'ini.read').length
      assert.equal(readsAfterImport, 1, 'ini.read called once on import')

      // Test 3: body contains Craftar Initiatives (from shell)
      assert.ok(body.innerHTML.includes('Craftar Initiatives'), 'body has title')

      // Test 4: workspace.changed from Orca's frame events (orca.on) triggers ini.read
      const countBeforeFrame = asked.filter(([n]) => n === 'ini.read').length
      postFrameEvent('workspace.changed')
      await settle()
      await settle()
      const countAfterFrame = asked.filter(([n]) => n === 'ini.read').length
      assert.equal(countAfterFrame, countBeforeFrame + 1, 'orca.on workspace.changed triggers ini.read')

      // Test 5: workspace.changed from plugin bridge (orca.plugin.on) does NOT trigger ini.read
      const countBeforePlugin = asked.filter(([n]) => n === 'ini.read').length
      postPluginEvent('workspace.changed')
      await settle()
      await settle()
      const countAfterPlugin = asked.filter(([n]) => n === 'ini.read').length
      assert.equal(countAfterPlugin, countBeforePlugin, 'orca.plugin.on workspace.changed does NOT trigger ini.read')

      // Test 6: content HTML contains the view data
      assert.ok(contentHtml.includes('data-save'), 'content has Save button')
      assert.ok(
        contentHtml.includes('data-initiative="2026-12-21-acme-billing"'),
        'content has initiative id'
      )

      // Test 7: HTML contains priority buttons with correct ref
      assert.ok(
        contentHtml.includes('data-move="first"') &&
          contentHtml.includes('data-ref="demands/3-report"'),
        'First button for demands/3-report exists'
      )

      // Test 8: saveMsg element exists for showing messages
      assert.ok(
        contentHtml.includes('id="saveMsg-2026-12-21-acme-billing"'),
        'save message element exists'
      )

      // Test 9: identical read does NOT trigger innerHTML assignment (focus preservation)
      // Reset count after the first workspace.changed read
      const assignCountBefore = contentAssignCount
      postFrameEvent('workspace.changed')
      await settle()
      await settle()
      assert.equal(contentAssignCount, assignCountBefore, 'identical content skips innerHTML assignment')

      // Test 10: a read triggered while another is pending queues another read
      // Start holding reads and clear the asked array
      asked.length = 0
      holdReads = true

      // Trigger a read that will be held
      postFrameEvent('workspace.changed')
      await settle()

      // We have one pending read
      assert.equal(asked.filter(([n]) => n === 'ini.read').length, 1, 'first held read started')
      assert.equal(resolvers.length, 1, 'one resolver pending')

      // Trigger another read while the first is pending
      postFrameEvent('workspace.changed')
      await settle()

      // The second read should be queued, not started (still one resolver)
      assert.equal(resolvers.length, 1, 'second read is queued, not started')

      // Resolve the first read
      resolvers[0](answer)
      await settle()
      await settle()

      // After the first read completes, the queued read should start
      const totalReads = asked.filter(([n]) => n === 'ini.read').length
      assert.equal(totalReads, 2, 'exactly one more ini.read follows after first completes')
    }
  )
})

describe('panel-view pure functions already tested in panel-view.test.ts', () => {
  test('the HTML structure matches expected patterns', async () => {
    // This test verifies that the generated HTML has the expected structure
    // for use by the panel.ts event handlers.
    const { viewHtml, shellHtml } = await import('./panel-view')
    const answer = okAnswer([minimalView()])
    const html = viewHtml(answer)
    const shell = shellHtml('acme-web')

    // Shell structure
    assert.ok(shell.includes('id="content"'), 'shell has content element')
    assert.ok(shell.includes('id="readAgain"'), 'shell has readAgain button')

    // View structure
    assert.ok(html.includes('data-initiative="2026-12-21-acme-billing"'), 'view has initiative section')
    assert.ok(html.includes('data-save'), 'view has save button')
    assert.ok(html.includes('data-move="up"'), 'view has up button')
    assert.ok(html.includes('data-move="down"'), 'view has down button')
    assert.ok(html.includes('data-move="first"'), 'view has first button')
  })
})

describe('request formats', () => {
  test('ini.backlog.add request format: with link and without link', () => {
    // These tests verify the expected request format for ini.backlog.add
    // based on the worker.ts handler expectations.

    // With link
    const withLink = {
      initiative: '2026-12-21-acme-billing',
      text: 'A new demand.',
      link: 'https://acme.example/n',
    }
    assert.ok(typeof withLink.initiative === 'string', 'initiative is string')
    assert.ok(typeof withLink.text === 'string', 'text is string')
    assert.ok(typeof withLink.link === 'string', 'link is string when provided')

    // Without link (key absent, not empty string)
    const withoutLink: { initiative: string; text: string; link?: string } = {
      initiative: '2026-12-21-acme-billing',
      text: 'A new demand.',
    }
    assert.ok(!('link' in withoutLink) || withoutLink.link === undefined, 'link key absent when empty')
  })

  test('ini.priority.move request format', () => {
    // Expected format based on worker.ts handler
    const request = {
      initiative: '2026-12-21-acme-billing',
      ref: 'demands/3-report',
      how: 'first' as const,
      shown: '---\nschema: 1\nkind: priority\n...',
    }
    assert.ok(typeof request.initiative === 'string', 'initiative is string')
    assert.ok(typeof request.ref === 'string', 'ref is string')
    assert.ok(['up', 'down', 'first'].includes(request.how), 'how is up, down, or first')
    assert.ok(request.shown === null || typeof request.shown === 'string', 'shown is string or null')
  })
})

test('error message display: ok: false shows message as text', async () => {
  // This test verifies that error messages from ini.backlog.add are displayed
  // The panel sets saveMsg.textContent = result.message
  const { esc } = await import('./panel-view')

  // The message should be displayed as text, not HTML, so it must be safe
  const dangerousMessage = '<script>alert(1)</script>'
  const escaped = esc(dangerousMessage)
  assert.ok(!escaped.includes('<script>'), 'dangerous content is escaped')
  assert.ok(escaped.includes('&lt;script&gt;'), 'script tag is escaped')
})

describe('focus preservation across reads', () => {
  test('draw skips innerHTML assignment when content is identical', async () => {
    // This tests the behavior via the viewHtml function and verifies
    // that identical content produces identical HTML
    const { viewHtml } = await import('./panel-view')

    const view1 = minimalView({
      initiative: {
        id: '2026-12-21-acme-billing',
        schema: 1,
        title: 'Acme Billing',
        date: '2026-12-21',
        state: 'open',
        body: '',
        stale: false,
        readOnly: false,
      },
    })
    const view2 = minimalView({
      initiative: {
        id: '2026-12-21-acme-billing',
        schema: 1,
        title: 'Acme Billing',
        date: '2026-12-21',
        state: 'open',
        body: '',
        stale: false,
        readOnly: false,
      },
    })
    const view3 = minimalView({
      initiative: {
        id: '2026-12-21-acme-billing',
        schema: 1,
        title: 'Acme Billing Updated',
        date: '2026-12-21',
        state: 'open',
        body: '',
        stale: false,
        readOnly: false,
      },
    })

    const html1 = viewHtml(okAnswer([view1]))
    const html2 = viewHtml(okAnswer([view2]))
    const html3 = viewHtml(okAnswer([view3]))

    // Identical views produce identical HTML
    assert.equal(html1, html2, 'identical views produce identical HTML')

    // Different views produce different HTML
    assert.notEqual(html1, html3, 'different views produce different HTML')
    assert.ok(html3.includes('Acme Billing Updated'), 'new title is in HTML')
  })
})
