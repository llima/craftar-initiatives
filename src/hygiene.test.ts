import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs'
import { join, relative } from 'node:path'

const ROOT = join(import.meta.dirname, '..')

function files(dir: string): string[] {
  const out: string[] = []
  for (const n of readdirSync(dir)) {
    if (n === 'node_modules' || n === '.orca' || n === '.git') continue
    const p = join(dir, n)
    if (statSync(p).isDirectory()) out.push(...files(p))
    else out.push(p)
  }
  return out
}

test('no U+2013 or U+2014 in any .ts, .json, .md, .yml, .svg file or LICENSE of the repository', () => {
  const offenders = files(ROOT)
    .filter((f) => /\.(ts|json|md|yml|svg)$/.test(f) || f.endsWith('LICENSE'))
    .filter((f) => !f.endsWith('package-lock.json'))
    .filter((f) => /[\u2013\u2014]/.test(readFileSync(f, 'utf8')))
    .map((f) => relative(ROOT, f))
  assert.deepEqual(offenders, [])
})

test('no forbidden network or shell patterns in non test .ts files under src/', () => {
  const srcFiles = files(join(ROOT, 'src'))
    .filter((f) => /\.ts$/.test(f) && !/\.test\.ts$/.test(f))
  const forbidden = /\bfetch\(|node:https?\b|node:net\b|XMLHttpRequest|WebSocket|sendText|'workspace\.open'|'editor\.open'|shell:\s*true|\bexecSync\b|\bexec\(/
  for (const f of srcFiles) {
    const content = readFileSync(f, 'utf8')
    const r = relative(ROOT, f)
    assert.doesNotMatch(content, forbidden, `${r} contains a forbidden pattern`)
  }
})

test('child_process is imported by no file under src/ but src/orca-cli.ts', () => {
  const srcFiles = files(join(ROOT, 'src')).filter((f) => /\.ts$/.test(f))
  const orcaCliPath = join(ROOT, 'src/orca-cli.ts')
  const offenders: string[] = []
  for (const f of srcFiles) {
    if (f === orcaCliPath) continue
    const content = readFileSync(f, 'utf8')
    if (/from ['"](?:node:)?child_process['"]/.test(content)) {
      offenders.push(relative(ROOT, f))
    }
  }
  // If src/orca-cli.ts does not exist yet, that is fine: no file should import child_process
  if (!existsSync(orcaCliPath)) {
    // Then no file at all should import child_process
    const allOffenders = srcFiles
      .filter((f) => /from ['"](?:node:)?child_process['"]/.test(readFileSync(f, 'utf8')))
      .map((f) => relative(ROOT, f))
    assert.deepEqual(allOffenders, [], 'no file should import child_process when src/orca-cli.ts does not exist')
  } else {
    assert.deepEqual(offenders, [], 'only src/orca-cli.ts may import child_process')
  }
})

test('LICENSE contains correct copyright and no purp1le', () => {
  const license = readFileSync(join(ROOT, 'LICENSE'), 'utf8')
  assert.match(license, /MIT License/, 'LICENSE should contain "MIT License"')
  assert.match(license, /Copyright \(c\) 2026 Luiz Lima/, 'LICENSE should contain "Copyright (c) 2026 Luiz Lima"')
  assert.doesNotMatch(license, /purp1le/, 'LICENSE should not contain "purp1le"')
})

test('README first 12 lines contain trusted-worker, full rights of a Node process, backlog and priority.md', () => {
  const readme = readFileSync(join(ROOT, 'README.md'), 'utf8')
  const first12 = readme.split('\n').slice(0, 12).join('\n')
  assert.match(first12, /trusted-worker/, 'first 12 lines should contain "trusted-worker"')
  assert.match(first12, /full rights of a Node process/, 'first 12 lines should contain "full rights of a Node process"')
  assert.match(first12, /backlog/, 'first 12 lines should contain "backlog"')
  assert.match(first12, /priority\.md/, 'first 12 lines should contain "priority.md"')
})

test('README says what the plugin runs and writes as it is: both opens, and the page, not only the panel', () => {
  const readme = readFileSync(join(ROOT, 'README.md'), 'utf8')
  const first12 = readme.split('\n').slice(0, 12).join('\n')
  for (const text of ['only on your press', '`worktree ps`', '`plugin open` of its own panel', 'of its screen over', 'which it never edits']) {
    assert.ok(first12.includes(text), text)
  }
  assert.ok(!readme.includes('since the panel showed it'), 'the screen writes priority.md too')
})

test('no relative import under src/ or test-support/ ends in .js or .ts', () => {
  const allFiles = [...files(join(ROOT, 'src')), ...files(join(ROOT, 'test-support'))]
    .filter((f) => /\.ts$/.test(f))
  const extensionRe = /from\s+['"](\.\.?\/[^'"]+)\.(js|ts)['"]/g
  const offenders: string[] = []
  for (const f of allFiles) {
    const content = readFileSync(f, 'utf8')
    for (const m of content.matchAll(extensionRe)) {
      offenders.push(`${relative(ROOT, f)}: ${m[0]}`)
    }
  }
  assert.deepEqual(offenders, [], 'no relative import should end in .js or .ts')
})

// Hygiene test: pin that only the two write files touch the disk (Spec 66, section 8)
test('write operations appear only in src/backlog.ts and src/priority.ts', () => {
  const srcFiles = files(join(ROOT, 'src'))
    .filter((f) => /\.ts$/.test(f) && !/\.test\.ts$/.test(f))

  // Patterns that indicate disk writes (function calls, not comments)
  // Match function call syntax: name( or import of these functions
  const writePatterns =
    /writeFileSync\(|writeFile\(|appendFile\(|createWriteStream\(|linkSync\(|renameSync\(|unlinkSync\(|unlink\(|rmSync\(|\brm\(|rmdirSync\(|mkdirSync\(|\bmkdir\(|copyFile\(|cpSync\(|symlinkSync\(|truncateSync\(|truncate\(|chmodSync\(|utimesSync\(|mkdtempSync\(|openSync\(|fs\.promises\.|,\s*['"]w['"]\s*[,)]|,\s*['"]a['"]\s*[,)]|flag:\s*['"]w['"]/

  const allowedFiles = new Set([
    join(ROOT, 'src/backlog.ts'),
    join(ROOT, 'src/priority.ts'),
  ])

  const offenders: string[] = []
  for (const f of srcFiles) {
    if (allowedFiles.has(f)) continue
    const content = readFileSync(f, 'utf8')
    if (writePatterns.test(content)) {
      offenders.push(relative(ROOT, f))
    }
  }

  assert.deepEqual(offenders, [], 'only src/backlog.ts and src/priority.ts may contain write patterns')
})

test('openSync in src/backlog.ts and src/priority.ts always uses wx flag', () => {
  const writeFiles = [
    join(ROOT, 'src/backlog.ts'),
    join(ROOT, 'src/priority.ts'),
  ]

  for (const f of writeFiles) {
    if (!existsSync(f)) continue
    const content = readFileSync(f, 'utf8')
    // Find all openSync( calls and check each uses 'wx'
    const calls = content.match(/openSync\([^)]+\)/g) || []
    assert.ok(calls.length > 0, `${relative(ROOT, f)}: should have openSync calls`)
    for (const call of calls) {
      assert(
        /['"]wx['"]/.test(call),
        `${relative(ROOT, f)}: openSync call must use 'wx': ${call}`
      )
    }
    // writeFileSync should NOT be used anymore
    assert(!content.includes('writeFileSync'), `${relative(ROOT, f)}: should not use writeFileSync`)
  }
})

test('mkdirSync appears once only in src/backlog.ts without recursive', () => {
  const backlogFile = join(ROOT, 'src/backlog.ts')
  const priorityFile = join(ROOT, 'src/priority.ts')

  // Check src/backlog.ts has exactly one mkdirSync and it does not use recursive
  const backlogContent = readFileSync(backlogFile, 'utf8')
  const mkdirCalls = backlogContent.match(/mkdirSync\(/g) || []
  assert.equal(mkdirCalls.length, 1, 'src/backlog.ts should have exactly one mkdirSync call')
  assert(!backlogContent.includes('mkdirSync') || !backlogContent.match(/mkdirSync\([^)]*recursive/), 
    'mkdirSync in src/backlog.ts should not use recursive')

  // Check src/priority.ts has no mkdirSync
  const priorityContent = readFileSync(priorityFile, 'utf8')
  assert(!priorityContent.includes('mkdirSync'), 'src/priority.ts should not contain mkdirSync')
})

test('rmSync, rmdirSync, symlink, truncate, appendFile appear nowhere in write files', () => {
  const writeFiles = [
    join(ROOT, 'src/backlog.ts'),
    join(ROOT, 'src/priority.ts'),
  ]

  const forbidden = /rmSync|rmdirSync|symlink|truncate|appendFile/

  for (const f of writeFiles) {
    if (!existsSync(f)) continue
    const content = readFileSync(f, 'utf8')
    assert.doesNotMatch(
      content,
      forbidden,
      `${relative(ROOT, f)} should not contain rmSync, rmdirSync, symlink, truncate, or appendFile`
    )
  }
})

test('copyFileSync, cpSync, writeSync, openSync appear only in backlog.ts and priority.ts', () => {
  const srcFiles = files(join(ROOT, 'src'))
    .filter((f) => /\.ts$/.test(f) && !/\.test\.ts$/.test(f))

  const allowedFiles = new Set([
    join(ROOT, 'src/backlog.ts'),
    join(ROOT, 'src/priority.ts'),
  ])

  const forbidden = /copyFileSync\(|cpSync\(|writeSync\(|openSync\(/

  const offenders: string[] = []
  for (const f of srcFiles) {
    if (allowedFiles.has(f)) continue
    const content = readFileSync(f, 'utf8')
    if (forbidden.test(content)) {
      offenders.push(relative(ROOT, f))
    }
  }

  assert.deepEqual(offenders, [], 'copyFileSync(, cpSync(, writeSync(, openSync( may appear only in src/backlog.ts and src/priority.ts')
})

test('fs/promises is not imported by any .ts file under src/', () => {
  const srcFiles = files(join(ROOT, 'src')).filter((f) => /\.ts$/.test(f))

  const pattern = /from\s+['"](?:node:)?fs\/promises['"]/

  const offenders: string[] = []
  for (const f of srcFiles) {
    const content = readFileSync(f, 'utf8')
    if (pattern.test(content)) {
      offenders.push(relative(ROOT, f))
    }
  }

  assert.deepEqual(offenders, [], 'no file under src/ may import fs/promises')
})

// The file system names a source file may take, outside the two write files: reads only.
// Guarding the import catches every write form at once (sync, callback, promise, a namespace).
const READ_ONLY_FS = new Set(['lstatSync', 'readdirSync', 'readFileSync', 'existsSync', 'statSync'])

function fsWriteImports(source: string): string[] {
  const found: string[] = []
  const fsModule = `['"](?:node:)?fs(?:/promises)?['"]`
  // import { a, b as c } from 'node:fs'
  for (const m of source.matchAll(new RegExp(`import\\s*(?:type\\s*)?\\{([^}]*)\\}\\s*from\\s*${fsModule}`, 'g'))) {
    for (const part of m[1].split(',')) {
      const name = part.trim().split(/\s+as\s+/)[0].trim()
      if (name && !READ_ONLY_FS.has(name)) found.push(name)
    }
  }
  // import fs from, import * as fs from, require('fs'), import('fs')
  if (new RegExp(`import\\s+(?:\\*\\s+as\\s+)?\\w+\\s*(?:,\\s*\\{[^}]*\\})?\\s*from\\s*${fsModule}`).test(source)) found.push('a whole module import')
  if (new RegExp(`(?:require|import)\\(\\s*${fsModule}\\s*\\)`).test(source)) found.push('a require or dynamic import')
  return found
}

test('outside backlog.ts and priority.ts, a source file imports only read functions from node:fs', () => {
  const allowedFiles = new Set([join(ROOT, 'src/backlog.ts'), join(ROOT, 'src/priority.ts')])
  const offenders: string[] = []
  for (const f of files(join(ROOT, 'src')).filter((f) => /\.ts$/.test(f) && !/\.test\.ts$/.test(f))) {
    if (allowedFiles.has(f)) continue
    for (const name of fsWriteImports(readFileSync(f, 'utf8'))) offenders.push(`${relative(ROOT, f)}: ${name}`)
  }
  assert.deepEqual(offenders, [])
})

test('the fs import guard catches every write form (control on samples)', () => {
  assert.deepEqual(fsWriteImports("import { appendFileSync, readFileSync } from 'node:fs'"), ['appendFileSync'])
  assert.deepEqual(fsWriteImports("import { symlink as s } from 'fs'"), ['symlink'])
  assert.deepEqual(fsWriteImports("import { rm } from 'node:fs" + "/promises'"), ['rm'])
  assert.deepEqual(fsWriteImports("import * as fs from 'node:fs'"), ['a whole module import'])
  assert.deepEqual(fsWriteImports("import fs from 'fs'"), ['a whole module import'])
  assert.deepEqual(fsWriteImports("const fs = require('node:fs')"), ['a require or dynamic import'])
  assert.deepEqual(fsWriteImports("const fs = await import('node:fs')"), ['a require or dynamic import'])
  assert.deepEqual(fsWriteImports("import { lstatSync, readdirSync } from 'node:fs'"), [])
})

// Pin that "Another save is running." cannot be reached: no await between writeLock = true and finally
function awaitInsideLock(source: string): boolean {
  const lines = source.split('\n')
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].includes('writeLock = true')) {
      // Scan forward to the first line containing 'finally'
      for (let j = i + 1; j < lines.length; j++) {
        if (lines[j].includes('finally')) {
          break
        }
        // Check if any line in between contains 'await' (not in a comment)
        const trimmed = lines[j].trim()
        if (!trimmed.startsWith('//') && !trimmed.startsWith('*') && /\bawait\b/.test(lines[j])) {
          return true
        }
      }
    }
  }
  return false
}

test('no await between writeLock = true and finally in src/worker.ts', () => {
  assert.equal(awaitInsideLock(readFileSync(join(ROOT, 'src/worker.ts'), 'utf8')), false)
})

test('awaitInsideLock control: sample with await returns true', () => {
  assert.equal(awaitInsideLock('writeLock = true\nif (x) { writeLock = false; return }\nawait y()\n} finally {\nwriteLock = false\n'), true)
})

test('no file under src/ edits the document of the screen', () => {
  const edits = /applyEdit|\.session\(/
  assert.match('orca.document.applyEdit(x)', edits)
  assert.match('orca.document.session()', edits)
  for (const f of files(join(ROOT, 'src')).filter((f) => /\.ts$/.test(f) && !/\.test\.ts$/.test(f))) {
    assert.doesNotMatch(readFileSync(f, 'utf8'), edits, relative(ROOT, f))
  }
})
