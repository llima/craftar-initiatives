import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  parse,
  isInteger,
  isTimestamp,
  momentOf,
  isDate,
  needsJson,
  writeValue,
  serialize,
  MAX_BYTES,
  type Parsed,
} from './grammar'

// Test 1: Basic parsing
test('parses basic frontmatter with LF line endings', () => {
  const text = '---\nkind: front\ntitle: Module A\nstate: running\n---\nScope text.\n'
  const result = parse(text)
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.equal(result.keys.size, 3)
  assert.equal(result.keys.get('kind'), 'front')
  assert.equal(result.keys.get('title'), 'Module A')
  assert.equal(result.keys.get('state'), 'running')
  assert.equal(result.body, 'Scope text.\n')
})

// Test 2: CRLF and BOM
test('parses same content with CRLF and leading BOM', () => {
  const text = '\uFEFF---\r\nkind: front\r\ntitle: Module A\r\nstate: running\r\n---\r\nScope text.\r\n'
  const result = parse(text)
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.equal(result.keys.size, 3)
  assert.equal(result.keys.get('kind'), 'front')
  assert.equal(result.keys.get('title'), 'Module A')
  assert.equal(result.keys.get('state'), 'running')
  assert.equal(result.body, 'Scope text.\n')
})

// Test 3: JSON strings and arrays, plain text values
test('parses JSON string values', () => {
  const text = '---\ntitle: "a: b # c"\n---\n'
  const result = parse(text)
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.equal(result.keys.get('title'), 'a: b # c')
})

test('parses JSON array values', () => {
  const text = '---\nwork: ["projects/acme-api feat/login", ". chore/acme-spec"]\n---\n'
  const result = parse(text)
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.deepEqual(result.keys.get('work'), ['projects/acme-api feat/login', '. chore/acme-spec'])
})

test('plain text values remain strings: yes, 1.0, null', () => {
  const text = '---\nx: yes\ny: 1.0\nz: null\n---\n'
  const result = parse(text)
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.equal(result.keys.get('x'), 'yes')
  assert.equal(result.keys.get('y'), '1.0')
  assert.equal(result.keys.get('z'), 'null')
})

// Test 4: Empty and trimmed values
test('title: gives empty string', () => {
  const text = '---\ntitle:\n---\n'
  const result = parse(text)
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.equal(result.keys.get('title'), '')
})

test('title:   gives empty string', () => {
  const text = '---\ntitle:   \n---\n'
  const result = parse(text)
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.equal(result.keys.get('title'), '')
})

test('title:   spaced   gives spaced (trimmed)', () => {
  const text = '---\ntitle:   spaced  \n---\n'
  const result = parse(text)
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.equal(result.keys.get('title'), 'spaced')
})

// Test 5: Comments and blank lines
test('comment and blank lines produce no keys', () => {
  const text = '---\n# note\n   \nkind: test\n---\n'
  const result = parse(text)
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.equal(result.keys.size, 1)
  assert.equal(result.keys.get('kind'), 'test')
})

// Test 6: Invalid cases
test('no first --- gives no frontmatter', () => {
  const result = parse('kind: test\n---\n')
  assert.equal(result.ok, false)
  if (result.ok) return
  assert.equal(result.reason, 'no frontmatter')
})

test('first line --- with trailing space gives no frontmatter', () => {
  const result = parse('--- \nkind: test\n---\n')
  assert.equal(result.ok, false)
  if (result.ok) return
  assert.equal(result.reason, 'no frontmatter')
})

test('65 key lines between markers gives frontmatter not closed', () => {
  const lines = ['---']
  for (let i = 0; i < 65; i++) lines.push(`k${i}: v`)
  lines.push('---')
  lines.push('')
  const result = parse(lines.join('\n'))
  assert.equal(result.ok, false)
  if (result.ok) return
  assert.equal(result.reason, 'frontmatter not closed')
})

test('64 key lines between markers parses', () => {
  const lines = ['---']
  for (let i = 0; i < 64; i++) lines.push(`k${i}: v`)
  lines.push('---')
  lines.push('')
  const result = parse(lines.join('\n'))
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.equal(result.keys.size, 64)
})

test('Title: x (uppercase) on line 2 gives bad line 2', () => {
  const result = parse('---\nTitle: x\n---\n')
  assert.equal(result.ok, false)
  if (result.ok) return
  assert.equal(result.reason, 'bad line 2')
})

test('title:x (no space after colon) gives bad line 2', () => {
  const result = parse('---\ntitle:x\n---\n')
  assert.equal(result.ok, false)
  if (result.ok) return
  assert.equal(result.reason, 'bad line 2')
})

test('my_key: x (underscore) gives bad line 2', () => {
  const result = parse('---\nmy_key: x\n---\n')
  assert.equal(result.ok, false)
  if (result.ok) return
  assert.equal(result.reason, 'bad line 2')
})

test('33 character key gives bad line 2', () => {
  const key33 = 'a' + '0'.repeat(32) // 33 chars
  const result = parse(`---\n${key33}: x\n---\n`)
  assert.equal(result.ok, false)
  if (result.ok) return
  assert.equal(result.reason, 'bad line 2')
})

