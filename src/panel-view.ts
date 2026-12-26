// Craftar Initiatives panel: pure HTML builder functions.
// Every text value goes through esc(). No em dash or en dash anywhere.
import { PANEL_CSS } from './panel-styles'
import type { Initiative, Front, Demand, Plan, Backlog, Unreadable } from './folder'
import type { PriorityRow, Ref } from './view'
import { WITH_FRONT, frontWait, isDelivered, itemWait, look } from './waits'

export { PANEL_CSS }

export type PanelTab = 'fronts' | 'priority' | 'backlog'
/** What the person opened: page state, in memory only. */
export type Opened = {
  /** Initiatives whose New item form is open. */
  form: ReadonlySet<string>
  /** Initiatives whose finished fronts were opened (true) or closed (false) by hand. */
  done: ReadonlyMap<string, boolean>
}
export const NOTHING_OPEN: Opened = { form: new Set(), done: new Map() }

// Types for panel answers from worker

/** An item as the worker sends it: its text comes alone, when the screen asks for it. */
type NoBody<T> = Omit<T, 'body'>
type PageDemand = NoBody<Demand>
type PagePlan = NoBody<Plan>

export type PanelView = {
  id: string
  ok: boolean
  initiative?: Omit<Initiative, 'dir' | 'body'> // both removed by the worker
  matchedFront: string | null
  writable: false | 'closing' | 'newer schema' | 'unreadable' | 'paused' | true
  priorityWritable: boolean
  priorityStale?: boolean
  fronts: { front: NoBody<Front>; matched: boolean; parallel: boolean; demands: { demand: PageDemand; plans: PagePlan[] }[] }[]
  noFront: { demand: PageDemand; plans: PagePlan[] }[]
  noDemand: PagePlan[]
  backlog: (Pick<Backlog, 'id' | 'state' | 'stale'> & { label: string; link?: string; created?: string })[]
  priority: PriorityRow[]
  unreadable: Unreadable[]
  priorityText: string | null
}

export type PanelOkAnswer = {
  state: 'ok'
  worktree: string | null
  refreshSeconds: number
  views: PanelView[]
}

export type PanelNoneAnswer = {
  state: 'none'
  worktree: string | null
  refreshSeconds: number
  message: string
}

export type PanelErrorAnswer = {
  state: 'error'
  refreshSeconds: number
  message: string
}

export type PanelAnswer = PanelOkAnswer | PanelNoneAnswer | PanelErrorAnswer

/** Escapes & < > " ' for safe HTML insertion. */
export function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export const REFRESH_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/></svg>'

// The logo: decorative, the store icon (assets/icon.svg) inline: the logo's squares as list bullets with three grey lines, on the dark tile.
export const LOGO_ICON = '<svg class="logo" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><rect width="64" height="64" rx="10" fill="#0A0E13"/><g transform="translate(4.48 4.48) scale(2.29)"><path d="M2.2 2h3.6a1.2 1.2 0 0 1 1.2 1.2v3.6a1.2 1.2 0 0 1 -1.2 1.2h-3.6a1.2 1.2 0 0 1 -1.2 -1.2v-3.6a1.2 1.2 0 0 1 1.2 -1.2z" fill="#E7ECF1"/><path d="M2.2 9h3.6a1.2 1.2 0 0 1 1.2 1.2v3.6a1.2 1.2 0 0 1 -1.2 1.2h-3.6a1.2 1.2 0 0 1 -1.2 -1.2v-3.6a1.2 1.2 0 0 1 1.2 -1.2z" fill="#E9915A"/><path d="M2.2 16h3.6a1.2 1.2 0 0 1 1.2 1.2v3.6a1.2 1.2 0 0 1 -1.2 1.2h-3.6a1.2 1.2 0 0 1 -1.2 -1.2v-3.6a1.2 1.2 0 0 1 1.2 -1.2z" fill="#7FB4D6"/><path d="M11 4h11a1 1 0 0 1 1 1a1 1 0 0 1 -1 1h-11a1 1 0 0 1 -1 -1a1 1 0 0 1 1 -1zM11 11h11a1 1 0 0 1 1 1a1 1 0 0 1 -1 1h-11a1 1 0 0 1 -1 -1a1 1 0 0 1 1 -1zM11 18h7a1 1 0 0 1 1 1a1 1 0 0 1 -1 1h-7a1 1 0 0 1 -1 -1a1 1 0 0 1 1 -1z" fill="#8A96A3"/></g></svg>'

