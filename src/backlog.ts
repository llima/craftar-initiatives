// Backlog item creation (Spec 66, section 8).
// Creates a backlog item in the initiative folder using exclusive create through a hard link.
import { lstatSync, mkdirSync, openSync, writeSync, closeSync, linkSync, unlinkSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { join, dirname, basename } from 'node:path'
import { serialize } from './grammar'

export const TEXT_MAX = 16000
export const LINK_MAX = 2048

export type Clock = { now: () => Date; hex6: () => string }

export const realClock: Clock = {
  now: () => new Date(),
  hex6: () => randomBytes(3).toString('hex'),
}

/**
 * Generate a backlog item id from a date and hex string.
 * Format: YYYYMMDDHHMMSS-hex6 (UTC)
 */
export function backlogId(d: Date, hex: string): string {
  const y = d.getUTCFullYear()
  const mo = String(d.getUTCMonth() + 1).padStart(2, '0')
  const da = String(d.getUTCDate()).padStart(2, '0')
  const h = String(d.getUTCHours()).padStart(2, '0')
  const mi = String(d.getUTCMinutes()).padStart(2, '0')
  const s = String(d.getUTCSeconds()).padStart(2, '0')
  return `${y}${mo}${da}${h}${mi}${s}-${hex}`
}

// Control characters in U+0000 to U+001F, U+007F, or U+0080 to U+009F (C1 controls), except \n (U+000A) and \t (U+0009)
const CONTROL_CHAR_RE = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F\x80-\x9F]/

/**
 * Validate and normalize text and link input.
 */
export function checkInput(
  text: unknown,
  link: unknown
): { ok: true; text: string; link?: string } | { ok: false; message: string } {
  // text must be a string
  if (typeof text !== 'string') {
    return { ok: false, message: 'Write some text.' }
  }

  // Normalize line endings: \r\n and lone \r become \n
  let normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n')

  // Check for control characters (except \n and \t)
  if (CONTROL_CHAR_RE.test(normalized)) {
    return { ok: false, message: 'The text holds a control character.' }
  }

  // Trimmed form must be non-empty
  if (normalized.trim().length === 0) {
    return { ok: false, message: 'Write some text.' }
  }

  // Length in code points at most TEXT_MAX
  if ([...normalized].length > TEXT_MAX) {
    return { ok: false, message: 'The text is longer than 16000 characters.' }
  }

  // Handle link
  let resultLink: string | undefined

  if (link !== undefined && link !== null && link !== '') {
    if (typeof link !== 'string') {
      return { ok: false, message: 'The link must start with http:// or https://.' }
    }

    const trimmedLink = link.trim()

    // Must start with http:// or https:// (case sensitive)
    if (!trimmedLink.startsWith('http://') && !trimmedLink.startsWith('https://')) {
      return { ok: false, message: 'The link must start with http:// or https://.' }
    }

    // At most LINK_MAX characters
    if (trimmedLink.length > LINK_MAX) {
      return { ok: false, message: 'The link is longer than 2048 characters.' }
    }

    // No whitespace and no control character
    if (/\s/.test(trimmedLink) || CONTROL_CHAR_RE.test(trimmedLink)) {
      return { ok: false, message: 'The link holds a space or a control character.' }
    }

    resultLink = trimmedLink
  }

  return resultLink !== undefined
    ? { ok: true, text: normalized, link: resultLink }
    : { ok: true, text: normalized }
}

/**
 * Generate the content of a backlog item file.
 */
export function backlogContent(created: string, text: string, link?: string): string {
  const keys: [string, string][] = [
    ['schema', '1'],
    ['kind', 'backlog'],
    ['state', 'new'],
    ['source', 'plugin'],
    ['created', created],
  ]

  if (link !== undefined) {
    keys.push(['link', link])
  }

  // Body = text with a final \n (serialize ensures that)
  return serialize(keys, text)
}

/**
 * Create a backlog item in the initiative folder.
 */
