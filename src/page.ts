// What the panel and the screen share: reading, drawing, and the two presses that write. A page
// calls startPage once, at its entry's top level, because Orca only imports an entry.
// It reaches no network and stores nothing. No em dash or en dash anywhere.

import { noneHtml, errorHtml, doneIsOpen, type Opened } from './panel-view'
import type { PanelAnswer, PanelOkAnswer, PanelView } from './panel-view'

declare const orca: {
  on: (event: string, handler: () => void) => () => void
  plugin: {
    request: (name: string, input: unknown) => Promise<unknown>
    on: (event: string, handler: () => void) => () => void
  }
}

export type PageOptions = {
  css: string
  /** The page's fixed part. It holds `#content`, where the answer is drawn, and `#readAgain`. */
  shell: string
  /** The content of an answer that holds initiatives, `views` already cut by `shown`. */
  html: (answer: PanelOkAnswer, opened: Opened) => string
  /** Which views to draw, asked at every draw; without it, all of them. */
  shown?: (views: PanelView[]) => PanelView[]
  /** Once per read that ends, before its draw, with the whole answer; a failed read gives an error. */
  onAnswer?: (answer: PanelAnswer) => void
  /** Only when the content was drawn anew, so its elements have no listener of the caller's yet. */
  onDraw?: () => void
}

export type Page = {
  /** Draw what is known; nothing is touched when it is the same, unless forced. */
  redraw: (force?: boolean) => void
  read: () => Promise<void>
  answer: () => PanelAnswer | null
}

