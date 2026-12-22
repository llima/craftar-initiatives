// Tests for panel.ts: the tabs, and what is open, across reads and saves. One import of the page, one frame.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { withFrame, type El } from '../test-support/frame-dom'
import type { PanelAnswer, PanelView } from './panel-view'

const ID = '2026-12-21-acme-billing'
const settle = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r)) }
const front = (id: string, state: 'running' | 'done'): PanelView['fronts'][number] =>
  ({ front: { id, title: `Front ${id}`, state, work: [], body: '', stale: false }, matched: false, parallel: false, demands: [] })
const view = (title: string, more: Partial<PanelView> = {}): PanelView => ({
  id: ID, ok: true,
  initiative: { id: ID, schema: 1, title, date: '2026-12-21', state: 'open', body: '', stale: false, readOnly: false },
  matchedFront: null, writable: true, priorityWritable: true, fronts: [front('live', 'running'), front('ended', 'done')], noFront: [], noDemand: [],
  backlog: [{ id: 'a', state: 'new', stale: false, label: 'Item a' }, { id: 'b', state: 'new', stale: false, label: 'Item b' }],
  priority: [], unreadable: [], priorityText: null, ...more,
})
const ok = (v: PanelView): PanelAnswer => ({ state: 'ok', worktree: 'acme-web', refreshSeconds: 20, views: [v] })

