// Craftar Initiatives panel: pure HTML builder functions.
// Every text value goes through esc(). No em dash or en dash anywhere.
import { PANEL_CSS } from './panel-styles'
import type { Initiative, Front, Demand, Plan, Backlog, Unreadable } from './folder'
import type { PriorityRow, Ref } from './view'

export { PANEL_CSS }

// Types for panel answers from worker

export type PanelView = {
  id: string
  ok: boolean
  initiative?: Omit<Initiative, 'dir'> // dir removed by worker
  matchedFront: string | null
  writable: false | 'closing' | 'newer schema' | 'unreadable' | 'paused' | true
  priorityWritable: boolean
  priorityStale?: boolean
  fronts: { front: Front; matched: boolean; parallel: boolean; demands: { demand: Demand; plans: Plan[] }[] }[]
  noFront: { demand: Demand; plans: Plan[] }[]
  noDemand: Plan[]
  backlog: (Pick<Backlog, 'id' | 'state' | 'stale'> & { label: string; link?: string })[]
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

const REFRESH_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/></svg>'

// The logo: decorative, the store icon (assets/icon.svg) inline: the logo's squares as list bullets with three grey lines, on the dark tile.
export const LOGO_ICON = '<svg class="logo" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><rect width="64" height="64" rx="10" fill="#0A0E13"/><g transform="translate(4.48 4.48) scale(2.29)"><path d="M2.2 2h3.6a1.2 1.2 0 0 1 1.2 1.2v3.6a1.2 1.2 0 0 1 -1.2 1.2h-3.6a1.2 1.2 0 0 1 -1.2 -1.2v-3.6a1.2 1.2 0 0 1 1.2 -1.2z" fill="#E7ECF1"/><path d="M2.2 9h3.6a1.2 1.2 0 0 1 1.2 1.2v3.6a1.2 1.2 0 0 1 -1.2 1.2h-3.6a1.2 1.2 0 0 1 -1.2 -1.2v-3.6a1.2 1.2 0 0 1 1.2 -1.2z" fill="#E9915A"/><path d="M2.2 16h3.6a1.2 1.2 0 0 1 1.2 1.2v3.6a1.2 1.2 0 0 1 -1.2 1.2h-3.6a1.2 1.2 0 0 1 -1.2 -1.2v-3.6a1.2 1.2 0 0 1 1.2 -1.2z" fill="#7FB4D6"/><path d="M11 4h11a1 1 0 0 1 1 1a1 1 0 0 1 -1 1h-11a1 1 0 0 1 -1 -1a1 1 0 0 1 1 -1zM11 11h11a1 1 0 0 1 1 1a1 1 0 0 1 -1 1h-11a1 1 0 0 1 -1 -1a1 1 0 0 1 1 -1zM11 18h7a1 1 0 0 1 1 1a1 1 0 0 1 -1 1h-7a1 1 0 0 1 -1 -1a1 1 0 0 1 1 -1z" fill="#8A96A3"/></g></svg>'

/** The shell: header with title, worktree name and Read again button. */
export function shellHtml(worktree: string | null): string {
  const wtSpan = worktree ? `<span class="worktree-name">${esc(worktree)}</span>` : ''
  return `<main class="shell">
<header>
${LOGO_ICON}
<h1>Craftar Initiatives${wtSpan}</h1>
<button class="icon-btn" type="button" id="readAgain" title="Read again" aria-label="Read again">${REFRESH_ICON}</button>
</header>
<div class="content" id="content"></div>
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
function writableNote(view: PanelView): string {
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

/** State mark text for fronts. */
function frontStateMark(state: Front['state']): string {
  return esc(state) // running, waiting, queued, done, parked
}

/** State mark text for demands. */
function demandStateMark(state: Demand['state']): string {
  return esc(state) // running, queued, done, dropped
}

/** State mark text for plans. */
function planStateMark(state: Plan['state']): string {
  return esc(state) // draft, running, done, dropped
}

/** Render a front row with its demands and plans. */
function frontHtml(
  f: PanelView['fronts'][number],
  initiativeId: string,
  priorityWritable: boolean
): string {
  const matchedClass = f.matched ? ' matched' : ''
  const badges: string[] = []
  if (f.matched) badges.push('<span class="badge">This worktree</span>')
  if (f.parallel) badges.push('<span class="badge">In parallel</span>')
  const agentText = f.front.agent ? ` agent ${esc(f.front.agent)}` : ''
  const staleNote = f.front.stale ? ' <span class="stale-note">being written</span>' : ''

  let html = `<div class="front-row${matchedClass}">
<span class="front-title">${esc(f.front.title)}</span>
<span class="state-mark">${frontStateMark(f.front.state)}</span>
${agentText ? `<span class="state-mark">${agentText}</span>` : ''}
${badges.join('')}
${staleNote}
</div>`

  for (const d of f.demands) {
    const demandStale = d.demand.stale ? ' <span class="stale-note">being written</span>' : ''
    html += `<div class="demand-row">
<span>${esc(d.demand.title)}</span>
<span class="state-mark">${demandStateMark(d.demand.state)}</span>
${demandStale}
</div>`
    for (const p of d.plans) {
      const planStale = p.stale ? ' <span class="stale-note">being written</span>' : ''
      html += `<div class="plan-row">
<span>${esc(p.title)}</span>
<span class="state-mark">${planStateMark(p.state)}</span>
${planStale}
</div>`
    }
  }

  return html
}

/** Render the No front group. */
function noFrontHtml(noFront: PanelView['noFront']): string {
  if (noFront.length === 0) return ''

  let html = '<h3>No front</h3>'
  for (const d of noFront) {
    const demandStale = d.demand.stale ? ' <span class="stale-note">being written</span>' : ''
    html += `<div class="demand-row" style="padding-left: 0">
<span>${esc(d.demand.title)}</span>
<span class="state-mark">${demandStateMark(d.demand.state)}</span>
${demandStale}
</div>`
    for (const p of d.plans) {
      const planStale = p.stale ? ' <span class="stale-note">being written</span>' : ''
      html += `<div class="plan-row" style="padding-left: 16px">
<span>${esc(p.title)}</span>
<span class="state-mark">${planStateMark(p.state)}</span>
${planStale}
</div>`
    }
  }
  return html
}

/** Render the No demand group. */
function noDemandHtml(noDemand: PanelView['noDemand']): string {
  if (noDemand.length === 0) return ''

  let html = '<h3>No demand</h3>'
  for (const p of noDemand) {
    const planStale = p.stale ? ' <span class="stale-note">being written</span>' : ''
    html += `<div class="plan-row" style="padding-left: 0">
<span>${esc(p.title)}</span>
<span class="state-mark">${planStateMark(p.state)}</span>
${planStale}
</div>`
  }
  return html
}

/** Render the backlog section. */
function backlogHtml(backlog: PanelView['backlog']): string {
  if (backlog.length === 0) return ''

  let html = '<h3>Backlog</h3>'
  for (const b of backlog) {
    const stateText = b.state === 'new' ? 'new' : 'seen'
    const staleNote = b.stale ? ' <span class="stale-note">being written</span>' : ''
    html += `<div class="backlog-item">
<span>${esc(b.label)}</span>
<span class="state-mark">${stateText}</span>
${b.link ? `<span class="backlog-link">${esc(b.link)}</span>` : ''}
${staleNote}
</div>`
  }
  return html
}

/** Render the priority section. */
function priorityHtml(
  priority: PanelView['priority'],
  initiativeId: string,
  priorityWritable: boolean,
  priorityStale: boolean
): string {
  if (priority.length === 0) return ''

  const movableRows = priority.filter((r) => r.movable)
  const firstMovableRef = movableRows[0]?.ref ?? null
  const lastMovableRef = movableRows[movableRows.length - 1]?.ref ?? null

  let html = '<h3>Priority</h3>'
  if (priorityStale) html += '<div class="note">priority.md is being written: showing the last good read.</div>'
  html += '<ol class="priority-list">'
  for (const row of priority) {
    if (row.kind === 'gone') {
      html += `<li class="gone">gone: ${esc(row.ref)}</li>`
      continue
    }
    if (row.kind === 'unreadable') {
      // A folder named means the item may sit behind something in it that cannot be read now
      html += row.file.endsWith('/')
        ? `<li class="gone">${esc(row.ref)}: may be behind something in ${esc(row.file)} that cannot be read</li>`
        : `<li class="gone">cannot be read: ${esc(row.file)}</li>`
      continue
    }

    const isFirst = row.ref === firstMovableRef
    const isLast = row.ref === lastMovableRef
    const stateText = row.kind === 'backlog' ? row.state : row.state

    // Determine which buttons are disabled
    const upDisabled = !priorityWritable || isFirst ? ' disabled' : ''
    const downDisabled = !priorityWritable || isLast ? ' disabled' : ''
    const firstDisabled = !priorityWritable || isFirst ? ' disabled' : ''

    const buttons = row.movable
      ? `<span class="priority-buttons">
<button type="button" data-move="up" data-ref="${esc(row.ref)}" data-initiative="${esc(initiativeId)}"${upDisabled}>Up</button>
<button type="button" data-move="down" data-ref="${esc(row.ref)}" data-initiative="${esc(initiativeId)}"${downDisabled}>Down</button>
<button type="button" data-move="first" data-ref="${esc(row.ref)}" data-initiative="${esc(initiativeId)}"${firstDisabled}>First</button>
</span>`
      : ''

    const staleNote = row.stale ? ' <span class="stale-note">being written</span>' : ''

    html += `<li>
<span>${esc(row.title)}</span>
<span class="state-mark">${esc(stateText)}</span>
${buttons}
${staleNote}
</li>`
  }
  html += `</ol><div class="priority-message" id="priorityMsg-${esc(initiativeId)}"></div>`
  return html
}

/** Render the unreadable files section. */
function unreadableHtml(unreadable: Unreadable[]): string {
  if (unreadable.length === 0) return ''

  return unreadable
    .map((u) => `<div class="unreadable">Cannot read: ${esc(u.file)}</div>`)
    .join('')
}

/** Render the new item form. */
function newItemHtml(initiativeId: string, writable: PanelView['writable']): string {
  const disabled = writable !== true && writable !== 'paused' ? ' disabled' : ''
  return `<div class="new-item">
<h3>New item</h3>
<textarea maxlength="16000" placeholder="Describe the item..."${disabled}></textarea>
<input type="url" maxlength="2048" placeholder="Link (optional)"${disabled}>
<div class="save-row">
<button type="button" data-save data-initiative="${esc(initiativeId)}"${disabled}>Save</button>
<span class="save-message" id="saveMsg-${esc(initiativeId)}"></span>
</div>
</div>`
}

/** Render a single view section. */
function sectionHtml(view: PanelView): string {
  if (!view.ok || !view.initiative) {
    // Unreadable initiative
    return `<section>
<div class="section-header">
<h2>${esc(view.id)}</h2>
<span class="section-state">unreadable</span>
</div>
${unreadableHtml(view.unreadable)}
</section>`
  }

  const { initiative, fronts, noFront, noDemand, backlog, priority, unreadable, writable, priorityWritable } = view

  let html = `<section data-initiative="${esc(view.id)}">
<div class="section-header">
<span class="section-date">${esc(initiative.date)}</span>
<h2>${esc(initiative.title)}</h2>
<span class="section-state">${esc(initiative.state)}</span>
</div>
${writableNote(view)}`

  // Fronts
  for (const f of fronts) {
    html += frontHtml(f, view.id, priorityWritable)
  }

  // No front
  html += noFrontHtml(noFront)

  // No demand
  html += noDemandHtml(noDemand)

  // Backlog
  html += backlogHtml(backlog)

  // Priority
  html += priorityHtml(priority, view.id, priorityWritable, view.priorityStale === true)

  // New item form
  html += newItemHtml(view.id, writable)

  // Unreadable files
  html += unreadableHtml(unreadable)

  html += '</section>'
  return html
}

/** Render all views for state: 'ok'. */
export function viewHtml(answer: PanelOkAnswer): string {
  return answer.views.map(sectionHtml).join('')
}