// State marks: small SVGs for states a mark is drawn for
const MARKS: Record<string, string> = {
  running: '<circle cx="8" cy="8" r="6"/><path d="M8 4.5a3.5 3.5 0 0 1 0 7z" fill="currentColor" stroke="none"/>',
  waiting: '<circle cx="8" cy="8" r="6"/><path d="M6.4 5.8v4.4M9.6 5.8v4.4"/>',
  // A wait on someone else than the person: the shape of waiting, in the default colour
  elsewhere: '<circle cx="8" cy="8" r="6"/><path d="M6.4 5.8v4.4M9.6 5.8v4.4"/>',
  queued: '<circle cx="8" cy="8" r="6"/>',
  done: '<circle cx="8" cy="8" r="6"/><path d="M5.3 8.2l1.9 1.9 3.5-3.9"/>',
  dropped: '<circle cx="8" cy="8" r="6"/><path d="M5.5 8h5"/>',
  parked: '<circle cx="8" cy="8" r="6"/><path d="M5.5 8h5"/>',
  draft: '<circle cx="8" cy="8" r="6"/>',
  new: '<circle cx="8" cy="8" r="3.4" fill="currentColor"/>',
  seen: '<circle cx="8" cy="8" r="6"/>',
}
// States that get a colour class
const STATE_CLASSES = new Set(['running', 'waiting', 'elsewhere', 'queued', 'done', 'dropped', 'parked', 'draft', 'new', 'seen', 'open', 'closing', 'paused'])

/** Returns the known state with a leading space, or an empty string for unknown states. */
function stateClass(state: string): string {
  return STATE_CLASSES.has(state) ? ` ${state}` : ''
}

function mark(state: string): string {
  const path = Object.hasOwn(MARKS, state) ? MARKS[state] : MARKS.queued
  return `<svg class="mk${stateClass(state)}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`
}

export function chip(state: string, look = state): string {
  return `<span class="chip${stateClass(look)}">${esc(state)}</span>`
}

// Icon paths for move buttons
const ICON_UP = 'M8 12V4M4.5 7.5L8 4l3.5 3.5'
const ICON_DOWN = 'M8 4v8M4.5 8.5L8 12l3.5-3.5'
const ICON_FIRST = 'M8 13V6M4.5 9.5L8 6l3.5 3.5M4 3h8'

function moveIcon(path: string): string {
  return `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`
}

/** The shell: header with title, worktree name and Read again button. */
export function shellHtml(worktree: string | null): string {
  const wtSpan = worktree ? `<span class="worktree-name">${esc(worktree)}</span>` : ''
  return `<main class="shell">
<header>
${LOGO_ICON}
<h1>Craftar Initiatives${wtSpan}</h1>
<button class="icon-btn" type="button" id="readAgain" title="Read again" aria-label="Read again">${REFRESH_ICON}</button>
</header>
<nav class="tabs" id="tabs" aria-label="Views" hidden><div class="vtabs"><button class="vtab" type="button" data-tab="fronts" aria-pressed="true">Fronts</button><button class="vtab" type="button" data-tab="priority" aria-pressed="false">Priority</button><button class="vtab" type="button" data-tab="backlog" aria-pressed="false">Backlog <i id="backlogNew" hidden></i></button></div></nav>
<div class="content" id="content" data-show="fronts"></div>
</main>`
}

/** state: 'none': a muted message. */
export function noneHtml(answer: PanelNoneAnswer): string {
  return `<p class="muted">${esc(answer.message)}</p>`
}

/** state: 'error': an error message. */
export function errorHtml(answer: PanelErrorAnswer): string {
  return `<p class="error">${esc(answer.message)}</p>`
}

