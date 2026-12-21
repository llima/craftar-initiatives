import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, readdirSync, readFileSync, writeFileSync, symlinkSync, existsSync, chmodSync, unlinkSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tempDir, removeTempDirs } from '../test-support/tmp'
import { readFolder, type Cache } from './folder'
import { parse } from './grammar'
import {
  TEXT_MAX,
  LINK_MAX,
  backlogId,
  checkInput,
  backlogContent,
  createBacklog,
  type Clock,
} from './backlog'

afterEach(removeTempDirs)

const fixedClock: Clock = {
  now: () => new Date('2026-12-21T09:01:00.123Z'),
  hex6: () => 'a3f9c2',
}

test('backlogId formats correctly and matches the entity id pattern', () => {
  const id = backlogId(new Date('2026-12-21T09:01:00.123Z'), 'a3f9c2')
  assert.equal(id, '20261221090100-a3f9c2')
  assert.match(id, /^[a-z0-9][a-z0-9-]{0,63}$/)
})

test('createBacklog writes the file with correct content and structure', () => {
  const dir = tempDir()
  // Create a minimal initiative.md so readFolder works
  writeFileSync(
    join(dir, 'initiative.md'),
    '---\nschema: 1\nkind: initiative\ntitle: Acme\ndate: 2026-12-21\nstate: open\n---\n'
  )

  const result = createBacklog(dir, 'The text.', 'https://acme.example/Login-form-01', fixedClock)
  assert.deepEqual(result, { ok: true, id: '20261221090100-a3f9c2' })

  // Check backlog/ now holds exactly one file, no .tmp
  const backlogDir = join(dir, 'backlog')
  const entries = readdirSync(backlogDir)
  assert.deepEqual(entries, ['20261221090100-a3f9c2.md'])

  // Check file content
  const content = readFileSync(join(backlogDir, '20261221090100-a3f9c2.md'), 'utf8')
  assert.equal(
    content,
    '---\nschema: 1\nkind: backlog\nstate: new\nsource: plugin\ncreated: 2026-12-21T09:01:00Z\nlink: https://acme.example/Login-form-01\n---\nThe text.\n'
  )

  // Check readFolder reads it as a valid backlog item
  const cache: Cache = new Map()
  const folder = readFolder(dir, cache)
  assert(folder.ok)
  assert.equal(folder.backlog.length, 1)
  assert.equal(folder.backlog[0].id, '20261221090100-a3f9c2')
  assert.equal(folder.backlog[0].state, 'new')
  assert.equal(folder.backlog[0].source, 'plugin')
})

test('createBacklog creates backlog/ folder if missing, fails on symlink', () => {
  // Test 1: creates backlog/ if missing
  const dir1 = tempDir()
  writeFileSync(
    join(dir1, 'initiative.md'),
    '---\nschema: 1\nkind: initiative\ntitle: Acme\ndate: 2026-12-21\nstate: open\n---\n'
  )
  const result1 = createBacklog(dir1, 'Some text.', undefined, fixedClock)
  assert.deepEqual(result1, { ok: true, id: '20261221090100-a3f9c2' })
  assert(existsSync(join(dir1, 'backlog', '20261221090100-a3f9c2.md')))

  // Test 2: backlog is a symlink to another folder: fails
  if (process.platform !== 'win32') {
    const dir2 = tempDir()
    const otherDir = tempDir()
    writeFileSync(
      join(dir2, 'initiative.md'),
      '---\nschema: 1\nkind: initiative\ntitle: Acme\ndate: 2026-12-21\nstate: open\n---\n'
    )
    symlinkSync(otherDir, join(dir2, 'backlog'))

    const result2 = createBacklog(dir2, 'Text.', null, fixedClock)
    assert.deepEqual(result2, { ok: false, message: 'The backlog folder is not a plain folder.' })

    // The other folder should still be empty
    assert.deepEqual(readdirSync(otherDir), [])
  }
})