test('32 character key parses', () => {
  const key32 = 'a' + '0'.repeat(31) // 32 chars
  const result = parse(`---\n${key32}: x\n---\n`)
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.equal(result.keys.get(key32), 'x')
})

test('duplicate key gives duplicate key title', () => {
  const result = parse('---\ntitle: a\ntitle: b\n---\n')
  assert.equal(result.ok, false)
  if (result.ok) return
  assert.equal(result.reason, 'duplicate key title')
})

test('title: "abc (unclosed JSON string) gives bad JSON string title', () => {
  const result = parse('---\ntitle: "abc\n---\n')
  assert.equal(result.ok, false)
  if (result.ok) return
  assert.equal(result.reason, 'bad JSON string title')
})

test('title: "a" b (extra after JSON string) gives bad JSON string title', () => {
  const result = parse('---\ntitle: "a" b\n---\n')
  assert.equal(result.ok, false)
  if (result.ok) return
  assert.equal(result.reason, 'bad JSON string title')
})

test('work: [1, 2] (non-string array) gives bad JSON array work', () => {
  const result = parse('---\nwork: [1, 2]\n---\n')
  assert.equal(result.ok, false)
  if (result.ok) return
  assert.equal(result.reason, 'bad JSON array work')
})

test('work: ["a" (unclosed array) gives bad JSON array work', () => {
  const result = parse('---\nwork: ["a"\n---\n')
  assert.equal(result.ok, false)
  if (result.ok) return
  assert.equal(result.reason, 'bad JSON array work')
})

test('work: {"a": 1} parses as plain text', () => {
  const result = parse('---\nwork: {"a": 1}\n---\n')
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.equal(result.keys.get('work'), '{"a": 1}')
})

// Test 7: Size limits
test('file of exactly 262144 bytes parses', () => {
  const prefix = '---\nkind: test\n---\n'
  const needed = MAX_BYTES - Buffer.byteLength(prefix, 'utf8')
  const body = 'a'.repeat(needed)
  const text = prefix + body
  assert.equal(Buffer.byteLength(text, 'utf8'), MAX_BYTES)
  const result = parse(text)
  assert.equal(result.ok, true)
})

test('file of 262145 bytes is too large', () => {
  const prefix = '---\nkind: test\n---\n'
  const needed = MAX_BYTES - Buffer.byteLength(prefix, 'utf8') + 1
  const body = 'a'.repeat(needed)
  const text = prefix + body
  assert.equal(Buffer.byteLength(text, 'utf8'), MAX_BYTES + 1)
  const result = parse(text)
  assert.equal(result.ok, false)
  if (result.ok) return
  assert.equal(result.reason, 'too large')
})

test('byte count uses bytes not characters (multi-byte)', () => {
  // 'e with acute' (U+00E9) is 2 bytes in UTF-8
  const prefix = '---\nkind: test\n---\n'
  const prefixBytes = Buffer.byteLength(prefix, 'utf8')
  const remaining = MAX_BYTES - prefixBytes
  // Use half as many 'e with acute' characters (each is 2 bytes)
  const charCount = Math.floor(remaining / 2)
  const body = '\u00E9'.repeat(charCount)
  const text = prefix + body
  const byteLen = Buffer.byteLength(text, 'utf8')
  // Should be exactly MAX_BYTES or just under
  assert.ok(byteLen <= MAX_BYTES, `expected <= ${MAX_BYTES}, got ${byteLen}`)
  const result = parse(text)
  assert.equal(result.ok, true)

  // Now add one more char (2 bytes) to exceed
  const textOver = prefix + '\u00E9'.repeat(charCount + 1)
  const byteLenOver = Buffer.byteLength(textOver, 'utf8')
  assert.ok(byteLenOver > MAX_BYTES, `expected > ${MAX_BYTES}, got ${byteLenOver}`)
  const resultOver = parse(textOver)
  assert.equal(resultOver.ok, false)
  if (resultOver.ok) return
  assert.equal(resultOver.reason, 'too large')
})

// Test 8: raw map
test('raw.get returns the original trimmed value with quotes', () => {
  const text = '---\nmystery: "q"\n---\n'
  const result = parse(text)
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.equal(result.raw.get('mystery'), '"q"')
})

// Test 9: Type guards
test('isInteger recognizes valid integers', () => {
  assert.equal(isInteger('1'), true)
  assert.equal(isInteger('01'), true)
})

test('isInteger rejects non-integers', () => {
  assert.equal(isInteger('1.0'), false)
  assert.equal(isInteger('-1'), false)
  assert.equal(isInteger(['1']), false)
  assert.equal(isInteger(undefined), false)
})

test('isTimestamp recognizes valid timestamps', () => {
  assert.equal(isTimestamp('2026-12-21T08:30:00Z'), true)
})

test('isTimestamp rejects invalid timestamps', () => {
  assert.equal(isTimestamp('2026-12-21T08:30:00'), false)
})