/** The writable note for a view, if any. */
export function writableNote(view: PanelView): string {
  if (view.writable === 'paused') {
    return '<div class="note">Paused: writes still allowed.</div>'
  }
  if (view.writable === 'closing') {
    return '<div class="note">Closing: new items go to the next initiative.</div>'
  }
  if (view.writable === 'newer schema') {
    return '<div class="note">Read only: this initiative needs a newer Craftar Initiatives.</div>'
  }
  if (view.initiative?.stale) {
    return '<div class="note">Being written: showing the last good read.</div>'
  }
  if (view.writable === 'unreadable') {
    return '<div class="note">initiative.md cannot be read right now.</div>'
  }
  return ''
}

/** What a counter adds for the delivered ones, '' for none. A no-break space keeps the number by its word. */
function deliveredText(n: number): string {
  return n > 0 ? `, ${n}\u00a0delivered` : ''
}

/** Progress over demands: done, total (minus dropped), dropped, delivered and not done, text. */
export function progress(demands: { state: string; delivered?: string }[]): { done: number; total: number; dropped: number; delivered: number; text: string } {
  let done = 0
  let dropped = 0
  let delivered = 0
  for (const d of demands) {
    if (d.state === 'done') done++
    if (d.state === 'dropped') dropped++
    if (isDelivered(d)) delivered++
  }
  const total = demands.length - dropped
  let text: string
  if (total === 0 && dropped === 0) {
    text = 'No demands'
  } else if (total === 0) {
    text = `${dropped} dropped`
  } else if (dropped > 0) {
    text = `${done} of ${total} done${deliveredText(delivered)}, ${dropped} dropped`
  } else {
    text = `${done} of ${total} done${deliveredText(delivered)}`
  }
  return { done, total, dropped, delivered, text }
}

/** Split fronts into live (not done/parked or matched) and finished (done/parked and not matched). */
function splitFronts(view: PanelView): { live: PanelView['fronts']; finished: PanelView['fronts'] } {
  const live = view.fronts.filter((f) => !['done', 'parked'].includes(f.front.state) || f.matched)
  const finished = view.fronts.filter((f) => ['done', 'parked'].includes(f.front.state) && !f.matched)
  return { live, finished }
}

/** Whether the finished fronts of a view show: as set by hand, else only when the pane holds nothing else. */
export function doneIsOpen(view: PanelView, opened: Opened): boolean {
  const byHand = opened.done.get(view.id)
  if (byHand !== undefined) return byHand
  // Open by default only when the pane holds nothing else
  const { live } = splitFronts(view)
  return live.length === 0 && view.noFront.length === 0 && view.noDemand.length === 0
}

export function newItems(answer: PanelAnswer): number {
  if (answer.state !== 'ok') return 0
  let n = 0
  for (const v of answer.views) {
    for (const b of v.backlog) {
      if (b.state === 'new') n++
    }
  }
  return n
}

/** Render the unreadable files section. */
export function unreadableHtml(unreadable: Unreadable[]): string {
  if (unreadable.length === 0) return ''
  return unreadable.map((u) => `<p class="bad">Cannot read: ${esc(u.file)}</p>`).join('')
}

type Place = 'head' | 'front' | 'demand' | 'plan' | 'priority' | 'backlog'

/**
 * An item's title: plain text in the panel; on the screen (`items`) the button that opens its text.
 * The key also says where it is drawn, because one item may be drawn twice.
 */
function titleHtml(title: string, ref: string, place: Place, items: boolean): string {
  if (!items) return esc(title)
  return `<button type="button" class="it-btn" data-item="${esc(ref)}" data-key="${place}:${esc(ref)}">${esc(title)}</button>`
}

/** Render a plan row. A plan's front is its demand's. */
function planRowHtml(view: PanelView, p: PagePlan, items: boolean, frontId?: string): string {
  const stale = p.stale ? ' <em>being written</em>' : ''
  const wait = itemWait(view.fronts, p, frontId)
  const says = ['plan']
  if (!wait || p.state === 'draft') says.push(p.state)
  if (wait) says.push(`waiting ${wait.who}${wait.since}`)
  if (isDelivered(p)) says.push('delivered')
  return `<div class="plan">${mark(look(p.state, wait).mark)}<span>${titleHtml(p.title, `plans/${p.id}`, 'plan', items)}${stale} <small>${esc(says.join(', '))}</small></span></div>`
}

