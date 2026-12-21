// Priority file replacement (Spec 66, section 8).
// Replaces priority.md only when it has not changed since shown.
import { lstatSync, readFileSync, openSync, writeSync, closeSync, renameSync, unlinkSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { join, dirname, basename } from 'node:path'
import { parse, MAX_BYTES } from './grammar'
import type { Ref } from './view'

export type Clock = { now: () => Date; hex6: () => string }

export const realClock: Clock = {
  now: () => new Date(),
  hex6: () => randomBytes(3).toString('hex'),
}

// Known frontmatter keys that we regenerate
const KNOWN_KEYS = new Set(['schema', 'kind', 'updated', 'by'])

/**
 * Generate the content for a priority.md file.
 * Preserves unknown keys from the previous file (if parseable) in their original form.
 */
export function priorityContent(previous: string | null, refs: Ref[], updated: string): string {
  let lines = '---\n'
  lines += 'schema: 1\n'
  lines += 'kind: priority\n'
  lines += `updated: ${updated}\n`
  lines += 'by: plugin\n'

  // If previous parses, preserve unknown keys in original order
  if (previous !== null) {
    const parsed = parse(previous)
    if (parsed.ok) {
      for (const [key, rawValue] of parsed.raw) {
        if (!KNOWN_KEYS.has(key)) {
          // Write as `key: <raw value text>` exactly as it was
          if (rawValue === '') {
            lines += `${key}:\n`
          } else {
            lines += `${key}: ${rawValue}\n`
          }
        }
      }
    }
  }

  lines += '---\n'

  // Body: one line `- <ref>` per ref
  for (const ref of refs) {
    lines += `- ${ref}\n`
  }

  return lines
}

/**
 * Replace priority.md only when it has not changed since shown.
 */
export function replacePriority(
  initDir: string,
  shown: string | null,
  refs: Ref[],
  clock: Clock = realClock
): { ok: true } | { ok: false; changed: true } | { ok: false; changed: false; message: string } {
  // 1. Check initDir is a real directory
  try {
    const stat = lstatSync(initDir)
    if (!stat.isDirectory() || stat.isSymbolicLink()) {
      return { ok: false, changed: false, message: 'The initiative folder is gone.' }
    }
  } catch {
    return { ok: false, changed: false, message: 'The initiative folder is gone.' }
  }

  // 2. Check parent directories at press time (docs/initiatives and docs)
  const initiativesDir = dirname(initDir)
  const docsDir = dirname(initiativesDir)

  // Check docs/initiatives is a real directory (parent of initDir)
  if (basename(initiativesDir) === 'initiatives') {
    try {
      const stat = lstatSync(initiativesDir)
      if (stat.isSymbolicLink() || !stat.isDirectory()) {
        return { ok: false, changed: false, message: 'The initiatives folder is not a plain folder.' }
      }
    } catch {
      return { ok: false, changed: false, message: 'The initiatives folder is not a plain folder.' }
    }

    // Check docs is a real directory (grandparent of initDir)
    if (basename(docsDir) === 'docs') {
      try {
        const stat = lstatSync(docsDir)
        if (stat.isSymbolicLink() || !stat.isDirectory()) {
          return { ok: false, changed: false, message: 'The docs folder is not a plain folder.' }
        }
      } catch {
        return { ok: false, changed: false, message: 'The docs folder is not a plain folder.' }
      }
    }
  }

  // 3. Check priority.md
  const priorityPath = join(initDir, 'priority.md')
  let current: string | null = null

  try {
    const stat = lstatSync(priorityPath)
    if (stat.isSymbolicLink() || !stat.isFile()) {
      return { ok: false, changed: false, message: 'priority.md is not a plain file.' }
    }
    if (stat.size > MAX_BYTES) {
      return { ok: false, changed: false, message: 'priority.md is too large.' }
    }
    current = readFileSync(priorityPath, 'utf8')
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
      return { ok: false, changed: false, message: 'priority.md is not a plain file.' }
    }
    // File does not exist: current stays null
  }

  // 4. Check if current matches shown
  if (current !== shown) {
    return { ok: false, changed: true }
  }

  // 5. Write new content
  const d = clock.now()
  const y = d.getUTCFullYear()
  const mo = String(d.getUTCMonth() + 1).padStart(2, '0')
  const da = String(d.getUTCDate()).padStart(2, '0')
  const h = String(d.getUTCHours()).padStart(2, '0')
  const mi = String(d.getUTCMinutes()).padStart(2, '0')
  const s = String(d.getUTCSeconds()).padStart(2, '0')
  const updatedTs = `${y}-${mo}-${da}T${h}:${mi}:${s}Z`

  const content = priorityContent(current, refs, updatedTs)
  const tmpPath = join(initDir, `.priority.md.${clock.hex6()}.tmp`)

  let tmpCreated = false
  let fd: number | null = null
  try {
    fd = openSync(tmpPath, 'wx')
    tmpCreated = true
    try {
      // writeSync may write fewer bytes than asked: loop until all of them are written
      const bytes = Buffer.from(content, 'utf8')
      let done = 0
      while (done < bytes.length) {
        const n = writeSync(fd, bytes, done, bytes.length - done)
        // A write that makes no progress would loop forever: fail it instead
        if (n <= 0) throw Object.assign(new Error('nothing written'), { code: 'EIO' })
        done += n
      }
    } finally {
      closeSync(fd)
      fd = null
    }
    renameSync(tmpPath, priorityPath)
    return { ok: true }
  } catch (err: unknown) {
    // Close fd if still open
    if (fd !== null) {
      try {
        closeSync(fd)
      } catch {
        // Ignore
      }
    }
    // On error, unlink temp if it exists
    if (tmpCreated) {
      try {
        unlinkSync(tmpPath)
      } catch {
        // Ignore cleanup errors
      }
    }
    const code = (err as NodeJS.ErrnoException).code
    return { ok: false, changed: false, message: `Not saved: ${code || 'unknown error'}.` }
  }
}