test('createBacklog handles duplicate id and dangling symlink', () => {
  // First create succeeds
  const dir = tempDir()
  writeFileSync(
    join(dir, 'initiative.md'),
    '---\nschema: 1\nkind: initiative\ntitle: Acme\ndate: 2026-12-21\nstate: open\n---\n'
  )
  const result1 = createBacklog(dir, 'First text.', undefined, fixedClock)
  assert.deepEqual(result1, { ok: true, id: '20261221090100-a3f9c2' })

  const originalContent = readFileSync(join(dir, 'backlog', '20261221090100-a3f9c2.md'), 'utf8')

  // Second create with same clock fails
  const result2 = createBacklog(dir, 'Second text.', undefined, fixedClock)
  assert.deepEqual(result2, { ok: false, message: 'Not saved: an item with that name already exists.' })

  // The first file is unchanged
  const afterContent = readFileSync(join(dir, 'backlog', '20261221090100-a3f9c2.md'), 'utf8')
  assert.equal(afterContent, originalContent)

  // No .tmp left
  const entries = readdirSync(join(dir, 'backlog'))
  assert(!entries.some((e) => e.endsWith('.tmp')))

  // Dangling symlink case
  if (process.platform !== 'win32') {
    const dir2 = tempDir()
    writeFileSync(
      join(dir2, 'initiative.md'),
      '---\nschema: 1\nkind: initiative\ntitle: Acme\ndate: 2026-12-21\nstate: open\n---\n'
    )
    mkdirSync(join(dir2, 'backlog'))
    // Create a dangling symlink at the target path
    symlinkSync('/nonexistent/path', join(dir2, 'backlog', '20261221090100-a3f9c2.md'))

    const result3 = createBacklog(dir2, 'Text.', undefined, fixedClock)
    assert.deepEqual(result3, { ok: false, message: 'Not saved: an item with that name already exists.' })

    // No .tmp left
    const entries2 = readdirSync(join(dir2, 'backlog'))
    assert(!entries2.some((e) => e.endsWith('.tmp')))
  }
})

test('checkInput validates text correctly', () => {
  // Empty or whitespace only
  assert.deepEqual(checkInput('', null), { ok: false, message: 'Write some text.' })
  assert.deepEqual(checkInput('   ', null), { ok: false, message: 'Write some text.' })

  // 16001 characters fails, 16000 ok
  const too_long = 'a'.repeat(16001)
  assert.deepEqual(checkInput(too_long, null), { ok: false, message: 'The text is longer than 16000 characters.' })

  const exactly_16000 = 'a'.repeat(16000)
  const result16000 = checkInput(exactly_16000, null)
  assert.equal(result16000.ok, true)

  // 16000 code points of multi-byte character (e.g., 'e') accepted
  const accented = 'é'.repeat(16000)
  const resultAccented = checkInput(accented, null)
  assert.equal(resultAccented.ok, true)

  // Control character
  assert.deepEqual(checkInput('a\u0007b', null), { ok: false, message: 'The text holds a control character.' })

  // C1 control characters U+0080-U+009F
  assert.deepEqual(checkInput('a\u0080b', null), { ok: false, message: 'The text holds a control character.' })
  assert.deepEqual(checkInput('a\u009Fb', null), { ok: false, message: 'The text holds a control character.' })

  // \r\n becomes \n
  const withCRLF = checkInput('a\r\nb', null)
  assert(withCRLF.ok)
  assert.equal(withCRLF.text, 'a\nb')

  // \t is ok
  const withTab = checkInput('a\tb', null)
  assert(withTab.ok)
  assert.equal(withTab.text, 'a\tb')
})

