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
      { ref: 'demands/1-report', kind: 'demand', id: '1-report', title: 'Report', state: 'queued', movable: true, stale: false },
      { ref: 'demands/2-review', kind: 'demand', id: '2-review', title: 'Review', state: 'queued', movable: true, stale: false },
      { ref: 'demands/3-report', kind: 'demand', id: '3-report', title: 'Report 3', state: 'queued', movable: true, stale: false },
    ],
    unreadable: [],
    priorityText: '---\nschema: 1\nkind: priority\nupdated: 2026-12-21T10:00:00Z\nby: plugin\n---\n- demands/1-report\n- demands/2-review\n- demands/3-report\n',
    ...overrides,
  }
}

/** The same view under another title, so a read draws different content. */
function retitled(view: PanelView, title: string): PanelView {
  ;(view.initiative as { title: string }).title = title
  return view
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
test('the panel: imports, reads, listens to workspace.changed from Orca (not from worker), and queues reads', async () => {
  const asked: [string, unknown][] = []
  const answer = okAnswer([minimalView()])
  let contentHtml = ''
  let contentAssignCount = 0
  let holdReads = false
  let resolvers: ((v: unknown) => void)[] = []
  let saveReply: { ok: boolean; message?: string } | null = null
  let moveReply: { ok: boolean; message?: string } = { ok: true }
  let holdMove = false
  let releaseMove: (() => void) | null = null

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
        if (saveReply) return saveReply
        const inp = input as { initiative?: string; text?: string; link?: string }
        // Validate the input format
        if (inp.text === 'A new demand.' && inp.link === 'https://acme.example/n') {
          return { ok: true }
        }
        if (inp.text === 'No link test' && !('link' in inp)) {
          return { ok: true }
        }
        if (inp.text === 'Ship it.') {
          const result = { ok: true }
          return result
        }
        return { ok: false, message: 'Another save is running.' }
      }
      if (name === 'ini.priority.move') {
        if (holdMove) return new Promise((resolve) => { releaseMove = () => resolve(moveReply) })
        return moveReply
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
            content.forget()
            // A real redraw replaces the message elements: start them empty, the page must restore them
            const m = byId('saveMsg-2026-12-21-acme-billing')
            if (m) m.textContent = ''
            const pm = byId('priorityMsg-2026-12-21-acme-billing')
            if (pm) pm.textContent = ''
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

      // --- Save button test: type into textarea, click Save, verify request and message ---
      // Clear form state by updating the view
      // The queued read started while reads were held: release it, or the panel stays reading
      holdReads = false
      for (const r of resolvers.splice(0)) r(answer)
      await settle()
      await settle()
      answer.views = [minimalView()]
      postFrameEvent('workspace.changed')
      await settle()
      await settle()
      await settle()


      // Find the section and form elements
      const section = content.querySelector('[data-initiative="2026-12-21-acme-billing"]')
      assert.ok(section, 'section found')
      const textarea = section!.querySelector('textarea')
      assert.ok(textarea, 'textarea found')
      const linkInput = section!.querySelector('input[type="url"]')
      assert.ok(linkInput, 'link input found')
      const saveBtn = section!.querySelector('[data-save]')
      assert.ok(saveBtn, 'Save button found')

      // Debug: check if saveBtn has click handlers

      // Type into the textarea
      textarea!.value = 'Ship it.'
      // Trigger input event to update formState
      if (textarea!.on['input']) {
        for (const handler of textarea!.on['input']) {
          handler({})
        }
      }

      // Clear asked array; the read that follows the save draws a different answer
      asked.length = 0
      answer.views = [retitled(minimalView(), 'Acme Billing, after the save')]
      const drawsBeforeSave = contentAssignCount

      // Click the Save button
      if (saveBtn!.on['click']) {
        for (const handler of saveBtn!.on['click']) {
          try {
            await handler({})
          } catch (e) {
          }
        }
      }
      // Need extra settles because the save handler fires `void read()` (not awaited)
      await settle()
      await settle()
      await settle()
      await settle()
      await settle()

      // Debug: log what requests were made

      // Verify the ini.backlog.add request
      const addRequests = asked.filter(([n]) => n === 'ini.backlog.add')
      assert.equal(addRequests.length, 1, 'exactly one ini.backlog.add request')
      const addRequest = addRequests[0][1] as { initiative?: string; text?: string; link?: string }
      assert.equal(addRequest.initiative, '2026-12-21-acme-billing')
      assert.equal(addRequest.text, 'Ship it.')

      // Verify ini.read follows
      const saveReadRequests = asked.filter(([n]) => n === 'ini.read')
      assert.ok(saveReadRequests.length >= 1, 'ini.read follows after save')

      assert.ok(contentAssignCount > drawsBeforeSave, 'the read after the save redrew the content')
      // Verify save message shows "Saved." after that redraw
      const saveMsg = byId('saveMsg-2026-12-21-acme-billing')
      assert.ok(saveMsg, 'save message element found')
      assert.equal(saveMsg.textContent, 'Saved.')

      // --- Move button test: click second row's Up button ---
      asked.length = 0
      answer.views = [minimalView()]
      postFrameEvent('workspace.changed')
      await settle()
      await settle()

      // Find move buttons
      const section2 = content.querySelector('[data-initiative="2026-12-21-acme-billing"]')
      assert.ok(section2, 'section found for move test')
      // The panel's own Up button of the second row, as the page attached its listener to it
      const upBtn = section2!
        .querySelectorAll('[data-move]')
        .find((b) => b.dataset.move === 'up' && b.dataset.ref === 'demands/2-review')
      assert.ok(upBtn, 'Up button of the second row found')
      assert.equal(upBtn!.on['click']?.length, 1, 'the panel listens to it once')
      // Refused: the files stay as they were, so the read after it brings the same answer
      moveReply = { ok: false, message: 'Another save is running.' }
      for (const handler of upBtn!.on['click']) handler({})
      // A second press while the first runs sends nothing more
      for (const handler of upBtn!.on['click']) handler({})
      await settle()
      await settle()
      await settle()

      // Verify the ini.priority.move request
      const moveRequests = asked.filter(([n]) => n === 'ini.priority.move')
      assert.equal(moveRequests.length, 1, 'exactly one ini.priority.move request')
      const moveRequest = moveRequests[0][1] as { initiative?: string; ref?: string; how?: string; shown?: string | null }
      assert.equal(moveRequest.ref, 'demands/2-review')
      assert.equal(moveRequest.how, 'up')
      assert.equal(moveRequest.shown, minimalView().priorityText)

      // Verify ini.read follows
      const moveReadRequests = asked.filter(([n]) => n === 'ini.read')
      assert.ok(moveReadRequests.length >= 1, 'ini.read follows after move')

      // After the refusal the drawn move buttons are usable again, and the refusal is shown
      const upAgain = content
        .querySelector('[data-initiative="2026-12-21-acme-billing"]')!
        .querySelectorAll('[data-move]')
        .find((b) => b.dataset.move === 'up' && b.dataset.ref === 'demands/2-review')
      assert.equal(upAgain?.disabled, false, 'the move buttons are enabled again after a refused move')
      assert.equal(byId('priorityMsg-2026-12-21-acme-billing').textContent, 'Another save is running.')

      // --- A move still running when a read redraws: the redrawn buttons wait too ---
      const upOf = () =>
        content
          .querySelector('[data-initiative="2026-12-21-acme-billing"]')!
          .querySelectorAll('[data-move]')
          .find((b) => b.dataset.move === 'up' && b.dataset.ref === 'demands/2-review')!
      // Text typed before the move must survive the redraw that follows it
      const box = content.querySelector('[data-initiative="2026-12-21-acme-billing"]')!.querySelector('textarea')!
      box.value = 'Half typed.'
      for (const handler of box.on['input'] ?? []) handler({})
      moveReply = { ok: true }
      holdMove = true
      asked.length = 0
      for (const handler of upOf().on['click']) handler({})
      await settle()
      // A read lands with a different answer while the move is held, and redraws
      answer.views = [retitled(minimalView(), 'Acme Billing, during the move')]
      postFrameEvent('workspace.changed')
      await settle()
      await settle()
      const redrawnUp = upOf()
      assert.equal(redrawnUp.disabled, true, 'a button drawn while the move runs is disabled')
      // Even a press that reaches it sends nothing more
      redrawnUp.disabled = false
      for (const handler of redrawnUp.on['click']) handler({})
      await settle()
      assert.equal(asked.filter(([n]) => n === 'ini.priority.move').length, 1, 'one move while one runs')
      holdMove = false
      releaseMove!()
      await settle()
      await settle()
      await settle()
      const boxAfter = content.querySelector('[data-initiative="2026-12-21-acme-billing"]')!.querySelector('textarea')!
      assert.equal(boxAfter.value, 'Half typed.', 'typed text survives the redraw after a move')
      assert.equal(upOf().disabled, false, 'the buttons come back once the move ends')
      // Leave the box empty for what follows
      boxAfter.value = ''
      for (const handler of boxAfter.on['input'] ?? []) handler({})

      // --- A refused save in a paused initiative: the message survives a redraw, Save stays enabled ---
      answer.views = [minimalView({ writable: 'paused' })]
      postFrameEvent('workspace.changed')
      await settle()
      await settle()
      saveReply = { ok: false, message: 'Not saved: X.' }
      const section3 = content.querySelector('[data-initiative="2026-12-21-acme-billing"]')
      const textarea3 = section3!.querySelector('textarea')!
      const saveBtn3 = section3!.querySelector('[data-save]')!
      textarea3.value = 'Refused text.'
      for (const handler of textarea3.on['input'] ?? []) handler({})
      asked.length = 0
      for (const handler of saveBtn3.on['click'] ?? []) await handler({})
      await settle()
      await settle()
      assert.equal(asked.filter(([n]) => n === 'ini.backlog.add').length, 1, 'the refused save was sent')
      assert.equal(saveBtn3.disabled, false, 'Save stays enabled in a paused initiative after a refused save')
      assert.equal(byId('saveMsg-2026-12-21-acme-billing').textContent, 'Not saved: X.')

      // The following read draws a different answer: the refusal is still shown
      answer.views = [retitled(minimalView({ writable: 'paused' }), 'Acme Billing, redrawn')]
      const drawsBefore = contentAssignCount
      postFrameEvent('workspace.changed')
      await settle()
      await settle()
      assert.ok(contentAssignCount > drawsBefore, 'the read redrew the content')
      assert.equal(byId('saveMsg-2026-12-21-acme-billing').textContent, 'Not saved: X.')
    }
  )
})
