// Tests for screen.ts over a file whose initiative is not among those of the workspace in focus.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { A, B, both, documentOfB, view, withScreen } from '../test-support/screen-frame'

const other = { ...documentOfB, content: { kind: 'text', text: documentOfB.content.text.replace('title: Web', 'title: Another') } }

test('a file that matches no initiative: the screen says so, and shows none until the person picks', async () => {
  await withScreen({ document: { get: async () => other } }, async ({ byId, press, read, title }) => {
    const html = () => byId('content').innerHTML
    const nothing = () => {
      assert.equal(title(), '')
      assert.ok(html().includes('not among those of the workspace in focus'), html())
      assert.ok(!html().includes('data-save') && !html().includes('data-move') && !html().includes('data-toggle'), 'nothing to write with')
    }
    nothing()
    await read({ state: 'ok', worktree: null, refreshSeconds: 20, views: [view(A, 'Billing')] })
    nothing()
    assert.ok(byId('pick'), 'the only one can be picked too')
    await read(both())
    const select = byId('pick')
    select.value = B
    await press(select, 'change')
    assert.equal(title(), 'Web')
    await read({ state: 'ok', worktree: null, refreshSeconds: 20, views: [view(A, 'Billing')] })
    nothing()
  })
})
