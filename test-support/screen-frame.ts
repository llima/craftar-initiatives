// What the tests of the screen share: two acme initiatives, and the page's entry on the stub frame.
import assert from 'node:assert/strict'
import { withFrame, type El, type Frame } from './frame-dom'
import type { PanelAnswer, PanelView } from '../src/panel-view'

export const A = '2026-12-21-acme-billing'
export const B = '2026-12-22-acme-web'
export const settle = async (): Promise<void> => { for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r)) }

const demand = (id: string, title: string): PanelView['noFront'][number] =>
  ({ demand: { id, title, front: '1-pages', state: 'queued', stale: false }, plans: [] })
export const view = (id: string, title: string, more: Partial<PanelView> = {}): PanelView => ({
  id, ok: true,
  initiative: { id, schema: 1, title, date: id.slice(0, 10), state: 'open', stale: false, readOnly: false },
  matchedFront: null, writable: true, priorityWritable: true,
  fronts: [{ front: { id: '1-pages', title: 'Pages', state: 'running', agent: 'agent 1', work: ['. feat/pages', 'projects/acme-web feat/pages'], stale: false },
    matched: false, parallel: false, demands: [demand('1-login-form', 'Login form'), demand('2-cart', 'Cart')] }],
  noFront: [], noDemand: [],
  backlog: [{ id: 'i1', state: 'new', stale: false, label: 'An idea', created: '2026-12-21T09:01:00Z', link: 'https://acme.example/x' }],
  priority: [
    { kind: 'demand', id: '1-login-form', ref: 'demands/1-login-form', title: 'Login form', state: 'queued', stale: false, movable: true },
    { kind: 'demand', id: '2-cart', ref: 'demands/2-cart', title: 'Cart', state: 'queued', stale: false, movable: true },
  ],
  unreadable: [], priorityText: null, ...more,
})
export const both = (): PanelAnswer => ({ state: 'ok', worktree: 'acme-web', refreshSeconds: 20, views: [view(A, 'Billing'), view(B, 'Web')] })

/** Orca's answer to `orca.document.get()`, for the initiative.md of B. */
export const documentOfB = {
  version: 1, readOnly: false,
  content: { kind: 'text', text: '---\nschema: 1\nkind: initiative\ntitle: Web\ndate: 2026-12-22\nstate: open\n---\nText of the file.\n' },
}

export type Screen = Frame & {
  /** What the page asked of the worker, in order. */
  asked: [string, unknown][]
  /** The next answers; a function is called at each request. */
  replies: { read: () => Promise<unknown>; text: (input: { initiative: string; ref: string }) => Promise<unknown>; other: () => Promise<unknown> }
  press: (el: El | null | undefined, event?: string) => Promise<void>
  /** The button of an item, by its key. */
  item: (key: string) => El | undefined
  read: (answer: PanelAnswer | Error) => Promise<void>
  title: () => string
}

/** Imports the screen's entry once, as Orca does, on a stub frame. A page starts once per process. */
export async function withScreen(
  setup: { document: unknown; first?: PanelAnswer },
  run: (s: Screen) => Promise<void>
): Promise<void> {
  const asked: Screen['asked'] = []
  let answer: PanelAnswer | Error = setup.first ?? both()
  const replies: Screen['replies'] = {
    read: async () => { if (answer instanceof Error) throw answer; return answer },
    text: async ({ ref }) => ({ ok: true, text: `Text of ${ref}.`, stale: false }),
    other: async () => ({ ok: true }),
  }
  await withFrame(
    async (name, input) => {
      asked.push([name, input])
      return name === 'ini.read' ? replies.read() : name === 'ini.text' ? replies.text(input as { initiative: string; ref: string }) : replies.other()
    },
    async (frame) => {
      await import('../src/screen')
      await settle()
      const content = frame.byId('content')
      await run({
        ...frame, asked, replies,
        press: async (el, event = 'click') => {
          assert.ok(el, 'the pressed element is drawn')
          assert.ok(el.on[event]?.length, 'the page listens to it')
          for (const f of el.on[event]) f({ target: el, preventDefault: () => {} })
          await settle()
        },
        item: (key) => content.querySelectorAll('[data-item]').find((b) => b.dataset.key === key),
        read: async (next) => { answer = next; frame.postFrameEvent('workspace.changed'); await settle() },
        title: () => /data-key="head:initiative">([^<]*)</.exec(content.innerHTML)?.[1] ?? '',
      })
    },
    { document: setup.document }
  )
}
