// Tests for screen.ts when Orca sends the document after the first draw.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { documentOfB, settle, withScreen } from '../test-support/screen-frame'

test('no initiative shows until the document comes, then its own', async () => {
  let send: (d: unknown) => void = () => {}
  await withScreen({ document: { get: () => new Promise((r) => { send = r }) } }, async ({ title, asked, byId }) => {
    assert.equal(title(), '')
    assert.ok(byId('content').innerHTML.includes('Reading.'))
    send(documentOfB)
    await settle()
    assert.equal(title(), 'Web')
    assert.equal(asked.length, 1, 'with no other read')
  })
})