test('the tabs, and what is open', async (t) => {
  let answer: PanelAnswer = ok(view('One'))
  let reply: (() => Promise<unknown>) = async () => ({ ok: true })
  const asked: [string, unknown][] = []
  await withFrame(
    async (name, input) => {
      asked.push([name, input])
      return name === 'ini.read' ? answer : reply()
    },
    async ({ byId, postFrameEvent }) => {
      await import('./panel')
      await settle()
      const doc = (globalThis as unknown as { document: { activeElement: El | null; body: El; querySelectorAll: (s: string) => El[] } }).document
      const content = byId('content')
      const press = async (el: El | null | undefined) => {
        assert.ok(el, 'the pressed element is drawn')
        assert.ok(el.on['click']?.length, 'the page listens to it')
        for (const f of el.on['click']) f({})
        await settle()
      }
      const tab = (name: string) => doc.querySelectorAll('[data-tab]').find((b) => b.dataset.tab === name)
      const toggle = (key: string) => content.querySelectorAll('[data-toggle]').find((b) => b.dataset.toggle === key)
      const read = async (next: PanelAnswer) => { answer = next; postFrameEvent('workspace.changed'); await settle() }
      const formTag = () => /<div class="card form"[^>]*>/.exec(content.innerHTML)?.[0] ?? assert.fail('no form drawn')
      const isOpen = () => !/ hidden/.test(formTag())
      const box = () => content.querySelector(`[data-initiative="${ID}"]`)!.querySelector('textarea')!
      const type = (s: string) => { box().value = s; for (const f of box().on['input'] ?? []) f({}) }
      const save = () => content.querySelector(`[data-initiative="${ID}"]`)!.querySelector('[data-save]')
      const adds = () => asked.filter(([n]) => n === 'ini.backlog.add')
      const message = () => byId(`saveMsg-${ID}`).textContent

      await t.test('the tabs show with an answer, on Fronts, with the count of new items', () => {
        assert.equal(byId('tabs').hidden, false)
        assert.equal(content.dataset.show, 'fronts')
        assert.equal(byId('backlogNew').textContent, '2')
        assert.equal(byId('backlogNew').hidden, false)
      })

      await t.test('a press on a tab changes what shows, with no request and no redraw', async () => {
        asked.length = 0
        const kept = box()
        content.scrollTop = 40
        await press(tab('backlog'))
        assert.equal(content.dataset.show, 'backlog')
        assert.deepEqual(['fronts', 'priority', 'backlog'].map((n) => tab(n)!.getAttribute('aria-pressed')), ['false', 'false', 'true'])
        assert.equal(content.scrollTop, 0)
        assert.equal(asked.length, 0)
        assert.equal(box(), kept, 'the drawn elements are the same')
      })

      await t.test('a read keeps the tab, and hides a count of none', async () => {
        await read(ok(view('Two', { backlog: [] })))
        assert.ok(content.innerHTML.includes('Two'))
        assert.equal(content.dataset.show, 'backlog')
        assert.equal(byId('backlogNew').hidden, true)
      })

      await t.test('New item opens the form on its text, which a read, Close and a new opening keep', async () => {
        assert.equal(isOpen(), false)
        await press(toggle(`form:${ID}`))
        assert.equal(isOpen(), true)
        assert.equal(doc.activeElement, box())
        type('Half typed.')
        await read(ok(view('Three')))
        assert.ok(content.innerHTML.includes('Three'))
        assert.equal(isOpen(), true)
        assert.equal(box().value, 'Half typed.')
        await press(content.querySelectorAll('[data-close]')[0])
        assert.equal(isOpen(), false)
        assert.equal(doc.activeElement?.dataset.toggle, `form:${ID}`)
        await press(toggle(`form:${ID}`))
        assert.equal(box().value, 'Half typed.')
      })

      await t.test('a refused save leaves the form open with its text and says why', async () => {
        asked.length = 0
        reply = async () => ({ ok: false, message: 'Not saved: X.' })
        await press(save())
        assert.deepEqual(adds(), [['ini.backlog.add', { initiative: ID, text: 'Half typed.' }]])
        assert.equal(isOpen(), true)
        assert.equal(box().value, 'Half typed.')
        assert.equal(message(), 'Not saved: X.')
      })

      await t.test('a refusal that comes after the form was closed is still shown, and still there when it opens again', async () => {
        let refuse: (v: unknown) => void = () => {}
        reply = () => new Promise((r) => { refuse = r })
        asked.length = 0
        await press(save())
        assert.equal(message(), '', 'the earlier refusal goes when Save is pressed again')
        await press(content.querySelectorAll('[data-close]')[0])
        byId(`saveMsg-${ID}`).textContent = ''
        await press(toggle(`form:${ID}`))
        assert.equal(save()!.disabled, true, 'Save waits while one runs')
        await press(save())
        assert.equal(adds().length, 1, 'one save at a time')
        await press(content.querySelectorAll('[data-close]')[0])
        refuse({ ok: false, message: 'Not saved: late.' })
        await settle()
        assert.equal(isOpen(), false)
        assert.equal(message(), 'Not saved: late.')
        assert.equal(save()!.disabled, false)
        await press(toggle(`form:${ID}`))
        assert.equal(message(), 'Not saved: late.')
        assert.equal(box().value, 'Half typed.')
      })

      await t.test('a save that succeeds closes the form, empties it and gives the focus back', async () => {
        reply = async () => ({ ok: true })
        doc.activeElement = doc.body
        await press(save())
        assert.equal(isOpen(), false)
        assert.equal(message(), 'Saved.')
        assert.equal(box().value, '')
        assert.equal(doc.activeElement?.dataset.toggle, `form:${ID}`)
      })

      await t.test('opening the form again clears Saved.; a save takes no focus from elsewhere', async () => {
        await press(toggle(`form:${ID}`))
        assert.equal(message(), '')
        type('Another.')
        const elsewhere = tab('priority')!
        doc.activeElement = elsewhere
        await press(save())
        assert.equal(isOpen(), false)
        assert.equal(doc.activeElement, elsewhere)
      })

      await t.test('the finished fronts open and close by hand, survive a read, and keep the focus', async () => {
        const key = `done:${ID}`
        assert.ok(!content.innerHTML.includes('Front ended'))
        toggle(key)!.focus()
        await press(toggle(key))
        assert.ok(content.innerHTML.includes('Front ended'))
        assert.equal(doc.activeElement?.dataset.toggle, key)
        const before = doc.activeElement
        await read(ok(view('Four')))
        assert.ok(content.innerHTML.includes('Four') && content.innerHTML.includes('Front ended'))
        assert.equal(doc.activeElement?.dataset.toggle, key)
        assert.notEqual(doc.activeElement, before, 'the focus is on the button drawn anew')
        assert.equal(doc.activeElement?.focusOptions?.preventScroll, true, 'a redraw gives the focus back without moving the page')
        await press(toggle(key))
        assert.ok(!content.innerHTML.includes('Front ended'))
      })

      await t.test('Text is required. stays after a read that changes nothing', async () => {
        await press(toggle(`form:${ID}`))
        type('  ')
        await press(save())
        assert.equal(message(), 'Text is required.')
        await read(answer)
        assert.equal(message(), 'Text is required.')
      })

      await t.test('a save that succeeds after a redraw clears the form drawn now', async () => {
        let accept: (v: unknown) => void = () => {}
        reply = () => new Promise((r) => { accept = r })
        type('Sent.')
        await press(save())
        await read(ok(view('Five')))
        doc.activeElement = box()
        accept({ ok: true })
        await settle()
        assert.equal(isOpen(), false)
        assert.equal(box().value, '')
        assert.equal(message(), 'Saved.')
        assert.equal(doc.activeElement?.dataset.toggle, `form:${ID}`, 'from the box, the focus goes to New item')
      })

      await t.test('what was typed after Save stays, and the form with it', async () => {
        let accept: (v: unknown) => void = () => {}
        reply = () => new Promise((r) => { accept = r })
        await press(toggle(`form:${ID}`))
        type('Sent.')
        await press(save())
        type('Sent. And more.')
        accept({ ok: true })
        await settle()
        assert.equal(isOpen(), true)
        assert.equal(box().value, 'Sent. And more.')
        assert.equal(message(), 'Saved.')
        assert.equal(save()!.disabled, false)
      })

      await t.test('a refusal that comes on another worktree waits for the return', async () => {
        let refuse: (v: unknown) => void = () => {}
        reply = () => new Promise((r) => { refuse = r })
        await press(save())
        await read({ state: 'none', worktree: 'acme-api', refreshSeconds: 20, message: 'No initiative for this worktree' })
        refuse({ ok: false, message: 'Not saved: away.' })
        await settle()
        await read(ok(view('Six')))
        assert.equal(message(), 'Not saved: away.')
        assert.equal(box().value, 'Sent. And more.')
        assert.equal(save()!.disabled, false)
      })

      await t.test('Save stays off when the files stop allowing a write while it runs', async () => {
        let accept: (v: unknown) => void = () => {}
        reply = () => new Promise((r) => { accept = r })
        type('Sent.')
        await press(save())
        await read(ok(view('Seven', { writable: false })))
        type('Sent. And more.')
        accept({ ok: true })
        await settle()
        assert.equal(box().value, 'Sent. And more.')
        assert.equal(save()!.disabled, true)
        await read(ok(view('Eight')))
        assert.equal(save()!.disabled, false)
      })

      await t.test('a save that succeeds on another worktree leaves no text to save twice', async () => {
        let accept: (v: unknown) => void = () => {}
        reply = () => new Promise((r) => { accept = r })
        type('Sent.')
        await press(save())
        await read({ state: 'none', worktree: 'acme-api', refreshSeconds: 20, message: 'No initiative for this worktree' })
        accept({ ok: true })
        await settle()
        await read(ok(view('Nine')))
        assert.equal(isOpen(), false)
        assert.equal(box().value, '')
        assert.equal(message(), 'Saved.')
      })

      await t.test('Text is required. goes when the text comes, or the form closes', async () => {
        await press(toggle(`form:${ID}`))
        await press(save())
        assert.equal(message(), 'Text is required.')
        type('Now a text.')
        assert.equal(message(), '')
        type('')
        await press(save())
        assert.equal(message(), 'Text is required.')
        await press(content.querySelectorAll('[data-close]')[0])
        assert.equal(message(), '')
      })

      await t.test('with no initiative the tabs go', async () => {
        await read({ state: 'none', worktree: 'acme-web', refreshSeconds: 20, message: 'No initiative for this worktree' })
        assert.equal(byId('tabs').hidden, true)
      })
    }
  )
})
