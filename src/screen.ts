// The wide screen's entry, a custom editor over an initiative's initiative.md: Orca builds a page
// around this module and only imports it, with the global `orca` already defined. It starts at its
// top level. It reads its document once, to know which initiative to show, and never edits it.
// It reaches no network and stores nothing. No em dash or en dash anywhere.

import type { OrcaFrameApi } from 'orca/frame'
import { startPage } from './page'
import { drawMarkdown } from './markdown'
import { SCREEN_CSS } from './screen-styles'
import { chosen, drawerHead, noneChosenHtml, pickView, screenHtml, screenShellHtml, type FileText } from './screen-view'
import type { PanelAnswer, PanelView } from './panel-view'

declare const orca: Pick<OrcaFrameApi, 'document' | 'plugin'>

/** Every initiative of the last good answer. */
let all: PanelView[] = []
/** The one the person chose, and the one of the opened file; the first wins. */
let picked: string | null = null
let matched: string | null = null
let file: FileText = { state: 'waiting' }

/** The item in the drawer: whose it is, and the key of the button that opened it. */
let open: { initiative: string; ref: string; key: string } | null = null
/** Numbers the questions, so that only the last one's answer is drawn. */
let asked = 0
/** What the drawer shows: an item's text, or words of ours in its place. */
let body: { of: 'text' | 'say'; text: string } | null = null
/** The drawer's head as last drawn; the browser writes it back in other words. */
let head = ''

const page = startPage({
  css: SCREEN_CSS,
  shell: screenShellHtml(),
  shown: () => { const view = current(); return view ? [view] : [] },
  html: (answer, opened) => (answer.views[0] ? screenHtml(answer.views[0], all, opened) : noneChosenHtml(all, file)),
  onAnswer,
  onDraw,
})

const content = document.getElementById('content')!
const drawer = document.getElementById('drawer')!
const headEl = document.getElementById('drawerHead')!
const noteEl = document.getElementById('drawerNote')!
const textEl = document.getElementById('drawerText')!

function current(): PanelView | null {
  return chosen(all, picked, matched)
}

/** Orca gives the page its document's text and never its path, so the initiative is found by its keys. */
function matchDocument(): void {
  // The match stays while its file is edited after the tab opened
  if (file.state === 'read') matched = pickView(all, file.text) ?? matched
}

function onAnswer(answer: PanelAnswer): void {
  // A read that failed, or that found nothing, leaves an open text as it is
  if (answer.state !== 'ok') return
  all = answer.views
  matchDocument()
  const view = followInitiative()
  if (open && view) {
    drawHead(view, open.ref)
    void ask()
  }
}

/** What the screen shows now; a drawer of another initiative closes. */
function followInitiative(): PanelView | null {
  const view = current()
  if (open && open.initiative !== view?.id) close(drawer.contains(document.activeElement))
  return view
}

function onDraw(): void {
  for (const button of content.querySelectorAll<HTMLElement>('[data-item]')) {
    button.addEventListener('click', () => show(button.dataset.item!, button.dataset.key!))
  }
  const select = document.getElementById('pick') as HTMLSelectElement | null
  select?.addEventListener('change', () => {
    picked = select.value
    followInitiative()
    page.redraw()
  })
}

/** Open an item in the drawer. */
function show(ref: string, key: string): void {
  const view = current()
  if (!view) return
  // Who opens an item has chosen its initiative: a document that comes late does not take it away
  picked ??= view.id
  open = { initiative: view.id, ref, key }
  drawHead(view, ref)
  say('Reading.')
  setNote('')
  drawer.hidden = false
  drawer.scrollTop = 0
  drawer.focus({ preventScroll: true })
  void ask()
}

function close(giveFocus: boolean): void {
  if (!open) return
  const { key } = open
  open = null
  asked++
  drawer.hidden = true
  if (!giveFocus) return
  const button = [...content.querySelectorAll<HTMLElement>('[data-item]')].find((b) => b.dataset.key === key)
  const target = button ?? document.getElementById('readAgain')
  target?.focus({ preventScroll: true })
}

/** Ask the worker for the open item's text. */
async function ask(): Promise<void> {
  if (!open) return
  const mine = ++asked
  let answer: { ok: true; text: string; stale: boolean } | { ok: false; message: string }
  try {
    answer = (await orca.plugin.request('ini.text', { initiative: open.initiative, ref: open.ref })) as typeof answer
  } catch {
    answer = { ok: false, message: 'Could not read the text.' }
  }
  if (mine !== asked) return
  if (answer.ok) {
    setBody('text', answer.text)
    setNote(answer.stale ? 'Being written: showing the last good read.' : '')
  } else if (answer.message === 'This item is no longer there.' || body?.of !== 'text') {
    say(answer.message)
    setNote('')
  } else {
    setNote(answer.message)
  }
}

/** The head stays as it was when the item is no longer in the answer. */
function drawHead(view: PanelView, ref: string): void {
  const html = drawerHead(view, ref)
  if (html === null || html === head) return
  head = html
  headEl.innerHTML = html
}

function setNote(text: string): void {
  noteEl.textContent = text
  noteEl.hidden = text === ''
}

function say(text: string): void {
  setBody('say', text)
}

/** Draws only what changed, and keeps the scroll. */
function setBody(of: 'text' | 'say', text: string): void {
  if (body?.of === of && body.text === text) return
  body = { of, text }
  const top = drawer.scrollTop
  textEl.replaceChildren()
  if (of === 'say' || text.trim() === '') {
    plain('p', 'say', of === 'say' ? text : 'No text.')
  } else {
    try {
      drawMarkdown(textEl, text)
    } catch {
      textEl.replaceChildren()
      plain('pre', 'plain', text)
    }
  }
  drawer.scrollTop = top
}

function plain(tag: string, className: string, text: string): void {
  const el = document.createElement(tag)
  el.className = className
  el.textContent = text
  textEl.appendChild(el)
}

document.getElementById('drawerClose')!.addEventListener('click', () => close(true))
document.addEventListener('keydown', (e) => {
  // In a box being typed in, Escape is the box's
  const { tagName } = e.target as HTMLElement
  if (e.key === 'Escape' && !['TEXTAREA', 'INPUT', 'SELECT'].includes(tagName)) close(true)
})

/** The document is here, or will not come. */
function onFile(now: FileText): void {
  file = now
  matchDocument()
  followInitiative()
  page.redraw()
}

if (orca.document) {
  orca.document.get().then(
    ({ content: sent }) => onFile(sent.kind === 'text' ? { state: 'read', text: sent.text } : { state: 'refused' }),
    () => onFile({ state: 'refused' })
  )
} else {
  onFile({ state: 'refused' })
}
