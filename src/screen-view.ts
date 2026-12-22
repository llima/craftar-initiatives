// The wide screen's pure functions: which initiative it shows, and its HTML.
// Every text value goes through esc(). No em dash or en dash anywhere.
import { parse } from './grammar'
import {
  LOGO_ICON, REFRESH_ICON, backlogPaneHtml, chip, esc, frontsPaneHtml, headHtml, priorityPaneHtml, unreadableHtml, writableNote,
  type Opened, type PanelView,
} from './panel-view'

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

/** What to show: the person's pick while it is there, else the opened file's, else the first. */
export function chosen(views: PanelView[], picked: string | null, matched: string | null): PanelView | null {
  const byId = (id: string | null) => views.find((v) => v.id === id)
  return byId(picked) ?? byId(matched) ?? views[0] ?? null
}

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
<aside class="drawer" id="drawer" aria-label="Item" tabindex="-1" hidden></aside>
</div>
</main>`
}

/** The select of the initiatives, only when there is a choice. */
function pickHtml(view: PanelView, all: PanelView[]): string {
  if (all.length < 2) return ''
  const options = all
    .map((v) => `<option value="${esc(v.id)}"${v.id === view.id ? ' selected' : ''}>${esc(v.initiative?.title ?? v.id)}</option>`)
    .join('')
  return `<label class="pick"><span>Initiative</span><select id="pick" data-key="pick">${options}</select></label>`
}

/** One initiative, whole: its fronts as a board, its priority and backlog beside it. */
export function screenHtml(view: PanelView, all: PanelView[], opened: Opened): string {
  const pick = pickHtml(view, all)
  if (!view.ok || !view.initiative) {
    return `<section>${pick}<div class="ih"><div class="it"><h2>${esc(view.id)}</h2>${chip('unreadable')}</div></div>${unreadableHtml(view.unreadable)}</section>`
  }
  return `<section data-initiative="${esc(view.id)}">${pick}${headHtml(view, true)}${writableNote(view)}<div class="cols"><div class="pane fronts board">${frontsPaneHtml(view, opened, true)}${unreadableHtml(view.unreadable)}</div><div class="side"><div class="pane priority"><h3 class="sec">Priority</h3>${priorityPaneHtml(view, true)}</div><div class="pane backlog">${backlogPaneHtml(view, opened, true)}</div></div></div></section>`
}
