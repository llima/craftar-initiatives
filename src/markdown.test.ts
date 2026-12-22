import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { drawMarkdown } from './markdown'

// A document that keeps what is built, and writes it back as markup only to compare: text is escaped here.
type Node = { tag?: string; text?: string; kids: Node[]; attrs: Record<string, string>; className: string; style: Record<string, string> }
const fake = {
  createElement: (tag: string): Node => {
    const n: Node = { tag, kids: [], attrs: {}, className: '', style: {} }
    Object.defineProperty(n, 'textContent', { set: (v: string) => { n.kids = [{ text: v, kids: [], attrs: {}, className: '', style: {} }] } })
    return Object.assign(n, {
      appendChild: (k: Node) => { n.kids.push(k); return k },
      setAttribute: (k: string, v: string) => { n.attrs[k] = v },
    })
  },
  createTextNode: (text: string): Node => ({ text, kids: [], attrs: {}, className: '', style: {} }),
}
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const out = (n: Node): string => {
  if (n.text !== undefined) return esc(n.text)
  const attrs = [n.className && ` class="${n.className}"`, ...Object.entries(n.attrs).map(([k, v]) => ` ${k}="${v}"`), n.style.textAlign ? ` align="${n.style.textAlign}"` : ''].join('')
  return n.tag === 'br' || n.tag === 'hr' ? `<${n.tag}>` : `<${n.tag}${attrs}>${n.kids.map(out).join('')}</${n.tag}>`
}
const md = (text: string): string => {
  const root = fake.createElement('div')
  drawMarkdown(root as never, text, fake as never)
  return root.kids.map(out).join('')
}
const words = (s: string): string[] => s.match(/[A-Za-z0-9]+/g) ?? []
const plain = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')

test('paragraphs and line breaks', () => {
  assert.equal(md('one\ntwo\n\nthree'), '<p>one<br>two</p><p>three</p>')
})

test('bold, italic, inline code and strike', () => {
  assert.equal(md('**acme** and *cart*, __door__ _fence_ `npm test` ~~old~~'), '<p><strong>acme</strong> and <em>cart</em>, <strong>door</strong> <em>fence</em> <code>npm test</code> <del>old</del></p>')
  assert.equal(md('***both*** and *a **b** c*'), '<p><strong><em>both</em></strong> and <em>a <strong>b</strong> c</em></p>')
  assert.equal(md('snake_case_name, 2 * 3 * 4, a ** b'), '<p>snake_case_name, 2 * 3 * 4, a ** b</p>')
  assert.equal(md('``code with ` tick`` and \\*not em\\*'), '<p><code>code with ` tick</code> and *not em*</p>')
})

test('a fenced block keeps its text as it is, also with markup and stars in it', () => {
  assert.equal(md('Run:\n```bash\nnpm test -- **x**\n  <b>kept</b>\n```\nDone'), '<p>Run:</p><pre><code>npm test -- **x**\n  &lt;b&gt;kept&lt;/b&gt;</code></pre><p>Done</p>')
  assert.equal(md('~~~\na\n~~~'), '<pre><code>a</code></pre>')
})

test('lists, nested, and numbered from where they start', () => {
  assert.equal(md('- one\n- two\n  - deep\n  - deeper **b**\n- three'), '<ul><li>one</li><li>two<ul><li>deep</li><li>deeper <strong>b</strong></li></ul></li><li>three</li></ul>')
  assert.equal(md('3. c\n4. d\n   1. inner'), '<ol start="3"><li>c</li><li>d<ol><li>inner</li></ol></li></ol>')
  assert.equal(md('* a\nlazy line\n\n* b'), '<ul><li>a<br>lazy line</li><li>b</li></ul>')
})

test('a table with a header row, its alignment, and cells with marks', () => {
  assert.equal(md('| Name | State | N |\n|:-----|:-----:|--:|\n| **acme** | `done` | 3 |\n| cart | working | 12 |'),
    '<div class="mdt"><table><thead><tr><th align="left">Name</th><th align="center">State</th><th align="right">N</th></tr></thead><tbody><tr><td align="left"><strong>acme</strong></td><td align="center"><code>done</code></td><td align="right">3</td></tr><tr><td align="left">cart</td><td align="center">working</td><td align="right">12</td></tr></tbody></table></div>')
  assert.equal(md('a | b\n--|--\nx \\| y | `p|q`'), '<div class="mdt"><table><thead><tr><th>a</th><th>b</th></tr></thead><tbody><tr><td>x | y</td><td><code>p|q</code></td></tr></tbody></table></div>')
})