test('checkInput validates link correctly', () => {
  // ftp and javascript schemes fail
  assert.deepEqual(checkInput('text', 'ftp://x'), { ok: false, message: 'The link must start with http:// or https://.' })
  assert.deepEqual(checkInput('text', 'javascript:alert(1)'), {
    ok: false,
    message: 'The link must start with http:// or https://.',
  })

  // 2049 characters fails, 2048 ok
  const longLink = 'https://' + 'a'.repeat(2041)
  assert.equal(longLink.length, 2049)
  assert.deepEqual(checkInput('text', longLink), { ok: false, message: 'The link is longer than 2048 characters.' })

  const okLink = 'https://' + 'a'.repeat(2040)
  assert.equal(okLink.length, 2048)
  const result = checkInput('text', okLink)
  assert.equal(result.ok, true)

  // Space in link
  assert.deepEqual(checkInput('text', 'https://acme.example/a b'), {
    ok: false,
    message: 'The link holds a space or a control character.',
  })

  // undefined, null, '' mean no link
  const noLink1 = checkInput('text', undefined)
  assert(noLink1.ok)
  assert.equal(noLink1.link, undefined)

  const noLink2 = checkInput('text', null)
  assert(noLink2.ok)
  assert.equal(noLink2.link, undefined)

  const noLink3 = checkInput('text', '')
  assert(noLink3.ok)
  assert.equal(noLink3.link, undefined)
})

test('accepted links are written plain and parsed back correctly', () => {
  // All accepted links start with http and have no spaces, so they are written plain
  const links = ['http://example.com', 'https://acme.example/Login-form-01', 'https://' + 'a'.repeat(2040)]

  for (const link of links) {
    const content = backlogContent('2026-12-21T09:01:00Z', 'Some text.', link)
    // The link line should be exactly `link: <link>`
    assert(content.includes(`link: ${link}\n`), `Link should be written plain: ${link}`)

    // Parse should give the same link back
    const parsed = parse(content)
    assert(parsed.ok)
    assert.equal(parsed.keys.get('link'), link)
  }
})

test('createBacklog fails when initDir does not exist', () => {
  const result = createBacklog('/nonexistent/path/to/init', 'text', null, fixedClock)
  assert.deepEqual(result, { ok: false, message: 'The initiative folder is gone.' })
})

test('TEXT_MAX and LINK_MAX constants', () => {
  assert.equal(TEXT_MAX, 16000)
  assert.equal(LINK_MAX, 2048)
})

// Test: mkdirSync failure returns ok: false instead of throwing
test('createBacklog handles mkdirSync error (EACCES)', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, () => {
  const dir = tempDir()
  // Create initiative.md
  writeFileSync(
    join(dir, 'initiative.md'),
    '---\nschema: 1\nkind: initiative\ntitle: Acme\ndate: 2026-12-21\nstate: open\n---\n'
  )
  // Make the initDir read only so mkdir backlog/ fails with EACCES
  chmodSync(dir, 0o555)
  try {
    const result = createBacklog(dir, 'Text.', null, fixedClock)
    assert.deepEqual(result, { ok: false, message: 'Not saved: EACCES.' })
    // Check nothing was created
    const entries = readdirSync(dir)
    assert(!entries.includes('backlog'), 'backlog folder should not exist')
  } finally {
    // Restore permissions for cleanup
    chmodSync(dir, 0o755)
  }
})

// Test: failed write removes the temp file
test('createBacklog removes temp file on write failure', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, () => {
  const dir = tempDir()
  writeFileSync(
    join(dir, 'initiative.md'),
    '---\nschema: 1\nkind: initiative\ntitle: Acme\ndate: 2026-12-21\nstate: open\n---\n'
  )
  mkdirSync(join(dir, 'backlog'))

  // Create a file at the target path to cause linkSync to fail with EEXIST
  writeFileSync(join(dir, 'backlog', '20261221090100-a3f9c2.md'), 'existing')

  const result = createBacklog(dir, 'Text.', null, fixedClock)
  assert.deepEqual(result, { ok: false, message: 'Not saved: an item with that name already exists.' })

  // Check no .tmp files left
  const entries = readdirSync(join(dir, 'backlog'))
  assert(!entries.some((e) => e.endsWith('.tmp')), 'temp file should be removed on failure')
})

