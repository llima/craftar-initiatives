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

test('no U+2013 or U+2014 in any .ts, .json, .md, .yml file or LICENSE of the repository', () => {
  const offenders = files(ROOT)
    .filter((f) => /\.(ts|json|md|yml)$/.test(f) || f.endsWith('LICENSE'))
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
    /writeFileSync\(|writeFile\(|appendFile\(|createWriteStream\(|linkSync\(|renameSync\(|unlinkSync\(|rmSync\(|rmdirSync\(|mkdirSync\(|copyFile\(|cpSync\(|symlinkSync\(|truncateSync\(|truncate\(|,\s*['"]w['"]\s*[,)]|,\s*['"]a['"]\s*[,)]|flag:\s*['"]w['"]/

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

test('link( and rename( patterns appear only in backlog.ts and priority.ts', () => {
  const srcFiles = files(join(ROOT, 'src'))
    .filter((f) => /\.ts$/.test(f) && !/\.test\.ts$/.test(f))

  const allowedFiles = new Set([
    join(ROOT, 'src/backlog.ts'),
    join(ROOT, 'src/priority.ts'),
  ])

  // Match link( or rename( but not linkSync( or renameSync( (which are covered elsewhere)
  // The pattern matches: link( but not linkSync(
  const forbidden = /(?<!Sync)\(link\(|(?<!Sync)rename\(/

  const offenders: string[] = []
  for (const f of srcFiles) {
    if (allowedFiles.has(f)) continue
    const content = readFileSync(f, 'utf8')
    // Check for link( not preceded by Sync
    if (/[^a-zA-Z]link\(/.test(content) && !/linkSync\(/.test(content)) {
      offenders.push(`${relative(ROOT, f)}: contains link(`)
    }
    // Check for rename( not preceded by Sync  
    if (/[^a-zA-Z]rename\(/.test(content) && !/renameSync\(/.test(content)) {
      offenders.push(`${relative(ROOT, f)}: contains rename(`)
    }
  }

  assert.deepEqual(offenders, [], 'link( and rename( may appear only in src/backlog.ts and src/priority.ts')
})

// Pin that "Another save is running." cannot be reached: no await between writeLock = true and writeLock = false
test('no await between writeLock = true and writeLock = false in src/worker.ts', () => {
  const content = readFileSync(join(ROOT, 'src/worker.ts'), 'utf8')
  
  // Find all regions between writeLock = true and writeLock = false
  // The pattern: after a line with writeLock = true, no line with await until writeLock = false
  const lines = content.split('\n')
  let inLock = false
  const violations: string[] = []
  
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (line.includes('writeLock = true')) {
      inLock = true
    } else if (line.includes('writeLock = false')) {
      inLock = false
    } else if (inLock && /\bawait\b/.test(line)) {
      // Check it's not in a comment
      const trimmed = line.trim()
      if (!trimmed.startsWith('//') && !trimmed.startsWith('*')) {
        violations.push(`line ${i + 1}: ${line.trim()}`)
      }
    }
  }
  
  assert.deepEqual(violations, [], 'no await between writeLock = true and writeLock = false')
})

test('no await between writeLock = true and writeLock = false: catch sample with await', () => {
  // This test shows the check can detect an await by testing an inline sample
  const sampleWithAwait = `
    writeLock = true
    try {
      const folder = readFolder(dir, cache)
      await someAsyncOp()
      return { ok: true }
    } finally {
      writeLock = false
    }
  `
  const lines = sampleWithAwait.split('\n')
  let inLock = false
  const violations: string[] = []
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (line.includes('writeLock = true')) {
      inLock = true
    } else if (line.includes('writeLock = false')) {
      inLock = false
    } else if (inLock && /\bawait\b/.test(line)) {
      const trimmed = line.trim()
      if (!trimmed.startsWith('//') && !trimmed.startsWith('*')) {
        violations.push(`line ${i + 1}: ${line.trim()}`)
      }
    }
  }
  assert.ok(violations.length > 0, 'sample with await should be detected')
})
