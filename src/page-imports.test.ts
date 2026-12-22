import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'

const ROOT = join(import.meta.dirname, '..')

/** Every module a page loads, following value imports only: a type import loads nothing. */
function loads(entry: string, seen = new Set<string>()): Set<string> {
  if (seen.has(entry)) return seen
  seen.add(entry)
  const src = readFileSync(entry, 'utf8')
  for (const m of src.matchAll(/^import\s+(?!type\s)[^'"]*?from\s+['"]([^'"]+)['"]|^import\s+['"]([^'"]+)['"]/gm)) {
    const spec = m[1] ?? m[2]
    if (!spec.startsWith('.')) { seen.add(spec); continue }
    const file = join(dirname(entry), spec) + '.ts'
    if (existsSync(file)) loads(file, seen)
  }
  return seen
}

const PAGES = ['src/panel.ts', 'src/screen.ts']

test('the panel and the screen load no Node module: a page of Orca cannot', () => {
  for (const entry of PAGES) {
    const nodeOnes = [...loads(join(ROOT, entry))].filter((s) => s.startsWith('node:') || /^(fs|path|os|child_process)$/.test(s)).map((s) => s)
    assert.deepEqual(nodeOnes, [], `${entry} loads ${nodeOnes.join(', ')} (through ${[...loads(join(ROOT, entry))].filter((f) => f.endsWith('.ts')).map((f) => relative(ROOT, f)).join(', ')})`)
  }
})

/** Code of a page that names what only Node has, outside comments of a line. */
const NODE_GLOBAL = /\bBuffer\b|\bprocess\./
const code = (src: string) => src.replace(/^\s*(\/\/|\*|\/\*).*$/gm, '')

test('no module of a page names Buffer or process, which only Node has', () => {
  assert.match(code('const n = Buffer.byteLength(x)'), NODE_GLOBAL)
  assert.match(code('if (process.platform)'), NODE_GLOBAL)
  assert.doesNotMatch(code('// a Buffer\n'), NODE_GLOBAL)
  for (const entry of PAGES) {
    for (const file of [...loads(join(ROOT, entry))].filter((f) => f.endsWith('.ts'))) {
      assert.doesNotMatch(code(readFileSync(file, 'utf8')), NODE_GLOBAL, relative(ROOT, file))
    }
  }
})