test('headings, quotes and rules', () => {
  assert.equal(md('# #\n\n## b#\n\n# c  ##  \n\n# d # e'), '<h1></h1><h2>b#</h2><h1>c</h1><h1>d # e</h1>')
  assert.equal(md('# Top\n### Mid ###\n> said **this**\n> and that\n\n---\nend'), '<h1>Top</h1><h3>Mid</h3><blockquote><p>said <strong>this</strong><br>and that</p></blockquote><hr><p>end</p>')
})

test('a link is its text with its address beside it, never a link; an image is its alt text', () => {
  assert.equal(md('see [the docs](https://acme.example/docs "title") and <https://acme.example>'), '<p>see <span class="mdl">the docs</span> <span class="mdu">https://acme.example/docs</span> and <span class="mdu">https://acme.example</span></p>')
  assert.equal(md('[run me](javascript:alert(1))'), '<p><span class="mdl">run me</span> <span class="mdu">javascript:alert(1)</span></p>')
  assert.equal(md('![a door, red](https://acme.example/d.png)'), '<p><span class="mdi">a door, red</span></p>')
})

test('raw HTML and a script are shown as text', () => {
  assert.equal(md('<b>bold?</b> <script>alert(1)</script>\n<img src=x onerror=alert(1)>'), '<p>&lt;b&gt;bold?&lt;/b&gt; &lt;script&gt;alert(1)&lt;/script&gt;<br>&lt;img src=x onerror=alert(1)&gt;</p>')
  const src = readFileSync(join(import.meta.dirname, 'markdown.ts'), 'utf8')
  for (const sink of ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'href', "'a'", 'createRange', 'DOMParser']) assert.ok(!src.includes(sink), sink)
})

test('broken Markdown keeps every word: an unclosed fence, a short row, a stray mark', () => {
  assert.equal(md('before\n```\nnever closed\nstill code'), '<p>before</p><pre><code>never closed\nstill code</code></pre>')
  assert.equal(md('| a | b | c |\n|---|---|---|\n| one |\n| x | y | z | extra |'),
    '<div class="mdt"><table><thead><tr><th>a</th><th>b</th><th>c</th><th></th></tr></thead><tbody><tr><td>one</td><td></td><td></td><td></td></tr><tr><td>x</td><td>y</td><td>z</td><td>extra</td></tr></tbody></table></div>')
  for (const text of ['**open bold and `open code', '[half link](no end', '- a\n   - b\n - c\n    1) d', '> q\n```\nx', '| a |\n|--|\n|', '# \n##', '* * *\n***b**', '_a *b_ c*', 'a\\']) {
    const got = plain(md(text))
    // A list's numbers are its items' numbers, drawn by the list itself.
    for (const w of words(text.replace(/^\s*\d+[.)]\s/gm, ''))) assert.ok(words(got).includes(w), `${JSON.stringify(text)}: ${w} in ${got}`)
  }
})

test('a table of 40 columns and a word of 500 letters are kept whole', () => {
  const head = Array.from({ length: 40 }, (_, i) => `c${i}`)
  const html = md(`| ${head.join(' | ')} |\n|${'---|'.repeat(40)}\n| ${head.map((c) => c + 'v').join(' | ')} |`)
  assert.equal(html.match(/<th>/g)!.length, 40)
  assert.equal(html.match(/<td>/g)!.length, 40)
  const word = 'acme'.repeat(125)
  assert.equal(md(word), `<p>${word}</p>`)
})

test('an address with a space is no link, and keeps its words; one in brackets or with a title is', () => {
  assert.equal(md('[note](see the other file) and [x](a b c) end'), '<p>[note](see the other file) and [x](a b c) end</p>')
  assert.equal(md('[a](<u v>) [b](u "t")'), '<p><span class="mdl">a</span> <span class="mdu">u v</span> <span class="mdl">b</span> <span class="mdu">u</span></p>')
})

test('a numbered line breaks into a paragraph only at 1', () => {
  assert.equal(md('In\n2024. was a year'), '<p>In<br>2024. was a year</p>')
  assert.equal(md('Steps:\n1. one'), '<p>Steps:</p><ol><li>one</li></ol>')
})

test('what separates a table\'s head', () => {
  const table = (line: string) => md(`a|b\n${line}`).includes('<table')
  for (const line of ['-|-', '|-|-|', ' | :-- | --: | ', ':-:|-', '\t|--|--', '|-|', '-|-|-']) assert.ok(table(line), line)
  for (const line of ['|', '||', '|-||-|', '- -|-', '::-|-', '-|x', 'a|-', '||-|-|', '-|']) assert.equal(table(line), line === '-|', line)
})

test('a run of backticks no other run closes is tried shorter, and a line of tildes with a backtick is no fence', () => {
  assert.equal(md('*a ``` b* `` c*'), '<p><em>a ``` b* `` c</em></p>')
  assert.equal(md('*a ``` b* ` c `` d*'), '<p><em>a ``` b* ` c `` d</em></p>')
  assert.equal(md('*a `` b* ``` c*'), '<p><em>a `` b</em> ``` c*</p>')
  assert.equal(md('~~~~ `x`\n\n~~~~ x\n~~~\n~~~~'), '<p>~~~~ <code>x</code></p><pre><code>~~~</code></pre>')
})

