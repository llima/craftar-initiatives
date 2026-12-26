// Frontmatter grammar parser for Craftar Initiatives (Spec 66, section 5.1).
// No external dependencies, no YAML parser.

export type Value = string | string[]

export type Parsed =
  | { ok: true; keys: Map<string, Value>; raw: Map<string, string>; body: string }
  | { ok: false; reason: string }

export const MAX_BYTES = 262144

const KEY_VALUE_RE = /^([a-z][a-z0-9-]{0,31}):(?: (.*))?$/

/** Without the spaces and tabs at its ends. By index: a pattern for the end tries every space of a long run in turn. */
function trimBlanks(s: string): string {
  const blank = (i: number): boolean => s[i] === ' ' || s[i] === '\t'
  let from = 0
  let to = s.length
  while (from < to && blank(from)) from++
  while (to > from && blank(to - 1)) to--
  return s.slice(from, to)
}

export function parse(text: string): Parsed {
  // Size check in bytes, without Buffer: the screen, a page, reads its document with this too
  if (new TextEncoder().encode(text).length > MAX_BYTES) {
    return { ok: false, reason: 'too large' }
  }

  // Remove leading BOM
  if (text.charCodeAt(0) === 0xfeff) {
    text = text.slice(1)
  }

  // Split on LF, strip trailing CR from each line (handles both LF and CRLF)
  const rawLines = text.split('\n')
  const lines = rawLines.map((line) => (line.endsWith('\r') ? line.slice(0, -1) : line))

  // First line must be exactly '---'
  if (lines.length === 0 || lines[0] !== '---') {
    return { ok: false, reason: 'no frontmatter' }
  }

  // Find closing '---' within lines 2 to 66 (1-based), i.e. indices 1 to 65
  // At most 64 lines lie between the two markers
  let closingIndex = -1
  const maxClosing = Math.min(66, lines.length) // line 66 is index 65
  for (let i = 1; i < maxClosing; i++) {
    if (lines[i] === '---') {
      closingIndex = i
      break
    }
  }

  if (closingIndex === -1) {
    return { ok: false, reason: 'frontmatter not closed' }
  }

  const keys = new Map<string, Value>()
  const raw = new Map<string, string>()

  // Process lines between the markers (indices 1 to closingIndex-1)
  for (let i = 1; i < closingIndex; i++) {
    const line = lines[i]
    const lineNum = i + 1 // 1-based

    // Empty or whitespace only: skip
    if (/^[ \t]*$/.test(line)) {
      continue
    }

    // Comment: skip
    if (line.startsWith('#')) {
      continue
    }

    // Key-value pair
    const match = line.match(KEY_VALUE_RE)
    if (!match) {
      return { ok: false, reason: `bad line ${lineNum}` }
    }

    const key = match[1]
    const rawValue = match[2] ?? ''

    // Check for duplicate key
    if (keys.has(key)) {
      return { ok: false, reason: `duplicate key ${key}` }
    }

    // Trim the value (spaces and tabs at both ends)
    const trimmed = trimBlanks(rawValue)

    // Store raw value
    raw.set(key, trimmed)

    // Parse the value
    let value: Value
    if (trimmed.startsWith('"')) {
      // JSON string
      try {
        const parsed = JSON.parse(trimmed)
        if (typeof parsed !== 'string') {
          return { ok: false, reason: `bad JSON string ${key}` }
        }
        value = parsed
      } catch {
        return { ok: false, reason: `bad JSON string ${key}` }
      }
    } else if (trimmed.startsWith('[')) {
      // JSON array
      try {
        const parsed = JSON.parse(trimmed)
        if (!Array.isArray(parsed) || !parsed.every((item) => typeof item === 'string')) {
          return { ok: false, reason: `bad JSON array ${key}` }
        }
        value = parsed
      } catch {
        return { ok: false, reason: `bad JSON array ${key}` }
      }
    } else {
      // Plain text
      value = trimmed
    }

    keys.set(key, value)
  }

  // Body is every line after the closing '---', joined with '\n'
  // Note: we need to use the original lines but normalized to LF
  const bodyLines = lines.slice(closingIndex + 1)
  const body = bodyLines.join('\n')

  return { ok: true, keys, raw, body }
}

export function isInteger(v: Value | undefined): v is string {
  return typeof v === 'string' && /^[0-9]+$/.test(v)
}

export function isTimestamp(v: Value | undefined): v is string {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(v)
}

/** The id of a front, a demand or a plan, which is its file's name. */
export const ENTITY_ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/

/** The moment a timestamp names, or null: a day that does not exist would otherwise become another one. */
export function momentOf(v: Value | undefined): Date | null {
  if (!isTimestamp(v)) return null
  const at = new Date(v)
  return !Number.isNaN(at.getTime()) && at.toISOString() === v.replace('Z', '.000Z') ? at : null
}

export function isDate(v: Value | undefined): v is string {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
}

// Characters that require JSON encoding when at the start of a string
const SPECIAL_START_CHARS = new Set(['-', '?', ':', ',', '[', ']', '{', '}', '#', '&', '*', '!', '|', '>', "'", '"', '%', '@', '`'])

export function needsJson(s: string): boolean {
  // Contains ': ' or ' #'
  if (s.includes(': ') || s.includes(' #')) {
    return true
  }

  // Starts with a special character
  if (s.length > 0 && SPECIAL_START_CHARS.has(s[0])) {
    return true
  }

  // Differs from its own trim (leading or trailing whitespace)
  if (s !== s.trim()) {
    return true
  }

  // Contains control characters: newline, carriage return, tab
  if (s.includes('\n') || s.includes('\r') || s.includes('\t')) {
    return true
  }

  return false
}

export function writeValue(v: Value): string {
  if (Array.isArray(v)) {
    return JSON.stringify(v)
  }
  if (needsJson(v)) {
    return JSON.stringify(v)
  }
  return v
}

export function serialize(keys: [string, Value][], body: string): string {
  let result = '---\n'

  for (const [key, value] of keys) {
    const written = writeValue(value)
    if (written === '') {
      result += `${key}:\n`
    } else {
      result += `${key}: ${written}\n`
    }
  }

  result += '---\n'

  if (body.length > 0) {
    result += body
    if (!body.endsWith('\n')) {
      result += '\n'
    }
  }

  return result
}
