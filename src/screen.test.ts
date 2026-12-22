// Tests for screen.ts: one import of the page, one frame. The document is B's, the second initiative.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { El } from '../test-support/frame-dom'
import { A, B, both, documentOfB, settle, view, withScreen } from '../test-support/screen-frame'

const never = () => { throw new Error('the document is never edited') }

test('the screen', async (t) => {
  await withScreen({ document: { get: async () => documentOfB, applyEdit: never, session: never } }, async (s) => {
    const { byId, asked, replies, press, item, read, title, pressKey } = s
    const doc = (globalThis as unknown as { document: { activeElement: El | null; createElement: (tag: string) => El } }).document
    const content = byId('content')
    const drawer = byId('drawer')
    const text = () => byId('drawerText').text()
    const note = () => (byId('drawerNote').hidden ? '' : byId('drawerNote').textContent)
    const texts = () => asked.filter(([n]) => n === 'ini.text').map(([, i]) => i)

    await t.test('reads once, and starts on the initiative of the opened file, all of it drawn', () => {
      assert.deepEqual(asked, [['ini.read', {}]])
      assert.equal(title(), 'Web')
      for (const part of ['Fronts <span>1</span>', '>Priority</h3>', 'Backlog <span class="n">1 new</span>']) assert.ok(content.innerHTML.includes(part), part)
      assert.equal(drawer.hidden, true)
    })

    await t.test('a press on an item asks for its text alone, and draws it with what is known of it', async () => {
      await press(item('demand:demands/1-login-form'))
      assert.deepEqual(texts(), [{ initiative: B, ref: 'demands/1-login-form' }])
      assert.equal(drawer.hidden, false)
      assert.equal(doc.activeElement, drawer)
      assert.equal(text(), 'Text of demands/1-login-form.')
      const head = byId('drawerHead').innerHTML
      assert.ok(head.includes('Login form') && head.includes('queued') && head.includes('<dt>Front</dt><dd>Pages</dd>'), head)
    })

    await t.test('Reading. shows until the text comes, and a text that comes late for another item is dropped', async () => {
      const held: ((v: unknown) => void)[] = []
      const before = replies.text
      replies.text = () => new Promise((r) => held.push(r))
      await press(item('demand:demands/2-cart'))
      assert.equal(text(), 'Reading.')
      await press(item('backlog:backlog/i1'))
      held[1]({ ok: true, text: 'Second.', stale: false })
      await settle()
      held[0]({ ok: true, text: 'First.', stale: false })
      await settle()
      assert.equal(text(), 'Second.')
      replies.text = before
    })

    await t.test('Escape closes and gives the focus back to the button pressed, not to another of the same item', async () => {
      const held: ((v: unknown) => void)[] = []
      const before = replies.text
      replies.text = () => new Promise((r) => held.push(r))
      await press(item('priority:demands/1-login-form'))
      pressKey('Escape')
      assert.equal(drawer.hidden, true)
      assert.equal(doc.activeElement?.dataset.key, 'priority:demands/1-login-form')
      held[0]({ ok: true, text: 'Late.', stale: false })
      await settle()
      assert.ok(!text().includes('Late.'))
      replies.text = before
      await press(item('head:initiative'))
      await press(byId('drawerClose'))
      assert.equal(drawer.hidden, true)
      assert.equal(doc.activeElement?.dataset.key, 'head:initiative')
    })

    await t.test('Escape in a box being typed in leaves the drawer as it is', async () => {
      await press(item('head:initiative'))
      pressKey('Escape', { tagName: 'TEXTAREA' })
      assert.equal(drawer.hidden, false)
      pressKey('Escape')
      assert.equal(drawer.hidden, true)
    })

    await t.test('a failed read leaves the text and asks nothing; the next good one asks again', async () => {
      await press(item('front:fronts/1-pages'))
      const kept = byId('drawerText').kids[0]
      asked.length = 0
      await read(new Error('no'))
      assert.equal(text(), 'Text of fronts/1-pages.')
      assert.deepEqual(texts(), [])
      await read(both())
      assert.deepEqual(texts(), [{ initiative: B, ref: 'fronts/1-pages' }])
      assert.equal(byId('drawerText').kids[0], kept, 'the same text is not drawn again')
    })

    await t.test('a new text keeps the scroll', async () => {
      const before = replies.text
      drawer.scrollTop = 120
      replies.text = async () => ({ ok: true, text: 'Changed.', stale: false })
      await read(both())
      assert.equal(text(), 'Changed.')
      assert.equal(drawer.scrollTop, 120)
      replies.text = before
    })

    await t.test('refusals: a note over a text already shown, in the place of Reading. when there is none', async () => {
      const before = replies.text
      const CANNOT = 'This item cannot be read right now.'
      replies.text = async () => ({ ok: false, message: CANNOT })
      await read(both())
      assert.deepEqual([text(), note()], ['Changed.', CANNOT])
      replies.text = async () => { throw new Error('/home/acme') }
      await read(both())
      assert.deepEqual([text(), note()], ['Changed.', 'Could not read the text.'])
      replies.text = async () => ({ ok: false, message: CANNOT })
      await press(item('demand:demands/2-cart'))
      assert.deepEqual([text(), note()], [CANNOT, ''])
      replies.text = async () => ({ ok: true, text: 'Back.', stale: false })
      await read(both())
      assert.deepEqual([text(), note()], ['Back.', ''])
      const gone = both()
      if (gone.state === 'ok') gone.views[1].fronts[0].demands.pop()
      replies.text = async () => ({ ok: false, message: 'This item is no longer there.' })
      await read(gone)
      assert.deepEqual([text(), note()], ['This item is no longer there.', ''])
      assert.ok(byId('drawerHead').innerHTML.includes('Cart'), 'the last head stays')
      replies.text = before
      await read(both())
    })

    await t.test('an empty text, a stale one, and one that cannot be drawn', async () => {
      const before = replies.text
      replies.text = async () => ({ ok: true, text: ' \n', stale: false })
      await press(item('demand:demands/1-login-form'))
      assert.equal(text(), 'No text.')
      replies.text = async () => ({ ok: true, text: 'Old.', stale: true })
      await press(item('demand:demands/1-login-form'))
      assert.deepEqual([text(), note()], ['Old.', 'Being written: showing the last good read.'])
      const make = doc.createElement
      doc.createElement = (tag) => { if (tag === 'strong') throw new Error('no'); return make(tag) }
      replies.text = async () => ({ ok: true, text: '**as typed**', stale: false })
      await press(item('demand:demands/1-login-form'))
      doc.createElement = make
      assert.equal(text(), '**as typed**')
      replies.text = before
    })

    await t.test('a text being typed survives a read with the drawer open; a save and a move ask what the panel asks', async () => {
      const box = () => content.querySelector(`[data-initiative="${B}"]`)!
      await press(content.querySelectorAll('[data-toggle]').find((b) => b.dataset.toggle === `form:${B}`))
      const area = box().querySelector('textarea')!
      area.value = 'A new page'
      for (const f of area.on.input) f({})
      const next = both()
      if (next.state === 'ok') next.views[1].fronts[0].front.title = 'Pages 2'
      await read(next)
      assert.equal(box().querySelector('textarea')!.value, 'A new page')
      assert.equal(drawer.hidden, false)
      asked.length = 0
      await press(box().querySelector('[data-save]'))
      assert.deepEqual(asked[0], ['ini.backlog.add', { initiative: B, text: 'A new page' }])
      asked.length = 0
      await press(box().querySelectorAll('[data-move]').find((b) => b.dataset.move === 'down' && b.dataset.ref === 'demands/1-login-form'))
      assert.deepEqual(asked[0], ['ini.priority.move', { initiative: B, ref: 'demands/1-login-form', how: 'down', shown: null }])
    })

    await t.test('a pick shows the other initiative, closes the drawer, keeps the focus, and lasts', async () => {
      const pick = async (id: string) => {
        const select = byId('pick')
        select.value = id
        select.focus()
        await press(select, 'change')
      }
      assert.equal(drawer.hidden, false)
      asked.length = 0
      await pick(A)
      assert.equal(title(), 'Billing')
      assert.equal(drawer.hidden, true)
      assert.equal(doc.activeElement?.dataset.key, 'pick')
      assert.deepEqual(asked, [], 'with no request')
      await read(both())
      assert.equal(title(), 'Billing')

      await press(item('head:initiative'))
      await read({ state: 'ok', worktree: null, refreshSeconds: 20, views: [view(B, 'Web')] })
      assert.equal(title(), 'Web')
      assert.equal(drawer.hidden, true, 'the drawer of an initiative no longer shown closes')
      await read(both())
      assert.equal(title(), 'Billing')
    })
  })
})
