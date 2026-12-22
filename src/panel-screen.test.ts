// Tests for panel.ts: the Open screen button. One import of the page, one frame.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { withFrame, type El } from '../test-support/frame-dom'
import { A, B, both, settle } from '../test-support/screen-frame'

test('Open screen', async (t) => {
  let answer = both()
  const held: { end: (v: unknown) => void; fail: (e: Error) => void }[] = []
  const asked: [string, unknown][] = []
  await withFrame(
    async (name, input) => {
      asked.push([name, input])
      return name === 'ini.read' ? answer : new Promise((end, fail) => { held.push({ end, fail }) })
    },
    async ({ byId, postFrameEvent }) => {
      await import('./panel')
      await settle()
      const content = byId('content')
      const button = (id: string): El => content.querySelectorAll('[data-screen]').find((b) => b.dataset.screen === id) ?? assert.fail('not drawn')
      const press = async (id: string) => { for (const f of button(id).on.click ?? assert.fail('not listened to')) f({}); await settle() }
      const said = (id: string) => byId(`screenMsg-${id}`).textContent
      const opens = () => asked.filter(([n]) => n === 'ini.screen.open').map(([, i]) => i)
      let n = 0
      const read = async (changed: boolean) => {
        answer = both()
        if (changed && answer.state === 'ok') answer.views[0].fronts[0].front.title = `Pages ${++n}`
        postFrameEvent('workspace.changed')
        await settle()
      }

      await t.test('one press asks once, after any number of redraws, and is held until the answer', async () => {
        await read(true)
        await read(true)
        await press(B)
        assert.deepEqual(opens(), [{ initiative: B }])
        assert.equal(button(B).disabled, true)
        assert.equal(button(A).disabled, true, 'the worker opens one at a time')
        await press(B)
        assert.equal(opens().length, 1)
        await read(true)
        assert.equal(button(B).disabled, true, 'a redraw keeps it held')
        held.pop()!.end({ ok: true })
        await settle()
        assert.equal(button(B).disabled, false)
        assert.equal(said(B), '')
      })

      await t.test('a refusal shows where it was pressed, stays across a read, and goes on the next press', async () => {
        await press(A)
        held.pop()!.end({ ok: false, message: 'Orca did not open the screen.' })
        await settle()
        assert.deepEqual([said(A), said(B)], ['Orca did not open the screen.', ''])
        await read(true)
        assert.equal(said(A), 'Orca did not open the screen.')
        await read(false)
        assert.equal(said(A), 'Orca did not open the screen.')
        await press(A)
        assert.equal(said(A), '')
        held.pop()!.fail(new Error('/home/acme'))
        await settle()
        assert.equal(said(A), 'Could not open the screen.')
        assert.equal(button(A).disabled, false)
      })
    }
  )
})
