// Craftar Initiatives panel entry: Orca builds a page around this module and only imports it,
// with the global `orca` (OrcaFrameApi) already defined. The panel starts at its top level.
// It reaches no network and stores nothing. No em dash or en dash anywhere.

import { PANEL_CSS, shellHtml, noneHtml, errorHtml, viewHtml, esc } from './panel-view'
import type { PanelAnswer, PanelOkAnswer, PanelView } from './panel-view'

declare const orca: {
  on: (event: string, handler: () => void) => () => void
  plugin: {
    request: (name: string, input: unknown) => Promise<unknown>
    on: (event: string, handler: () => void) => () => void
  }
}

// Inject CSS
const style = document.createElement('style')
style.textContent = PANEL_CSS
document.head.appendChild(style)

// State
let currentAnswer: PanelAnswer | null = null
let reading = false
/** A read was requested while one was running; start another when it ends. */
let again = false
let refreshTimer: ReturnType<typeof setTimeout> | null = null
let answerSeq = 0
/** The last HTML drawn to content, to skip assignment when identical. */
let drawn = ''
/** Which field had focus: { initiative, kind: 'textarea' | 'link' } */
let focused: { initiative: string; kind: 'textarea' | 'link' } | null = null

// Form state per initiative: keyed by initiative id
const formState: Map<string, { text: string; link: string }> = new Map()
const savePending: Set<string> = new Set()
/** Initiatives with a move running: their move buttons stay disabled until it ends. */
const movePending: Set<string> = new Set()

// Priority text per initiative (updated on each read)
const priorityTextByInitiative: Map<string, string | null> = new Map()

// Messages per initiative and kind (survive reads, cleared on next press)
const saveMessages: Map<string, string> = new Map()
const priorityMessages: Map<string, string> = new Map()

// Draw shell once
document.body.innerHTML = shellHtml(null)

const content = document.getElementById('content')!
const readAgainBtn = document.getElementById('readAgain') as HTMLButtonElement

/** Schedule the next refresh timer. */
function scheduleRefresh(seconds: number): void {
  if (refreshTimer !== null) {
    clearTimeout(refreshTimer)
    refreshTimer = null
  }
  // Guard against undefined document (happens in tests after teardown)
  if (typeof document === 'undefined' || document.visibilityState !== 'visible') return

  refreshTimer = setTimeout(() => {
    refreshTimer = null
    void read()
  }, seconds * 1000)
}

/** Read from the worker. */
async function read(): Promise<void> {
  if (reading) {
    // A read is already running; remember to read again when it ends
    again = true
    return
  }
  reading = true

  const mySeq = ++answerSeq
  try {
    const answer = (await orca.plugin.request('ini.read', {})) as PanelAnswer
    // Only use this answer if it's the latest
    if (mySeq < answerSeq) return
    currentAnswer = answer
    // Update priorityText per initiative
    if (answer.state === 'ok') {
      for (const view of answer.views) {
        priorityTextByInitiative.set(view.id, view.priorityText)
      }
    }
    draw()
    scheduleRefresh(answer.refreshSeconds)
  } catch (e) {
    if (mySeq < answerSeq) return
    // On error, keep the current answer but show error
    currentAnswer = {
      state: 'error',
      refreshSeconds: 20,
      message: e instanceof Error ? e.message : 'Could not read.',
    }
    draw()
    scheduleRefresh(20)
  } finally {
    reading = false
    // If a read was requested while this one ran, start another
    if (again) {
      again = false
      void read()
    }
  }
}

/** Get current form values for an initiative. */
function getFormState(initiativeId: string): { text: string; link: string } {
  return formState.get(initiativeId) ?? { text: '', link: '' }
}