export function startPage(options: PageOptions): Page {
  // State
  let currentAnswer: PanelAnswer | null = null
  let reading = false
  /** A read was requested while one was running; start another when it ends. */
  let again = false
  let refreshTimer: ReturnType<typeof setTimeout> | null = null
  let answerSeq = 0
  /** The last HTML drawn to content, to skip assignment when identical. */
  let drawn = ''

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

  const TEXT_REQUIRED = 'Text is required.'

  // What is open: page state, in memory only
  const openForms: Set<string> = new Set()
  const doneOpen: Map<string, boolean> = new Map()

  // Draw the shell once
  const style = document.createElement('style')
  style.textContent = options.css
  document.head.appendChild(style)
  document.body.innerHTML = options.shell

  const content = document.getElementById('content')!
  const readAgainBtn = document.getElementById('readAgain') as HTMLButtonElement

  /** The opened state passed to the page's html. */
  function getOpened(): Opened {
    return { form: openForms, done: doneOpen }
  }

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
      options.onAnswer?.(answer)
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
      options.onAnswer?.(currentAnswer)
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

  /** Focus a toggle button by its data-toggle value. */
  function focusToggle(key: string, preventScroll = false): void {
    const toggles = content.querySelectorAll('[data-toggle]') as NodeListOf<HTMLElement>
    for (const btn of toggles) {
      if (btn.dataset.toggle === key) {
        if (preventScroll) {
          btn.focus({ preventScroll: true })
        } else {
          btn.focus()
        }
        break
      }
    }
  }

  /** Set both message elements for a view from the stored messages, or to empty. */
  function showMessages(view: PanelView): void {
    const msgEl = document.getElementById(`saveMsg-${view.id}`)
    if (msgEl) msgEl.textContent = saveMessages.get(view.id) ?? ''
    const pmsgEl = document.getElementById(`priorityMsg-${view.id}`)
    if (pmsgEl) pmsgEl.textContent = priorityMessages.get(view.id) ?? ''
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

    // What is drawn: every view, or those this page chose
    const answer: PanelAnswer =
      currentAnswer.state === 'ok' && options.shown
        ? { ...currentAnswer, views: options.shown(currentAnswer.views) }
        : currentAnswer

    let html: string
    if (answer.state === 'none') {
      html = noneHtml(answer)
    } else if (answer.state === 'error') {
      html = errorHtml(answer)
    } else {
      // state: 'ok'
      html = options.html(answer, getOpened())
    }

    // Skip innerHTML assignment when content is identical (preserves focus and caret)
    if (html === drawn) {
      // Still set saved messages
      if (answer.state === 'ok') {
        for (const view of answer.views) {
          showMessages(view)
        }
      }
      return
    }

    // Remember focus before redraw: textarea, link input, toggle button, or an element with a key
    let toFocusField: { initiative: string; kind: 'textarea' | 'link' } | null = null
    let toFocusToggle: string | null = null
    let toFocusKey: string | null = null
    try {
      const activeEl = document.activeElement as HTMLElement | null
      if (activeEl) {
        const section = activeEl.closest?.('[data-initiative]') as HTMLElement | null
        if (section?.dataset.initiative) {
          if (activeEl.tagName === 'TEXTAREA') {
            toFocusField = { initiative: section.dataset.initiative, kind: 'textarea' }
          } else if (activeEl.tagName === 'INPUT' && (activeEl as HTMLInputElement).type === 'url') {
            toFocusField = { initiative: section.dataset.initiative, kind: 'link' }
          }
        }
        // Check if it's a toggle button
        if (activeEl.dataset?.toggle) {
          toFocusToggle = activeEl.dataset.toggle
        } else if (activeEl.dataset?.key) {
          toFocusKey = activeEl.dataset.key
        }
      }
    } catch {
      // Document may not be available in tests after teardown
    }

    content.innerHTML = html
    drawn = html

    // Restore form values and attach handlers only for ok state
    if (answer.state === 'ok') {
      setupToggles(answer.views)
      for (const view of answer.views) {
        if (!view.ok) continue
        setupForm(view, answer, toFocusField)
        setupPriority(view, answer)
        showMessages(view)
      }
    }

    // Restore toggle button focus
    if (toFocusToggle) {
      focusToggle(toFocusToggle, true)
    }
    if (toFocusKey) {
      for (const el of content.querySelectorAll('[data-key]') as NodeListOf<HTMLElement>) {
        if (el.dataset.key === toFocusKey) {
          el.focus({ preventScroll: true })
          break
        }
      }
    }

    options.onDraw?.()
  }

  /** Set up toggle handlers for all views. Runs once per draw. */
  function setupToggles(views: PanelView[]): void {
    // Build a map of view id to view for quick lookup
    const viewById = new Map<string, PanelView>()
    for (const view of views) {
      viewById.set(view.id, view)
    }

    // Toggle handlers for form and done
    const toggles = content.querySelectorAll('[data-toggle]') as NodeListOf<HTMLElement>
    for (const btn of toggles) {
      const toggle = btn.dataset.toggle
      if (!toggle) continue
      const [kind, ...rest] = toggle.split(':')
      const id = rest.join(':')
      const view = viewById.get(id)
      if (!view) continue

      btn.addEventListener('click', () => {
        if (kind === 'form') {
          // Open the form
          openForms.add(id)
          // Clear Saved. message only
          if (saveMessages.get(id) === 'Saved.') {
            saveMessages.delete(id)
          }
          draw()
          // Focus the textarea
          const sec = content.querySelector(`[data-initiative="${id}"]`) as HTMLElement | null
          if (sec) {
            const textarea = sec.querySelector('textarea') as HTMLTextAreaElement | null
            if (textarea) textarea.focus()
          }
        } else if (kind === 'done') {
          // Toggle done state to the opposite of current
          const currentOpen = doneIsOpen(view, getOpened())
          doneOpen.set(id, !currentOpen)
          draw()
        }
      })
    }

    // Close button handlers
    const closeButtons = content.querySelectorAll('[data-close]') as NodeListOf<HTMLElement>
    for (const btn of closeButtons) {
      const id = btn.dataset.close
      if (!id || !viewById.has(id)) continue

      btn.addEventListener('click', () => {
        // Close the form but keep its text
        openForms.delete(id)
        // Clear "Text is required." when the form closes
        if (saveMessages.get(id) === TEXT_REQUIRED) {
          saveMessages.delete(id)
        }
        draw()
        // Focus the New item button
        focusToggle(`form:${id}`)
      })
    }
  }

  /** Enable or disable the drawn Save button for an initiative based on the current answer's writable. */
  function enableSave(id: string): void {
    const sec = content.querySelector(`[data-initiative="${id}"]`) as HTMLElement | null
    const sv = sec?.querySelector('[data-save]') as HTMLButtonElement | null
    if (sv && currentAnswer?.state === 'ok') {
      const currentView = currentAnswer.views.find((v) => v.id === id)
      if (currentView) {
        sv.disabled = currentView.writable !== true && currentView.writable !== 'paused'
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

    if (!textarea || !linkInput || !saveBtn) return

    // Restore form state
    const state = getFormState(view.id)
    textarea.value = state.text
    linkInput.value = state.link

    // Disable Save if a save is pending
    if (savePending.has(view.id)) {
      saveBtn.disabled = true
    }

    // Restore focus if this was the focused field
    if (toFocus && toFocus.initiative === view.id) {
      if (toFocus.kind === 'textarea') {
        textarea.focus({ preventScroll: true })
      } else if (toFocus.kind === 'link') {
        linkInput.focus({ preventScroll: true })
      }
    }

    // Track form changes
    textarea.addEventListener('input', () => {
      formState.set(view.id, { text: textarea.value, link: linkInput.value })
      // Clear "Text is required." when the text is no longer blank
      if (textarea.value.trim() && saveMessages.get(view.id) === TEXT_REQUIRED) {
        saveMessages.delete(view.id)
        const msgEl = document.getElementById(`saveMsg-${view.id}`)
        if (msgEl) msgEl.textContent = ''
      }
    })
    linkInput.addEventListener('input', () => {
      formState.set(view.id, { text: textarea.value, link: linkInput.value })
    })

    // Save handler
    saveBtn.addEventListener('click', async () => {
      if (savePending.has(view.id)) return
      if (saveBtn.disabled) return

      // Clear saved message on press: both the stored message and the drawn element
      saveMessages.delete(view.id)
      const msgEl = document.getElementById(`saveMsg-${view.id}`)
      if (msgEl) msgEl.textContent = ''

      const text = textarea.value.trim()
      const link = linkInput.value.trim()

      if (!text) {
        // Store message for persistence across reads
        saveMessages.set(view.id, TEXT_REQUIRED)
        const saveMsg = document.getElementById(`saveMsg-${view.id}`)
        if (saveMsg) saveMsg.textContent = TEXT_REQUIRED
        return
      }

      savePending.add(view.id)
      // Disable this Save button
      saveBtn.disabled = true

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

        const msgElNow = document.getElementById(`saveMsg-${view.id}`)

        if (result.ok) {
          // Store message for persistence across reads
          saveMessages.set(view.id, 'Saved.')
          // Check if the form still holds what was sent (compare stored state, not drawn elements)
          const nowState = getFormState(view.id)
          const unchanged = nowState.text.trim() === text && nowState.link.trim() === link
          if (unchanged) {
            // Clear form
            formState.set(view.id, { text: '', link: '' })
            // Close the form
            openForms.delete(view.id)
            // Look up elements for focus check (they may have been redrawn)
            const sec = content.querySelector(`[data-initiative="${view.id}"]`) as HTMLElement | null
            const ta = sec?.querySelector('textarea') as HTMLTextAreaElement | null
            const li = sec?.querySelector('input[type="url"]') as HTMLInputElement | null
            const sv = sec?.querySelector('[data-save]') as HTMLButtonElement | null
            // Check focus before draw: should focus New item button only if nothing else took it
            const activeEl = document.activeElement as HTMLElement | null
            const shouldFocusNewItem = !activeEl || activeEl === document.body ||
              activeEl === ta || activeEl === li || activeEl === sv
            // Delete pending before draw so draw() sets the correct disabled state
            savePending.delete(view.id)
            draw()
            if (shouldFocusNewItem) {
              focusToggle(`form:${view.id}`)
            }
          } else {
            // Keep the form open with what was typed
            savePending.delete(view.id)
            draw()
          }
          // Read again to get updated view
          void read()
        } else {
          const msg = result.message ?? 'Could not save.'
          if (msgElNow) msgElNow.textContent = msg
          // Store message for persistence across reads
          saveMessages.set(view.id, msg)
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : 'Could not save.'
        const msgElNow = document.getElementById(`saveMsg-${view.id}`)
        if (msgElNow) msgElNow.textContent = msg
        // Store message for persistence across reads
        saveMessages.set(view.id, msg)
      } finally {
        // Always delete pending mark and set Save disabled state from current writable
        savePending.delete(view.id)
        enableSave(view.id)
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

  return {
    redraw(force = false) {
      if (force) drawn = ''
      draw()
    },
    read,
    answer: () => currentAnswer,
  }
}
