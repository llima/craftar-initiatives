// The Markdown of an item's text in the screen's drawer: a small parser of the part of GitHub's Markdown that agents
// write (paragraphs, bold, italic, code, fences, lists, tables, headings, quotes, rules), then elements built one by one,
// every text set as a text node. No markup of the message is ever read as markup: `<b>` stays the text `<b>`. A link is
// its text and its address beside it, not a link; an image is its alt text. Broken Markdown falls back to its text.
// Copied from Craftar Graph's src/canvas/markdown.ts (llima/craftar-graph 3dbba9a), our own file, not ported from
// Swarm Graph, with the fixes of its 1.1.2 (8a36b50) for texts that could hold the page up. The two draw a few texts
// differently, on purpose: a heading whose text is only `#`, one with a line separator in it, and other kinds of space
// around a table separator's cells (HEADING, headingText, isDelim). A fix here is a fix there.

type Inline =
  | { t: 'text'; text: string }
  | { t: 'br' }
  | { t: 'strong' | 'em' | 'del'; kids: Inline[] }
  | { t: 'code'; text: string }
  | { t: 'link'; kids: Inline[]; url: string }
  | { t: 'image'; alt: string }
type Align = 'left' | 'center' | 'right' | null
type Block =
  | { t: 'p'; kids: Inline[] }
  | { t: 'h'; level: number; kids: Inline[] }
  | { t: 'pre'; text: string }
  | { t: 'list'; ordered: boolean; start: number; items: Block[][] }
  | { t: 'quote'; kids: Block[] }
  | { t: 'table'; align: Align[]; head: Inline[][]; rows: Inline[][][] }
  | { t: 'hr' }

const FENCE = /^( {0,3})(`{3,}|~{3,}(?!~))[^`]*$/
const HR = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/
const HEADING = /^ {0,3}(#{1,6})(?:[ \t]+(.*))?$/s
const QUOTE = /^ {0,3}> ?(.*)$/
const ITEM = /^( *)([-*+]|(\d{1,9})[.)])(?:[ \t]+(.*)|$)/
const DELIM_CELL = /^:?-+:?$/

/** Whether a line is what separates a table's head from its rows. Cell by cell: one pattern for it is slow on spaces. */
function isDelim(l: string): boolean {
  let s = l.trim()
  if (s.startsWith('|')) s = s.slice(1)
  if (s.endsWith('|')) s = s.slice(0, -1)
  return s.split('|').every((c) => DELIM_CELL.test(c.trim()))
}

/** A heading's text without the marks that may close it. By hand: a pattern for it is slow on a long run of spaces. */
function headingText(s: string): string {
  const back = (from: number, ch: string) => { while (from > 0 && ch.includes(s[from - 1])) from--; return from }
  const end = back(s.length, ' \t')
  const marks = back(end, '#')
  return marks < end && (marks === 0 || ' \t'.includes(s[marks - 1])) ? s.slice(0, back(marks, ' \t')) : s.slice(0, end)
}

const blank = (l: string) => l.trim() === ''
/** How deep blocks and marks may nest, and how many characters the search for closing marks may read in one message:
 * past either, the rest is drawn as plain text, so that no message, however built, holds the Canvas up or loses a word. */
const DEPTH = 24
const SCAN = 400_000
let budget = SCAN
/** How many table cells one text may have: one wide row widens every other, and past this a table is drawn as typed. */
const CELLS = 10_000
let cellsLeft = CELLS
const spend = (n: number) => (budget -= n) > 0
const indent = (l: string) => l.length - l.trimStart().length
const isTable = (l: string, next: string | undefined) => l.includes('|') && next !== undefined && isDelim(next) && (next.includes('|') || l.trim().includes('|'))
/** A numbered line breaks into a paragraph only at 1, as on GitHub: "2024. was a year" stays text. */
const interrupts = (l: string, next: string | undefined) => starts(l, next) && !/^ *(?!1[.)])\d{1,9}[.)]/.test(l)
const starts = (l: string, next: string | undefined) => FENCE.test(l) || HR.test(l) || HEADING.test(l) || QUOTE.test(l) || ITEM.test(l) || isTable(l, next)

