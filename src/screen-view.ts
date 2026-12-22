// The wide screen's pure functions: which initiative it shows, and its HTML.
// Every text value goes through esc(). No em dash or en dash anywhere.
import { parse } from './grammar'
import type { PanelView } from './panel-view'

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