test('isDate recognizes valid dates', () => {
  assert.equal(isDate('2026-12-21'), true)
})

test('isDate rejects timestamps', () => {
  assert.equal(isDate('2026-12-21T00:00:00Z'), false)
})

// Test 10: needsJson
test('needsJson true for strings requiring JSON encoding', () => {
  assert.equal(needsJson('a: b'), true, 'colon-space')
  assert.equal(needsJson('a #b'), true, 'space-hash')
  assert.equal(needsJson('-x'), true, 'starts with -')
  assert.equal(needsJson('?x'), true, 'starts with ?')
  assert.equal(needsJson(':x'), true, 'starts with :')
  assert.equal(needsJson(',x'), true, 'starts with ,')
  assert.equal(needsJson('[x'), true, 'starts with [')
  assert.equal(needsJson(']x'), true, 'starts with ]')
  assert.equal(needsJson('{x'), true, 'starts with {')
  assert.equal(needsJson('}x'), true, 'starts with }')
  assert.equal(needsJson('#x'), true, 'starts with #')
  assert.equal(needsJson('&x'), true, 'starts with &')
  assert.equal(needsJson('*x'), true, 'starts with *')
  assert.equal(needsJson('!x'), true, 'starts with !')
  assert.equal(needsJson('|x'), true, 'starts with |')
  assert.equal(needsJson('>x'), true, 'starts with >')
  assert.equal(needsJson("'x"), true, 'starts with single quote')
  assert.equal(needsJson('"x'), true, 'starts with double quote')
  assert.equal(needsJson('%x'), true, 'starts with %')
  assert.equal(needsJson('@x'), true, 'starts with @')
  assert.equal(needsJson('`x'), true, 'starts with backquote')
  assert.equal(needsJson(' x'), true, 'starts with space')
  assert.equal(needsJson('x '), true, 'ends with space')
  assert.equal(needsJson('a\nb'), true, 'contains newline')
})

test('needsJson false for safe strings', () => {
  assert.equal(needsJson('Module A'), false)
  assert.equal(needsJson('https://acme.example/a-b'), false)
  assert.equal(needsJson('a#b'), false, 'hash not preceded by space')
  assert.equal(needsJson('a:b'), false, 'colon not followed by space')
})

// Test 11: serialize and round-trip
test('serialize produces correct output', () => {
  const result = serialize(
    [
      ['schema', '1'],
      ['kind', 'backlog'],
      ['link', 'https://acme.example/x'],
      ['title', 'a: b'],
    ],
    'Text.'
  )
  assert.equal(result, '---\nschema: 1\nkind: backlog\nlink: https://acme.example/x\ntitle: "a: b"\n---\nText.\n')
})

test('serialize round-trips through parse', () => {
  const serialized = serialize(
    [
      ['schema', '1'],
      ['kind', 'backlog'],
      ['link', 'https://acme.example/x'],
      ['title', 'a: b'],
    ],
    'Text.'
  )
  const parsed = parse(serialized)
  assert.equal(parsed.ok, true)
  if (!parsed.ok) return
  assert.equal(parsed.keys.get('schema'), '1')
  assert.equal(parsed.keys.get('kind'), 'backlog')
  assert.equal(parsed.keys.get('link'), 'https://acme.example/x')
  assert.equal(parsed.keys.get('title'), 'a: b')
  assert.equal(parsed.body, 'Text.\n')
})

test('serialize with empty value uses key: alone', () => {
  const result = serialize([['a', '']], '')
  assert.equal(result, '---\na:\n---\n')
})

test('writeValue returns JSON for arrays', () => {
  assert.equal(writeValue(['a', 'b']), '["a","b"]')
})

test('writeValue returns JSON for strings needing it', () => {
  assert.equal(writeValue('a: b'), '"a: b"')
})

test('writeValue returns plain string when safe', () => {
  assert.equal(writeValue('hello'), 'hello')
})

// A line near the 256 KiB limit must not hold the worker up: it reads every file again and again
test('a long run of spaces is read in little time, and trimmed at both ends only', () => {
  const run = ' '.repeat(200_000)
  const start = performance.now()
  const inside = parse(`---\na: x${run}y\n---\n`)
  const before = parse(`---\na: ${run}y\t \n---\n`)
  assert.ok(performance.now() - start < 1_000)
  assert.ok(inside.ok && before.ok)
  assert.equal(inside.keys.get('a'), `x${run}y`)
  assert.equal(before.keys.get('a'), 'y')
})

test('momentOf gives a moment only for a time that exists', () => {
  assert.equal(momentOf('2026-12-26T17:20:00Z')?.getTime(), Date.UTC(2026, 11, 26, 17, 20))
  for (const bad of ['2026-02-31T00:00:00Z', '2026-13-01T00:00:00Z', '2026-12-26T24:00:00Z', '2026-12-26', 'soon', '', ['2026-12-26T17:20:00Z'], undefined]) {
    assert.equal(momentOf(bad), null, String(bad))
  }
})
