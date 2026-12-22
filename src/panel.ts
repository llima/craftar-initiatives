// Craftar Initiatives panel entry: Orca builds a page around this module and only imports it,
// with the global `orca` (OrcaFrameApi) already defined. The panel starts at its top level.
// It reaches no network and stores nothing. No em dash or en dash anywhere.

import { PANEL_CSS, shellHtml, viewHtml, newItems, esc } from './panel-view'
import type { PanelAnswer } from './panel-view'
import { startPage } from './page'

declare const orca: { plugin: { request: (name: string, input: unknown) => Promise<unknown> } }

startPage({ css: PANEL_CSS, shell: shellHtml(null), html: viewHtml, onAnswer: showAnswer, onDraw: setupScreenButtons })

const content = document.getElementById('content')!
const tabs = document.getElementById('tabs')!
const badge = document.getElementById('backlogNew')!
const heading = document.querySelector('h1')

/** The tabs, the count of new items and the worktree's name, which live outside the drawn content. */
function showAnswer(answer: PanelAnswer): void {
  // Tabs only for an answer with initiatives
  tabs.hidden = answer.state !== 'ok'

  const count = newItems(answer)
  if (count > 0) {
    badge.textContent = String(count)
    badge.setAttribute('title', `${count} new`)
  }
  badge.hidden = count === 0

  const wt = 'worktree' in answer ? answer.worktree : null
  if (heading) heading.innerHTML = `Craftar Initiatives${wt ? `<span class="worktree-name">${esc(wt)}</span>` : ''}`
}

// Open screen: one at a time, and what a refusal said, by initiative
let opening = false
const screenMessages: Map<string, string> = new Map()

function screenButtons(): HTMLButtonElement[] {
  return [...(content.querySelectorAll('[data-screen]') as NodeListOf<HTMLButtonElement>)]
}

function sayScreen(id: string, text: string): void {
  screenMessages.set(id, text)
  const el = document.getElementById(`screenMsg-${id}`)
  if (el) el.textContent = text
}

function setupScreenButtons(): void {
  for (const button of screenButtons()) {
    const id = button.dataset.screen!
    button.disabled = opening
    sayScreen(id, screenMessages.get(id) ?? '')
    button.addEventListener('click', () => void openScreen(id))
  }
}

/** Ask the worker to show an initiative in the wide screen. */
async function openScreen(id: string): Promise<void> {
  if (opening) return
  opening = true
  for (const b of screenButtons()) b.disabled = true
  sayScreen(id, '')
  let said = ''
  try {
    const answer = (await orca.plugin.request('ini.screen.open', { initiative: id })) as { ok: boolean; message?: string }
    if (!answer.ok) said = answer.message ?? 'Could not open the screen.'
  } catch {
    said = 'Could not open the screen.'
  }
  opening = false
  for (const b of screenButtons()) b.disabled = false
  sayScreen(id, said)
  // A held button loses the focus: after a refusal the next press is likely the same one
  if (said && document.activeElement === document.body) screenButtons().find((b) => b.dataset.screen === id)?.focus()
}

// Set up tab click handlers
const tabButtons = document.querySelectorAll('[data-tab]') as NodeListOf<HTMLButtonElement>
for (const btn of tabButtons) {
  btn.addEventListener('click', () => {
    const tab = btn.dataset.tab
    if (!tab) return
    // Set content.dataset.show
    content.dataset.show = tab
    // Update aria-pressed on all tab buttons
    for (const b of tabButtons) {
      b.setAttribute('aria-pressed', b.dataset.tab === tab ? 'true' : 'false')
    }
    // Reset scroll
    content.scrollTop = 0
  })
}