// Test: backlog exists as a plain file, not a folder
test('createBacklog refuses when backlog is a plain file and leaves it unchanged', () => {
  const dir = tempDir()
  writeFileSync(
    join(dir, 'initiative.md'),
    '---\nschema: 1\nkind: initiative\ntitle: Acme\ndate: 2026-12-21\nstate: open\n---\n'
  )

  // Create backlog as a plain file
  const fileContent = 'This is a file, not a folder.\n'
  writeFileSync(join(dir, 'backlog'), fileContent)

  const result = createBacklog(dir, 'Some text.', undefined, fixedClock)
  assert.deepEqual(result, { ok: false, message: 'The backlog folder is not a plain folder.' })

  // The file is unchanged
  const afterContent = readFileSync(join(dir, 'backlog'), 'utf8')
  assert.equal(afterContent, fileContent)

  // No other files or folders created in the directory
  const entries = readdirSync(dir)
  assert.deepEqual(entries.sort(), ['backlog', 'initiative.md'])
})

// Test: lstat parent directories (docs/initiatives and docs) at press time
test('createBacklog refuses when docs/initiatives is a symlink', { skip: process.platform === 'win32' }, () => {
  // Set up docs/initiatives as a symlink
  const root = tempDir()
  const realInitiatives = tempDir()
  mkdirSync(join(root, 'docs'))
  symlinkSync(realInitiatives, join(root, 'docs/initiatives'))

  // Create the initiative folder inside the symlinked directory
  const initDir = join(root, 'docs/initiatives/2026-12-21-acme')
  mkdirSync(initDir)
  writeFileSync(
    join(initDir, 'initiative.md'),
    '---\nschema: 1\nkind: initiative\ntitle: Acme\ndate: 2026-12-21\nstate: open\n---\n'
  )

  const result = createBacklog(initDir, 'Text.', null, fixedClock)
  assert.deepEqual(result, { ok: false, message: 'The initiatives folder is not a plain folder.' })

  // No files created in the target
  assert(!existsSync(join(initDir, 'backlog')))
})

test('createBacklog refuses when docs is a symlink', { skip: process.platform === 'win32' }, () => {
  // Set up docs as a symlink
  const root = tempDir()
  const realDocs = tempDir()
  mkdirSync(join(realDocs, 'initiatives'))
  symlinkSync(realDocs, join(root, 'docs'))

  // Create the initiative folder
  const initDir = join(root, 'docs/initiatives/2026-12-21-acme')
  mkdirSync(initDir)
  writeFileSync(
    join(initDir, 'initiative.md'),
    '---\nschema: 1\nkind: initiative\ntitle: Acme\ndate: 2026-12-21\nstate: open\n---\n'
  )

  const result = createBacklog(initDir, 'Text.', null, fixedClock)
  assert.deepEqual(result, { ok: false, message: 'The docs folder is not a plain folder.' })

  // No files created in the target
  assert(!existsSync(join(initDir, 'backlog')))
})

test('createBacklog with a leftover temporary file says it is in the way and writes nothing else', () => {
  const dir = tempDir()
  writeFileSync(join(dir, 'initiative.md'), '---\nschema: 1\nkind: initiative\ntitle: Acme\ndate: 2026-12-21\nstate: open\n---\n')
  mkdirSync(join(dir, 'backlog'))
  writeFileSync(join(dir, 'backlog', '.20261221090100-a3f9c2.tmp'), 'leftover')
  const result = createBacklog(dir, 'Text.', undefined, fixedClock)
  assert.deepEqual(result, { ok: false, message: 'Not saved: a temporary file is in the way; try again.' })
  assert.deepEqual(readdirSync(join(dir, 'backlog')), ['.20261221090100-a3f9c2.tmp'])
  assert.equal(readFileSync(join(dir, 'backlog', '.20261221090100-a3f9c2.tmp'), 'utf8'), 'leftover')
})
