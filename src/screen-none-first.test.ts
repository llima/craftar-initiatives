// Tests for screen.ts when its first read finds no initiative: the workspace changes a moment after the tab opens.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { both, documentOfB, withScreen } from '../test-support/screen-frame'

test('a first read with no initiative, then one with: the opened file is still matched', async () => {
  await withScreen(
    { document: { get: async () => documentOfB }, first: { state: 'none', worktree: null, refreshSeconds: 20, message: 'No workspace in focus.' } },
    async ({ byId, read, title }) => {
      assert.ok(byId('content').innerHTML.includes('No workspace in focus.'))
      await read(both())
      assert.equal(title(), 'Web')
    }
  )
})