/** Render a demand row (with its plans). */
function demandRowHtml(view: PanelView, d: { demand: PageDemand; plans: PagePlan[] }, items: boolean): string {
  const { demand } = d
  const stateRowClass = demand.state === 'done' ? ' done' : demand.state === 'dropped' ? ' dropped' : ''
  const stale = demand.stale ? ' <em>being written</em>' : ''
  const wait = itemWait(view.fronts, demand, demand.front)
  const seen = look(demand.state, wait)
  const says = [isDelivered(demand) ? 'delivered' : '', wait ? `waiting ${wait.who}${wait.since}` : ''].filter(Boolean).join(', ')
  const line = says ? `<small>${esc(says[0].toUpperCase() + says.slice(1))}</small>` : ''
  let html = `<div class="row${stateRowClass}">${mark(seen.mark)}<span class="rt">${titleHtml(demand.title, `demands/${demand.id}`, 'demand', items)}${stale}${line}</span><span class="rs${stateClass(seen.mark)}">${esc(seen.word)}</span></div>`
  for (const p of d.plans) {
    html += planRowHtml(view, p, items, demand.front)
  }
  return html
}

/** Render a front card. */
function frontCardHtml(view: PanelView, f: PanelView['fronts'][number], items: boolean): string {
  const cls = f.matched ? 'card front matched' : 'card front'
  const p = progress(f.demands.map((d) => d.demand))
  const tags: string[] = []
  if (f.front.agent) tags.push(`<span>Agent ${esc(f.front.agent)}</span>`)
  if (f.matched) tags.push('<span class="tag">This worktree</span>')
  if (f.parallel) tags.push('<span class="tag">In parallel</span>')
  if (f.front.stale) tags.push('<em>being written</em>')
  tags.push(`<span class="pg">${p.text}</span>`)
  const bar = p.total > 0 ? `<progress class="bar" max="${p.total}" value="${p.done}" aria-hidden="true"></progress>` : ''
  const rows = f.demands.map((d) => demandRowHtml(view, d, items)).join('')
  const wait = frontWait(view.fronts, f.front)
  const waits = wait?.who ? `<div class="wt">Waiting ${esc(wait.who + wait.since)}</div>` : ''
  return `<div class="${cls}"><div class="ft"><h4>${titleHtml(f.front.title, `fronts/${f.front.id}`, 'front', items)}</h4>${chip(f.front.state, look(f.front.state, wait).mark)}</div><div class="fm">${tags.join('')}</div>${waits}${bar}<div class="rows">${rows}</div></div>`
}

/** Render the fronts pane. */
export function frontsPaneHtml(view: PanelView, opened: Opened, items = false): string {
  const { live, finished } = splitFronts(view)

  let html = ''
  // Fronts heading and live front cards
  if (live.length > 0) {
    html += `<h3 class="sec">Fronts <span>${live.length}</span></h3>`
    html += live.map((f) => frontCardHtml(view, f, items)).join('')
  } else if (finished.length === 0 && view.noFront.length === 0 && view.noDemand.length === 0) {
    html += '<p class="hint">No fronts yet.</p>'
  }

  // No front
  if (view.noFront.length > 0) {
    html += `<h3 class="sec">No front <span>${view.noFront.length}</span></h3>`
    html += `<div class="card rows">${view.noFront.map((d) => demandRowHtml(view, d, items)).join('')}</div>`
  }

  // No demand
  if (view.noDemand.length > 0) {
    html += `<h3 class="sec">No demand <span>${view.noDemand.length}</span></h3>`
    html += `<div class="card rows">${view.noDemand.map((p) => planRowHtml(view, p, items)).join('')}</div>`
  }

  // Done and parked (foldable)
  if (finished.length > 0) {
    const isOpen = doneIsOpen(view, opened)
    html += `<button class="sec fold" type="button" data-toggle="done:${esc(view.id)}" aria-expanded="${isOpen}">Done and parked <span>${finished.length}</span></button>`
    if (isOpen) {
      html += finished.map((f) => frontCardHtml(view, f, items)).join('')
    }
  }

  return html
}