export function createBacklog(
  initDir: string,
  text: unknown,
  link: unknown,
  clock: Clock = realClock
): { ok: true; id: string } | { ok: false; message: string } {
  // 1. Validate input
  const input = checkInput(text, link)
  if (!input.ok) {
    return { ok: false, message: input.message }
  }

  // 2. Check initDir is a real directory
  try {
    const stat = lstatSync(initDir)
    if (!stat.isDirectory() || stat.isSymbolicLink()) {
      return { ok: false, message: 'The initiative folder is gone.' }
    }
  } catch {
    return { ok: false, message: 'The initiative folder is gone.' }
  }

  // 3. Check parent directories at press time (docs/initiatives and docs)
  const initiativesDir = dirname(initDir)
  const docsDir = dirname(initiativesDir)

  // Check docs/initiatives is a real directory (parent of initDir)
  if (basename(initiativesDir) === 'initiatives') {
    try {
      const stat = lstatSync(initiativesDir)
      if (stat.isSymbolicLink() || !stat.isDirectory()) {
        return { ok: false, message: 'The initiatives folder is not a plain folder.' }
      }
    } catch {
      return { ok: false, message: 'The initiatives folder is not a plain folder.' }
    }

    // Check docs is a real directory (grandparent of initDir)
    if (basename(docsDir) === 'docs') {
      try {
        const stat = lstatSync(docsDir)
        if (stat.isSymbolicLink() || !stat.isDirectory()) {
          return { ok: false, message: 'The docs folder is not a plain folder.' }
        }
      } catch {
        return { ok: false, message: 'The docs folder is not a plain folder.' }
      }
    }
  }

  // 4. Check/create backlog folder
  const backlogDir = join(initDir, 'backlog')
  try {
    const stat = lstatSync(backlogDir)
    if (stat.isSymbolicLink() || !stat.isDirectory()) {
      return { ok: false, message: 'The backlog folder is not a plain folder.' }
    }
  } catch (err: unknown) {
    // Does not exist: create it
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      try {
        mkdirSync(backlogDir)
      } catch (mkdirErr: unknown) {
        const code = (mkdirErr as NodeJS.ErrnoException).code
        return { ok: false, message: `Not saved: ${code || 'unknown error'}.` }
      }
    } else {
      return { ok: false, message: 'The backlog folder is not a plain folder.' }
    }
  }

  // 5. Generate id and created timestamp
  const d = clock.now()
  const id = backlogId(d, clock.hex6())
  const y = d.getUTCFullYear()
  const mo = String(d.getUTCMonth() + 1).padStart(2, '0')
  const da = String(d.getUTCDate()).padStart(2, '0')
  const h = String(d.getUTCHours()).padStart(2, '0')
  const mi = String(d.getUTCMinutes()).padStart(2, '0')
  const s = String(d.getUTCSeconds()).padStart(2, '0')
  const created = `${y}-${mo}-${da}T${h}:${mi}:${s}Z`

  // 6. Write to temp file with exclusive create
  const content = backlogContent(created, input.text, input.link)
  const tmpPath = join(backlogDir, `.${id}.tmp`)
  const targetPath = join(backlogDir, `${id}.md`)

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

    // 7. Hard link to target
    linkSync(tmpPath, targetPath)

    return { ok: true, id }
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException).code
    if (code === 'EEXIST') {
      // Distinguish temp file collision from target file collision
      if (!tmpCreated) {
        return { ok: false, message: 'Not saved: a temporary file is in the way; try again.' }
      }
      return { ok: false, message: 'Not saved: an item with that name already exists.' }
    }
    return { ok: false, message: `Not saved: ${code || 'unknown error'}.` }
  } finally {
    // Close fd if still open (shouldn't happen but be safe)
    if (fd !== null) {
      try {
        closeSync(fd)
      } catch {
        // Ignore
      }
    }
    // 8. Remove temp file if it was created
    if (tmpCreated) {
      try {
        unlinkSync(tmpPath)
      } catch {
        // Ignore errors during cleanup
      }
    }
  }
}