/** Draw the content based on current answer. */
function draw(): void {
  if (!currentAnswer) {
    if (drawn !== '') {
      content.innerHTML = ''
      drawn = ''
    }
    return
  }

  // Update shell with worktree name if changed
  const wt = 'worktree' in currentAnswer ? currentAnswer.worktree : null
  try {
    const headerEl = document.querySelector('h1')
    if (headerEl) {
      const wtSpan = wt ? `<span class="worktree-name">${esc(wt)}</span>` : ''
      headerEl.innerHTML = `Craftar Initiatives${wtSpan}`
    }
  } catch {
    // Document may not be available in tests after teardown
  }

  let html: string
  if (currentAnswer.state === 'none') {
    html = noneHtml(currentAnswer)
  } else if (currentAnswer.state === 'error') {
    html = errorHtml(currentAnswer)
  } else {
    // state: 'ok'
    html = viewHtml(currentAnswer)
  }

  // Skip innerHTML assignment when content is identical (preserves focus and caret)
  if (html === drawn) {
    return
  }

  // Remember focus before redraw
  let toFocus: { initiative: string; kind: 'textarea' | 'link' } | null = null
  try {
    const activeEl = document.activeElement as HTMLElement | null
    if (activeEl) {
      const section = activeEl.closest?.('[data-initiative]') as HTMLElement | null
      if (section?.dataset.initiative) {
        if (activeEl.tagName === 'TEXTAREA') {
          toFocus = { initiative: section.dataset.initiative, kind: 'textarea' }
        } else if (activeEl.tagName === 'INPUT' && (activeEl as HTMLInputElement).type === 'url') {
          toFocus = { initiative: section.dataset.initiative, kind: 'link' }
        }
      }
    }
  } catch {
    // Document may not be available in tests after teardown
  }

  content.innerHTML = html
  drawn = html

  // Restore form values and attach handlers only for ok state
  if (currentAnswer.state === 'ok') {
    for (const view of currentAnswer.views) {
      if (!view.ok) continue
      setupForm(view, currentAnswer, toFocus)
      setupPriority(view, currentAnswer)
      // Restore saved messages from module state
      const savedSaveMsg = saveMessages.get(view.id)
      if (savedSaveMsg) {
        const msgEl = document.getElementById(`saveMsg-${view.id}`)
        if (msgEl) msgEl.textContent = savedSaveMsg
      }
      const savedPriorityMsg = priorityMessages.get(view.id)
      if (savedPriorityMsg) {
        const msgEl = document.getElementById(`priorityMsg-${view.id}`)
        if (msgEl) msgEl.textContent = savedPriorityMsg
      }
    }
  }
}