/** The blocks of some lines. */
function blocks(lines: string[], depth = 0): Block[] {
  const out: Block[] = []
  if (depth > DEPTH) return [{ t: 'pre', text: lines.join('\n') }]
  let i = 0
  while (i < lines.length) {
    const l = lines[i]
    if (blank(l)) { i++; continue }
    const fence = l.match(FENCE)
    if (fence) {
      const [, pad, mark] = fence, body: string[] = []
      const close = new RegExp(`^ {0,3}${mark[0] === '`' ? '`' : '~'}{${mark.length},}[ \\t]*$`)
      for (i++; i < lines.length && !close.test(lines[i]); i++) body.push(lines[i].slice(Math.min(pad.length, indent(lines[i]))))
      i++ // past the closing fence, or the end when there is none
      out.push({ t: 'pre', text: body.join('\n') })
      continue
    }
    if (HR.test(l)) { out.push({ t: 'hr' }); i++; continue }
    const h = l.match(HEADING)
    if (h) { out.push({ t: 'h', level: h[1].length, kids: inline(headingText(h[2] ?? '')) }); i++; continue }
    if (QUOTE.test(l)) {
      const body: string[] = []
      for (; i < lines.length && !blank(lines[i]); i++) {
        const q = lines[i].match(QUOTE)
        if (!q && starts(lines[i], lines[i + 1])) break
        body.push(q ? q[1] : lines[i])
      }
      out.push({ t: 'quote', kids: blocks(body, depth + 1) })
      continue
    }
    if (ITEM.test(l)) { i = list(lines, i, out, depth); continue }
    if (isTable(l, lines[i + 1])) { i = table(lines, i, out); continue }
    const para: string[] = []
    for (; i < lines.length && !blank(lines[i]) && (para.length === 0 || !interrupts(lines[i], lines[i + 1])); i++) para.push(lines[i].trim())
    out.push({ t: 'p', kids: inline(para.join('\n')) })
  }
  return out
}

/** A list from line `i`: an item is its marker's line and what is indented below it, or follows it without a gap. */
function list(lines: string[], i: number, out: Block[], depth: number): number {
  const first = lines[i].match(ITEM)!
  const base = first[1].length, ordered = first[3] !== undefined
  const items: Block[][] = []
  const sibling = (l: string | undefined) => {
    const m = l === undefined ? null : l.match(ITEM)
    return m !== null && m[1].length < base + 2 && (m[3] !== undefined) === ordered && !HR.test(l!)
  }
  while (i < lines.length && sibling(lines[i])) {
    const m = lines[i].match(ITEM)!
    const col = m[1].length + m[2].length + 1
    const body = [m[4] ?? '']
    for (i++; i < lines.length; i++) {
      const l = lines[i]
      if (blank(l)) {
        let j = i
        while (j < lines.length && blank(lines[j])) j++
        if (j < lines.length && indent(lines[j]) > base && !sibling(lines[j])) { body.push(...lines.slice(i, j).map(() => '')); i = j - 1; continue }
        break
      }
      if (sibling(l) || (ITEM.test(l) && indent(l) < base)) break
      if (indent(l) > base) { body.push(l.slice(Math.min(indent(l), col))); continue }
      if (starts(l, lines[i + 1])) break
      body.push(l.trim()) // a line that goes on without its indent
    }
    items.push(blocks(body, depth + 1))
    let j = i
    while (j < lines.length && blank(lines[j])) j++
    if (j > i && sibling(lines[j])) i = j
  }
  out.push({ t: 'list', ordered, start: ordered ? Number(first[3]) : 1, items })
  return i
}

/** The cells of a row: split at `|`, but not at `\|` nor inside code. */
function cells(row: string): string[] {
  let s = row.trim()
  if (s.startsWith('|')) s = s.slice(1)
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1)
  const out: string[] = []
  let cur = '', ticks = 0
  for (let k = 0; k < s.length; k++) {
    const c = s[k]
    if (c === '\\' && s[k + 1] === '|') { cur += '|'; k++; continue }
    if (c === '`') { let n = 1; while (s[k + n] === '`') n++; ticks = ticks === 0 ? n : ticks === n ? 0 : ticks; cur += '`'.repeat(n); k += n - 1; continue }
    if (c === '|' && ticks === 0) { out.push(cur.trim()); cur = ''; continue }
    cur += c
  }
  out.push(cur.trim())
  return out
}

/** A table from line `i`. A row with fewer cells is filled with empty ones, and one with more widens the table. */
function table(lines: string[], i: number, out: Block[]): number {
  const from = i
  const head = cells(lines[i])
  const align: Align[] = cells(lines[i + 1]).map((d) => (d.startsWith(':') && d.endsWith(':') ? 'center' : d.endsWith(':') ? 'right' : d.startsWith(':') ? 'left' : null))
  const rows: string[][] = []
  for (i += 2; i < lines.length && !blank(lines[i]) && lines[i].includes('|'); i++) rows.push(cells(lines[i]))
  const width = rows.reduce((w, r) => Math.max(w, r.length), head.length)
  cellsLeft -= width * (rows.length + 1)
  if (cellsLeft < 0) {
    out.push({ t: 'pre', text: lines.slice(from, i).join('\n') })
    return i
  }
  const fill = (r: string[]) => [...r, ...Array<string>(width - r.length).fill('')].map(inline)
  out.push({ t: 'table', align: Array.from({ length: width }, (_, k) => align[k] ?? null), head: fill(head), rows: rows.map(fill) })
  return i
}