/** Find the front title for a demand id, or 'No front'. */
function findFrontTitle(view: PanelView, demandId: string): string {
  for (const f of view.fronts) {
    for (const d of f.demands) {
      if (d.demand.id === demandId) return f.front.title
    }
  }
  return 'No front'
}

/** The mark and the word of a row of the priority: on whom a demand waits, with no time. */
function priorityLook(view: PanelView, row: { kind: string; id: string; state: string }): { mark: string; word: string } {
  const demand = row.kind === 'demand' && [...view.fronts.flatMap((f) => f.demands), ...view.noFront].find((d) => d.demand.id === row.id)?.demand
  const wait = demand ? itemWait(view.fronts, demand, demand.front) : null
  const seen = look(row.state, wait)
  return wait && wait.who !== WITH_FRONT ? { mark: seen.mark, word: `waiting ${wait.who}` } : seen
}

/** Render the priority pane. */
export function priorityPaneHtml(view: PanelView, items = false): string {
  let html = ''
  if (view.priorityStale) {
    html += '<div class="note">priority.md is being written: showing the last good read.</div>'
  }
  if (view.priority.length === 0) {
    html += '<p class="hint">Nothing to order yet.</p>'
  } else {
    html += '<p class="hint">The coordinator starts from the top. Moving an item stops nothing already running.</p>'
    html += '<div class="card rows">'
    const movable = view.priority.filter((r) => r.movable)
    const firstRef = movable[0]?.ref ?? null
    const lastRef = movable[movable.length - 1]?.ref ?? null
    let num = 0
    for (const row of view.priority) {
      if (row.kind === 'gone') {
        html += `<div class="row q gone"><span class="no"></span><span class="rt">gone: ${esc(row.ref)}</span></div>`
        continue
      }
      if (row.kind === 'unreadable') {
        const text = row.file.endsWith('/')
          ? `${esc(row.ref)}: may be behind something in ${esc(row.file)} that cannot be read`
          : `cannot be read: ${esc(row.file)}`
        html += `<div class="row q gone"><span class="no"></span><span class="rt">${text}</span></div>`
        continue
      }
      const where = row.kind === 'backlog' ? 'Backlog' : findFrontTitle(view, row.id)
      const title = titleHtml(row.title, row.ref, 'priority', items)
      const stale = row.stale ? ' <em>being written</em>' : ''
      const seen = priorityLook(view, row)
      if (row.movable) {
        num++
        const isFirst = row.ref === firstRef
        const isLast = row.ref === lastRef
        const upDis = !view.priorityWritable || isFirst ? ' disabled' : ''
        const downDis = !view.priorityWritable || isLast ? ' disabled' : ''
        const firstDis = !view.priorityWritable || isFirst ? ' disabled' : ''
        const buttons = `<span class="mv"><button type="button" title="Up" aria-label="Up: ${esc(row.title)}" data-move="up" data-ref="${esc(row.ref)}" data-initiative="${esc(view.id)}"${upDis}>${moveIcon(ICON_UP)}</button><button type="button" title="Down" aria-label="Down: ${esc(row.title)}" data-move="down" data-ref="${esc(row.ref)}" data-initiative="${esc(view.id)}"${downDis}>${moveIcon(ICON_DOWN)}</button><button type="button" title="First" aria-label="First: ${esc(row.title)}" data-move="first" data-ref="${esc(row.ref)}" data-initiative="${esc(view.id)}"${firstDis}>${moveIcon(ICON_FIRST)}</button></span>`
        html += `<div class="row q"><span class="no">${num}</span><span class="rt">${title}${stale}<small>${mark(seen.mark)}${esc(seen.word)} \u00b7 ${esc(where)}</small></span>${buttons}</div>`
      } else {
        // Non-movable row: no number, no buttons
        html += `<div class="row q"><span class="no"></span><span class="rt">${title}${stale}<small>${mark(seen.mark)}${esc(seen.word)} \u00b7 ${esc(where)}</small></span></div>`
      }
    }
    html += '</div>'
  }
  html += `<div class="priority-message" id="priorityMsg-${esc(view.id)}" role="status"></div>`
  return html
}