/** Set up form handlers for a view. */
function setupForm(
  view: PanelView,
  answer: PanelOkAnswer,
  toFocus: { initiative: string; kind: 'textarea' | 'link' } | null
): void {
  const section = content.querySelector(`[data-initiative="${view.id}"]`) as HTMLElement | null
  if (!section) return

  const textarea = section.querySelector('textarea') as HTMLTextAreaElement | null
  const linkInput = section.querySelector('input[type="url"]') as HTMLInputElement | null
  const saveBtn = section.querySelector('[data-save]') as HTMLButtonElement | null
  const saveMsg = document.getElementById(`saveMsg-${view.id}`)

  if (!textarea || !linkInput || !saveBtn) return

  // Restore form state
  const state = getFormState(view.id)
  textarea.value = state.text
  linkInput.value = state.link

  // Restore focus if this was the focused field
  if (toFocus && toFocus.initiative === view.id) {
    if (toFocus.kind === 'textarea') {
      textarea.focus()
    } else if (toFocus.kind === 'link') {
      linkInput.focus()
    }
  }

  // Track form changes
  textarea.addEventListener('input', () => {
    formState.set(view.id, { text: textarea.value, link: linkInput.value })
  })
  linkInput.addEventListener('input', () => {
    formState.set(view.id, { text: textarea.value, link: linkInput.value })
  })

  // Save handler
  saveBtn.addEventListener('click', async () => {
    if (savePending.has(view.id)) return
    if (saveBtn.disabled) return

    // Clear saved message on press
    saveMessages.delete(view.id)

    const text = textarea.value.trim()
    const link = linkInput.value.trim()

    if (!text) {
      if (saveMsg) saveMsg.textContent = 'Text is required.'
      return
    }

    savePending.add(view.id)
    saveBtn.disabled = true
    if (saveMsg) saveMsg.textContent = ''

    try {
      const input: { initiative: string; text: string; link?: string } = {
        initiative: view.id,
        text,
      }
      if (link) input.link = link

      const result = (await orca.plugin.request('ini.backlog.add', input)) as {
        ok: boolean
        message?: string
      }

      if (result.ok) {
        // Clear form and show success
        textarea.value = ''
        linkInput.value = ''
        formState.set(view.id, { text: '', link: '' })
        if (saveMsg) saveMsg.textContent = 'Saved.'
        // Store message for persistence across reads
        saveMessages.set(view.id, 'Saved.')
        // Read again to get updated view
        void read()
      } else {
        const msg = result.message ?? 'Could not save.'
        if (saveMsg) saveMsg.textContent = msg
        // Store message for persistence across reads
        saveMessages.set(view.id, msg)
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Could not save.'
      if (saveMsg) saveMsg.textContent = msg
      // Store message for persistence across reads
      saveMessages.set(view.id, msg)
    } finally {
      savePending.delete(view.id)
      saveBtn.disabled = view.writable !== true && view.writable !== 'paused'
    }
  })
}

/** Set up priority move handlers for a view. */
function setupPriority(view: PanelView, answer: PanelOkAnswer): void {
  const section = content.querySelector(`[data-initiative="${view.id}"]`) as HTMLElement | null
  if (!section) return

  const priorityMsg = document.getElementById(`priorityMsg-${view.id}`)
  const moveButtons = section.querySelectorAll('[data-move]') as NodeListOf<HTMLButtonElement>

  // A redraw while a move runs draws its buttons disabled too
  if (movePending.has(view.id)) {
    for (const b of moveButtons) (b as HTMLButtonElement).disabled = true
  }

  for (const btn of moveButtons) {
    const button = btn as HTMLButtonElement
    button.addEventListener('click', async () => {
      if (button.disabled || movePending.has(view.id)) return

      const ref = button.dataset.ref
      const how = button.dataset.move as 'up' | 'down' | 'first'
      const initiative = button.dataset.initiative

      if (!ref || !how || !initiative) return

      // Clear saved message on press
      priorityMessages.delete(view.id)

      // Disable all move buttons during the operation
      movePending.add(view.id)
      for (const b of moveButtons) {
        (b as HTMLButtonElement).disabled = true
      }

      try {
        // Use the priorityText from module state (updated on each read)
        const shown = priorityTextByInitiative.get(view.id) ?? null
        const result = (await orca.plugin.request('ini.priority.move', {
          initiative,
          ref,
          how,
          shown,
        })) as { ok: boolean; message?: string }

        const msg = result.message ?? ''
        if (priorityMsg) {
          priorityMsg.textContent = msg
        }
        // Store message for persistence across reads
        if (msg) {
          priorityMessages.set(view.id, msg)
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : 'Could not move.'
        if (priorityMsg) {
          priorityMsg.textContent = msg
        }
        // Store message for persistence across reads
        priorityMessages.set(view.id, msg)
      } finally {
        movePending.delete(view.id)
        // Draw again even when the answer is the same, so the buttons come back as the files allow
        drawn = ''
        void read()
      }
    })
  }
}

// Read again button
readAgainBtn.addEventListener('click', () => {
  void read()
})

// Listen for workspace changes from Orca's frame events
orca.on('workspace.changed', () => {
  void read()
})

// Handle visibility changes for refresh timer
document.addEventListener('visibilitychange', () => {
  // Guard against undefined document
  if (typeof document === 'undefined') return
  if (document.visibilityState === 'visible' && currentAnswer) {
    scheduleRefresh(currentAnswer.refreshSeconds)
  } else if (refreshTimer !== null) {
    clearTimeout(refreshTimer)
    refreshTimer = null
  }
})

// Initial read
void read()