const PUNCT = /[!-/:-@[-`{-~]/
const space = (c: string | undefined) => c === undefined || /\s/.test(c)
const word = (c: string | undefined) => c !== undefined && /[\p{L}\p{N}]/u.test(c)

/** Where a run of exactly `n` backticks starts, from `k`. */
function ticksAt(s: string, k: number, n: number): number {
  while (k < s.length) {
    const j = s.indexOf('`', k)
    if (j < 0 || !spend(j - k + 1)) return -1
    let m = 1
    while (s[j + m] === '`') m++
    if (m === n) return j
    k = j + m
  }
  return -1
}

/** Where the run of backticks that closes one of `n` starts, from `k`, and its length: the first of `n`, else the first
 * of the longest shorter length. One pass finds it, but the budget pays one pass for each length tried, `n` and down, as
 * if each were read: what a long message draws as marks hangs on what is left of it. */
function ticksUpTo(s: string, k: number, n: number): [number, number] | null {
  let best: [number, number] | null = null
  let read = 0, toBest = 0
  while (k < s.length) {
    const j = s.indexOf('`', k)
    if (j < 0) break
    read += j - k + 1
    if (!spend(j - k + 1)) return null
    let m = 1
    while (s[j + m] === '`') m++
    if (m === n) return [j, m]
    if (m < n && m > (best?.[1] ?? 0)) { best = [j, m]; toBest = read }
    k = j + m
  }
  return spend(best ? (n - best[1] - 1) * (read + 1) + 1 + toBest : (n - 1) * (read + 1)) ? best : null
}

/** Where the mark `run` that closes one opened before `from` stands, or -1: not after a space, and `_` not in a word. */
function closing(s: string, from: number, ch: string, n: number): number {
  for (let k = from; k < s.length; k++) {
    if (!spend(1)) return -1
    if (s[k] === '\\') { k++; continue }
    if (s[k] === '`') {
      let m = 1
      while (s[k + m] === '`') m++
      const e = ticksUpTo(s, k + m, m)
      k = (e ? e[0] + e[1] : k + m) - 1
      continue
    }
    if (s[k] !== ch) continue
    let r = 1
    while (s[k + r] === ch) r++
    const at = n === 1 ? (r === 1 ? k : -1) : r >= n ? k + r - n : -1
    if (at >= 0 && at > from && !space(s[at - 1]) && !(ch === '_' && word(s[at + n]))) return at
    k += r - 1
  }
  return -1
}

/** The end of a bracket or parenthesis opened at `k`, counting the ones inside. */
function matching(s: string, k: number, open: string, close: string): number {
  for (let depth = 0; k < s.length; k++) {
    if (!spend(1)) return -1
    if (s[k] === '\\') { k++; continue }
    if (s[k] === open) depth++
    else if (s[k] === close && --depth === 0) return k
  }
  return -1
}

