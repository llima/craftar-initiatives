// Craftar Initiatives panel entry: Orca builds a page around this module and only imports it,
// with the global `orca` (OrcaFrameApi) already defined. The panel starts at its top level.
// It reaches no network and stores nothing. No em dash or en dash anywhere.

import { PANEL_CSS, shellHtml, viewHtml, newItems, esc } from './panel-view'
import type { PanelAnswer } from './panel-view'
import { startPage } from './page'

startPage({ css: PANEL_CSS, shell: shellHtml(null), html: viewHtml, onAnswer: showAnswer })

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
