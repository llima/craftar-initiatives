// Tests for screen.ts when Orca cannot give the document.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { withScreen } from '../test-support/screen-frame'

test('a document that cannot be read: the person picks', async () => {
  await withScreen({ document: { get: async () => { throw new Error('/home/acme') } } }, async ({ byId, title }) => {
    assert.equal(title(), '')
    assert.ok(byId('content').innerHTML.includes('Orca did not give the text of this file.'))
    assert.ok(byId('pick'))
  })
})