test('a long message spends its search for closing marks as before, so the same marks are drawn', () => {
  const tags = (text: string, tag: string) => md(text).split(`<${tag}>`).length - 1
  const spans = '*a `x` '.repeat(315) + '**done**'
  assert.deepEqual([tags(spans, 'code'), tags(spans, 'strong')], [315, 1])
  assert.equal(tags('*a '.repeat(293) + '``` ' + 'b ` c '.repeat(51) + '**done**', 'strong'), 0)
  assert.equal(tags('```y``` ~~c ``` '.repeat(350) + '`````z````` '.repeat(150), 'code'), 675)
})

test('past 10,000 cells in one text a table is drawn as it was typed', () => {
  const rows = (n: number) => `|${'c|'.repeat(10)}\n|${'-|'.repeat(10)}\n` + `|${'x|'.repeat(10)}\n`.repeat(n - 1)
  assert.equal(md(rows(1000)).match(/<t[hd]>/g)!.length, 10_000)
  assert.equal(md(rows(1001)), `<pre><code>${rows(1001).trimEnd()}</code></pre>`)
  // One wide row widens every other: few characters, many cells.
  const wide = `|a|\n|-|\n|${'x|'.repeat(300)}\n${'|y|\n'.repeat(300)}`
  assert.equal(md(`${wide}\nafter`), `<pre><code>${wide.trimEnd()}</code></pre><p>after</p>`)
  // The limit is the text's, not each table's, and the next text starts over.
  const two = md(`${rows(600)}\n${rows(600)}`)
  assert.equal(two.match(/<table>/g)!.length, 1)
  assert.equal(two.match(/<pre>/g)!.length, 1)
  assert.equal(md(`${rows(1001)}\n|a|\n|-|`), `<pre><code>${rows(1001).trimEnd()}</code></pre><pre><code>|a|\n|-|</code></pre>`)
  assert.ok(md(rows(600)).startsWith('<div class="mdt"><table>'))
})

test('a table of very many rows is drawn as it was typed, and the rest of the text is not', () => {
  const long = `|a|\n|-|\n${'|\n'.repeat(130_000)}`
  assert.equal(md(`${long}\n**after**`), `<pre><code>${long.trimEnd()}</code></pre><p><strong>after</strong></p>`)
})

for (const [name, text] of [
  ['tildes before a backtick', '~'.repeat(200_000) + '`a'],
  ['backticks inside an open mark', '*a ' + '`'.repeat(200_000)],
  ['backticks and letters inside an open mark', '*a ' + '`'.repeat(200_000) + 'b'.repeat(200_000)],
  ['backticks after many open marks', '*a '.repeat(100) + '`'.repeat(200_000)],
]) {
  test(`a long run draws in time and keeps its words: ${name}`, () => {
    const start = performance.now()
    const got = md(text)
    const took = Math.round(performance.now() - start)
    assert.ok(took < 2000, `${took} ms`)
    for (const w of new Set(words(text))) assert.ok(got.includes(w), w)
  })
}

test('a message built to be slow or deep draws in time, keeps its words, and never throws', () => {
  for (const [name, text] of [['heading spaces', '# a' + ' '.repeat(60_000) + 'b'], ['heading line separators', '# ' + ' '.repeat(60_000) + 'b\u2028'], ['delimiter spaces', 'a|b\n' + ' '.repeat(60_000) + 'x'], ['delimiter dash and spaces', 'a|b\n-' + ' '.repeat(60_000) + 'x'], ['many tables', ('|a|\n|-|\n|' + 'x|'.repeat(95) + '\n' + '|y|\n'.repeat(95) + '\n').repeat(300)], ['a wide row', '|a|\n|-|\n|' + 'x|'.repeat(3000) + '\n' + '|y|\n'.repeat(1500)], ['stars', 'a *'.repeat(70_000)], ['brackets', '[a '.repeat(70_000)], ['ticks', '` a '.repeat(50_000)], ['strikes', '~~a '.repeat(50_000)], ['quotes', '> '.repeat(5000) + 'deep'], ['lists', '- '.repeat(5000) + 'deep'], ['marks', '*a '.repeat(3000) + 'b' + '*'.repeat(3000)], ['labels', '['.repeat(3000) + 'deep' + '](u)'.repeat(3000)]]) {
    const start = performance.now()
    const got = md(text)
    assert.ok(performance.now() - start < 2000, `${name}: ${Math.round(performance.now() - start)} ms`)
    for (const w of new Set(words(text))) assert.ok(got.includes(w), name)
  }
})