/** Render the backlog pane. */
export function backlogPaneHtml(view: PanelView, opened: Opened, items = false): string {
  const formOpen = opened.form.has(view.id)
  const disabled = view.writable !== true && view.writable !== 'paused' ? ' disabled' : ''
  let html = ''
  // New item button
  html += `<button class="btn" type="button" data-toggle="form:${esc(view.id)}" aria-expanded="${formOpen}"${formOpen ? ' hidden' : ''}${disabled}>New item</button>`
  // New item form
  html += `<div class="card form"${formOpen ? '' : ' hidden'}><textarea aria-label="New item" maxlength="16000" placeholder="Describe the item..."${disabled}></textarea><input type="url" aria-label="Link (optional)" maxlength="2048" placeholder="Link (optional)"${disabled}><div class="fr"><button class="btn go" type="button" data-save data-initiative="${esc(view.id)}"${disabled}>Save</button><button class="btn" type="button" data-close="${esc(view.id)}">Close</button></div></div>`
  // Message outside the form
  html += `<div class="save-message" id="saveMsg-${esc(view.id)}" role="status"></div>`
  // Backlog items
  if (view.backlog.length > 0) {
    const newCount = view.backlog.filter((b) => b.state === 'new').length
    const countText = newCount > 0 ? `<span class="n">${newCount} new</span>` : `${view.backlog.length}`
    html += `<h3 class="sec">Backlog ${countText}</h3>`
    html += '<div class="card rows">'
    for (const b of view.backlog) {
      const stale = b.stale ? ' <em>being written</em>' : ''
      const link = b.link ? `<small class="lk">${esc(b.link)}</small>` : ''
      html += `<div class="row">${mark(b.state)}<span class="rt">${titleHtml(b.label, `backlog/${b.id}`, 'backlog', items)}${stale}${link}</span><span class="rs${stateClass(b.state)}">${esc(b.state)}</span></div>`
    }
    html += '</div>'
  } else {
    html += '<p class="hint">No backlog items.</p>'
  }
  return html
}

/** Render the head of a view. */
export function headHtml(view: PanelView, items = false): string {
  if (!view.initiative) return ''
  const allDemands = [...view.fronts.flatMap((f) => f.demands.map((d) => d.demand)), ...view.noFront.map((d) => d.demand)]
  const p = progress(allDemands)
  const frontWord = view.fronts.length === 1 ? 'front' : 'fronts'
  const demandText = p.total === 0 ? 'no demands' : `${p.done} of ${p.total} demands done${deliveredText(p.delivered)}`
  // The panel opens the screen; the screen does not open itself
  const id = esc(view.id)
  const open = items ? '' : `<button type="button" class="btn" data-screen="${id}">Open screen</button><div class="save-message" id="screenMsg-${id}" role="status"></div>`
  return `<div class="ih"><div class="it"><h2>${titleHtml(view.initiative.title, 'initiative', 'head', items)}</h2>${chip(view.initiative.state)}</div><div class="im">${esc(view.initiative.date)}<span class="sum"> \u00b7 ${view.fronts.length} ${frontWord} \u00b7 ${demandText}</span></div>${open}</div>`
}

/** Render a single view section. */
function sectionHtml(view: PanelView, opened: Opened): string {
  if (!view.ok || !view.initiative) {
    // Unreadable initiative
    return `<section><div class="ih"><div class="it"><h2>${esc(view.id)}</h2>${chip('unreadable')}</div></div>${unreadableHtml(view.unreadable)}</section>`
  }

  let html = `<section data-initiative="${esc(view.id)}">`
  html += headHtml(view)
  html += writableNote(view)
  html += `<div class="pane fronts">${frontsPaneHtml(view, opened)}</div>`
  html += `<div class="pane priority">${priorityPaneHtml(view)}</div>`
  html += `<div class="pane backlog">${backlogPaneHtml(view, opened)}</div>`
  html += unreadableHtml(view.unreadable)
  html += '</section>'
  return html
}

/** Render all views for state: 'ok'. */
export function viewHtml(answer: PanelOkAnswer, opened: Opened = NOTHING_OPEN): string {
  return answer.views.map((v) => sectionHtml(v, opened)).join('')
}