/** The marks inside one block of text. */
function inline(s: string, depth = 0): Inline[] {
  const out: Inline[] = []
  if (depth > DEPTH) return [{ t: 'text', text: s }]
  let buf = ''
  const text = () => { if (buf) out.push({ t: 'text', text: buf }); buf = '' }
  const push = (x: Inline) => { text(); out.push(x) }
  for (let i = 0; i < s.length; ) {
    const c = s[i]
    if (c === '\\' && PUNCT.test(s[i + 1] ?? '')) { buf += s[i + 1]; i += 2; continue }
    if (c === '\n') { push({ t: 'br' }); i++; continue }
    if (c === '`') {
      let n = 1
      while (s[i + n] === '`') n++
      const e = ticksAt(s, i + n, n)
      if (e < 0) { buf += '`'.repeat(n); i += n; continue }
      let code = s.slice(i + n, e).replace(/\n/g, ' ')
      if (code.length > 1 && code.startsWith(' ') && code.endsWith(' ') && code.trim()) code = code.slice(1, -1)
      push({ t: 'code', text: code })
      i = e + n
      continue
    }
    if (c === '<') {
      const auto = s.slice(i).match(/^<((?:https?|mailto):[^\s<>]+)>/)
      if (auto) { push({ t: 'link', kids: [], url: auto[1] }); i += auto[0].length; continue }
    }
    if (c === '[' || (c === '!' && s[i + 1] === '[')) {
      const at = c === '!' ? i + 1 : i
      const end = matching(s, at, '[', ']')
      const close = end >= 0 && s[end + 1] === '(' ? matching(s, end + 1, '(', ')') : -1
      // An address is one word, or <one in brackets>, with an optional "title": else it is no link, and stays text.
      const target = close >= 0 ? s.slice(end + 2, close).trim().match(/^(?:<([^<>\n]*)>|(\S*))(?:\s+(?:"[^"]*"|'[^']*'|\([^()]*\)))?$/) : null
      if (target) {
        const label = s.slice(at + 1, end)
        const url = target[1] ?? target[2]
        push(c === '!' ? { t: 'image', alt: label } : { t: 'link', kids: inline(label, depth + 1), url })
        i = close + 1
        continue
      }
    }
    if (c === '*' || c === '_' || (c === '~' && s[i + 1] === '~')) {
      let r = 1
      while (s[i + r] === c) r++
      const opens = !space(s[i + r]) && !(c === '_' && word(s[i - 1]))
      const tries: [number, Inline['t']][] = c === '~' ? [[2, 'del']] : r >= 3 ? [[3, 'strong'], [2, 'strong'], [1, 'em']] : r === 2 ? [[2, 'strong'], [1, 'em']] : [[1, 'em']]
      let done = false
      for (const [n, t] of opens ? tries : []) {
        const e = closing(s, i + n, c, n)
        if (e < 0) continue
        const kids = inline(s.slice(i + n, e), depth + 1)
        push(n === 3 ? { t: 'strong', kids: [{ t: 'em', kids }] } : { t: t as 'strong', kids })
        i = e + n
        done = true
        break
      }
      if (!done) { buf += c.repeat(r); i += r }
      continue
    }
    buf += c
    i++
  }
  text()
  return out
}

type Doc = Pick<Document, 'createElement' | 'createTextNode'>

function drawInline(into: HTMLElement, kids: Inline[], doc: Doc): void {
  for (const x of kids) {
    if (x.t === 'text') into.appendChild(doc.createTextNode(x.text))
    else if (x.t === 'br') into.appendChild(doc.createElement('br'))
    else if (x.t === 'code') into.appendChild(doc.createElement('code')).textContent = x.text
    else if (x.t === 'image') { if (x.alt) part(into, 'span', 'mdi', doc).textContent = x.alt }
    else if (x.t === 'link') {
      if (x.kids.length) {
        drawInline(part(into, 'span', 'mdl', doc), x.kids, doc)
        into.appendChild(doc.createTextNode(' '))
      }
      part(into, 'span', 'mdu', doc).textContent = x.url
    } else drawInline(into.appendChild(doc.createElement(x.t)), x.kids, doc)
  }
}

function part(into: HTMLElement, tag: string, cls: string, doc: Doc): HTMLElement {
  const el = into.appendChild(doc.createElement(tag))
  el.className = cls
  return el
}

function drawBlocks(into: HTMLElement, list: Block[], doc: Doc, tight = false): void {
  for (const b of list) {
    if (b.t === 'p') { if (tight) drawInline(into, b.kids, doc); else drawInline(into.appendChild(doc.createElement('p')), b.kids, doc) }
    else if (b.t === 'h') drawInline(into.appendChild(doc.createElement(`h${b.level}`)), b.kids, doc)
    else if (b.t === 'hr') into.appendChild(doc.createElement('hr'))
    else if (b.t === 'pre') into.appendChild(doc.createElement('pre')).appendChild(doc.createElement('code')).textContent = b.text
    else if (b.t === 'quote') drawBlocks(into.appendChild(doc.createElement('blockquote')), b.kids, doc)
    else if (b.t === 'list') {
      const el = into.appendChild(doc.createElement(b.ordered ? 'ol' : 'ul'))
      if (b.ordered && b.start !== 1) el.setAttribute('start', String(b.start))
      for (const item of b.items) {
        const li = el.appendChild(doc.createElement('li'))
        // An item of one paragraph and what is nested in it stays on its line, as a tight list does.
        const one = item.filter((x) => x.t === 'p').length <= 1
        drawBlocks(li, item, doc, one)
      }
    } else {
      const table = part(into, 'div', 'mdt', doc).appendChild(doc.createElement('table'))
      const row = (parent: HTMLElement, cellsOf: Inline[][], tag: string) => {
        const tr = parent.appendChild(doc.createElement('tr'))
        cellsOf.forEach((c, k) => {
          const cell = tr.appendChild(doc.createElement(tag))
          if (b.align[k]) cell.style.textAlign = b.align[k]!
          drawInline(cell, c, doc)
        })
      }
      row(table.appendChild(doc.createElement('thead')), b.head, 'th')
      const body = table.appendChild(doc.createElement('tbody'))
      for (const r of b.rows) row(body, r, 'td')
    }
  }
}

/** Draws `text` as Markdown at the end of `into`. */
export function drawMarkdown(into: HTMLElement, text: string, doc: Doc = document): void {
  budget = SCAN
  cellsLeft = CELLS
  drawBlocks(into, blocks(text.replace(/\r\n?/g, '\n').replace(/^\t+/gm, (t) => '    '.repeat(t.length)).split('\n')), doc)
}
