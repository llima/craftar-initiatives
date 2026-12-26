// The wide screen's pure functions: which initiative it shows, and its HTML.
// Every text value goes through esc(). No em dash or en dash anywhere.
import { parse } from './grammar'
import {
  LOGO_ICON, REFRESH_ICON, backlogPaneHtml, chip, esc, frontsPaneHtml, headHtml, priorityPaneHtml, unreadableHtml, writableNote,
  type Opened, type PanelView,
} from './panel-view'
import { frontWait, isDelivered, itemWait, look, type Wait } from './waits'

/** The one initiative the opened initiative.md belongs to. The page is given its text, never its path. */
export function pickView(views: PanelView[], documentText: string): string | null {
  const parsed = parse(documentText)
  if (!parsed.ok) return null
  const { keys } = parsed
  const same = views.filter(
    ({ initiative: i }) =>
      i !== undefined && i.title === keys.get('title') && i.date === keys.get('date') && i.run === keys.get('run')
  )
  return same.length === 1 ? same[0].id : null
}

/** What to show: the person's pick while it is there, else the opened file's, else none: another one would be a guess,
 * and what is pressed here writes into the one shown. */
export function chosen(views: PanelView[], picked: string | null, matched: string | null): PanelView | null {
  const byId = (id: string | null) => views.find((v) => v.id === id)
  return byId(picked) ?? byId(matched) ?? null
}

const CLOSE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>'

/** The screen's fixed part: the header, the content, and the drawer over its right side. */
export function screenShellHtml(): string {
  return `<main class="shell">
<header>
${LOGO_ICON}
<h1>Craftar Initiatives</h1>
<button class="icon-btn" type="button" id="readAgain" title="Read again" aria-label="Read again">${REFRESH_ICON}</button>
</header>
<div class="stage">
<div class="content" id="content"></div>
<aside class="drawer" id="drawer" aria-label="Item" tabindex="-1" hidden>
<button class="icon-btn" type="button" id="drawerClose" title="Close" aria-label="Close">${CLOSE_ICON}</button>
<div id="drawerHead"></div>
<p class="note" id="drawerNote" role="status" hidden></p>
<div class="md" id="drawerText"></div>
</aside>
</div>
</main>`
}

/** The select of the initiatives, only when there is a choice. */
function pickHtml(view: PanelView | null, all: PanelView[]): string {
  if (view && all.length < 2) return ''
  const options = (view ? '' : '<option value="" selected disabled>Choose one</option>') + all
    .map((v) => `<option value="${esc(v.id)}"${v.id === view?.id ? ' selected' : ''}>${esc(v.initiative?.title ?? v.id)}</option>`)
    .join('')
  return `<label class="pick"><span>Initiative</span><select id="pick" data-key="pick">${options}</select></label>`
}

/** Where the opened file stands: not here yet, not given by Orca, or its text. */
export type FileText = { state: 'waiting' } | { state: 'refused' } | { state: 'read'; text: string }

/** With no initiative to show: why, and the list to pick from. */
export function noneChosenHtml(all: PanelView[], file: FileText): string {
  if (file.state === 'waiting') return '<p class="muted">Reading.</p>'
  const why = file.state === 'refused'
    ? 'Orca did not give the text of this file.'
    : 'Could not tell which initiative of the workspace in focus this file is.'
  return `<section><p class="muted">${why} Choose one to see it.</p>${pickHtml(null, all)}</section>`
}

/** One initiative, whole: its fronts as a board, its priority and backlog beside it. */
export function screenHtml(view: PanelView, all: PanelView[], opened: Opened): string {
  const pick = pickHtml(view, all)
  if (!view.ok || !view.initiative) {
    return `<section>${pick}<div class="ih"><div class="it"><h2>${esc(view.id)}</h2>${chip('unreadable')}</div></div>${unreadableHtml(view.unreadable)}</section>`
  }
  return `<section data-initiative="${esc(view.id)}">${pick}${headHtml(view, true)}${writableNote(view)}<div class="cols"><div class="pane fronts board">${frontsPaneHtml(view, opened, true)}${unreadableHtml(view.unreadable)}</div><div class="side"><div class="pane priority"><h3 class="sec">Priority</h3>${priorityPaneHtml(view, true)}</div><div class="pane backlog">${backlogPaneHtml(view, opened, true)}</div></div></div></section>`
}

type Fact = [string, string | undefined]
type Head = { title: string; state: string; wait?: Wait | null; facts: Fact[] }

const waitFact = (wait: Wait | null): Fact => ['Waits', wait ? wait.who + wait.since : undefined]
const deliveredFact = (item: { state: string; delivered?: string }): Fact => ['Delivered', isDelivered(item) ? item.delivered : undefined]

/** What an answer of `ini.read` says of an item, or null when it no longer holds it. */
function headOf(view: PanelView, ref: string): Head | null {
  const i = view.initiative
  if (!i) return null
  if (ref === 'initiative') {
    return { title: i.title, state: i.state, facts: [['Date', i.date], ['Run', i.run]] }
  }
  const at = ref.indexOf('/')
  const folder = ref.slice(0, at)
  const id = ref.slice(at + 1)
  const demands = [...view.fronts.flatMap((f) => f.demands), ...view.noFront]

  if (folder === 'fronts') {
    const f = view.fronts.find((x) => x.front.id === id)?.front
    if (!f) return null
    const wait = frontWait(view.fronts, f)
    return { ...f, wait, facts: [['Agent', f.agent], ...f.work.map((w): Fact => ['Work', w]), waitFact(wait)] }
  }
  if (folder === 'demands') {
    const d = demands.find((x) => x.demand.id === id)?.demand
    if (!d) return null
    const front = view.fronts.find((x) => x.front.id === d.front)?.front.title ?? d.front
    const wait = itemWait(view.fronts, d, d.front)
    return { ...d, wait, facts: [['Front', front], waitFact(wait), deliveredFact(d), ['Proof', d.proof], ['From', d.from], ['Link', d.link], ['Created', d.created]] }
  }
  if (folder === 'plans') {
    const p = [...demands.flatMap((d) => d.plans), ...view.noDemand].find((x) => x.id === id)
    if (!p) return null
    const demand = demands.find((d) => d.demand.id === p.demand)?.demand
    const wait = itemWait(view.fronts, p, demand?.front)
    return { ...p, wait, facts: [['Demand', demand?.title ?? p.demand], waitFact(wait), deliveredFact(p), ['Proof', p.proof]] }
  }
  const b = view.backlog.find((x) => x.id === id)
  return b ? { title: b.label, state: b.state, facts: [['Link', b.link], ['Created', b.created]] } : null
}

/** The drawer's head: the item's title, state and what else its file says; null when it is not there. */
export function drawerHead(view: PanelView, ref: string): string | null {
  const head = headOf(view, ref)
  if (!head) return null
  const facts = head.facts
    .filter((f): f is [string, string] => Boolean(f[1]))
    .map(([name, value]) => `<dt>${name}</dt><dd>${esc(value)}</dd>`)
    .join('')
  const seen = look(head.state, head.wait ?? null)
  return `<h2>${esc(head.title)}</h2>${chip(seen.word, seen.mark)}${facts ? `<dl>${facts}</dl>` : ''}`
}
