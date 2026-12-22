import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PANEL_CSS } from './panel-styles'
import { SCREEN_CSS } from './screen-styles'

test("a state's text never takes Orca's ring, a grey too light to read: the ring is for the focus only", () => {
  for (const css of [PANEL_CSS, SCREEN_CSS]) {
    const uses = css.split('\n').filter((line) => line.includes('var(--ini-ring)'))
    assert.deepEqual([...new Set(uses.map((line) => line.trim()))], ['outline: 2px solid var(--ini-ring);'])
  }
  for (const state of ['.chip.running', '.mk.running', '.rs.running']) {
    const rule = PANEL_CSS.slice(PANEL_CSS.indexOf(state)).split('}')[0]
    assert.match(rule, /--c: var\(--ini-run\);/, state)
  }
  assert.equal(PANEL_CSS.match(/--ini-run: color-mix/g)?.length, 2)
})

test('the page tells the browser its theme, so that the scroll bars and the fields follow it', () => {
  assert.match(PANEL_CSS, /\nhtml\.dark \{\n  color-scheme: dark;\n\}/)
  assert.match(PANEL_CSS, /\nhtml\.light \{\n  color-scheme: light;/)
})
