// Locate the initiative root from a worktree by file reads only (Spec 66, section 9).
// Never a git command, never following a link.
import { lstatSync, readFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { MAX_BYTES } from './grammar'
import type { RawWorktree } from './orca-cli'

/** Check if a path is a real file (not a symlink) and within size limit. */
function isRealFileUnder256K(path: string): boolean {
  try {
    const stat = lstatSync(path)
    if (stat.isSymbolicLink() || !stat.isFile()) {
      return false
    }
    return stat.size <= MAX_BYTES
  } catch {
    return false
  }
}

/** Check if a path is a real directory (not a symlink). */
function isRealDir(path: string): boolean {
  try {
    const stat = lstatSync(path)
    return stat.isDirectory() && !stat.isSymbolicLink()
  } catch {
    return false
  }
}

/**
 * Find the main checkout from a worktree path S by reading .git.
 * Returns S if .git is a directory.
 * If .git is a file with gitdir: <p>, follows to the worktree folder and reads commondir
 * to find the common git folder. When basename(C) === '.git', returns dirname(C).
 * Any missing or unreadable piece, a link at S/.git, gitdir or commondir, or anything else: returns S.
 */
export function mainCheckout(s: string): string {
  const gitPath = join(s, '.git')

  let stat
  try {
    stat = lstatSync(gitPath)
  } catch {
    return s
  }

  // If .git is a symlink, return S
  if (stat.isSymbolicLink()) {
    return s
  }

  // If .git is a directory, S is the main checkout
  if (stat.isDirectory()) {
    return s
  }

  // If .git is a regular file, check size and read it
  if (!stat.isFile()) {
    return s
  }

  // Check size limit
  if (stat.size > MAX_BYTES) {
    return s
  }

  let content: string
  try {
    content = readFileSync(gitPath, 'utf8')
  } catch {
    return s
  }

  // Parse gitdir: <path>
  const match = content.match(/^gitdir:\s*(.+)/)
  if (!match) {
    return s
  }

  const gitdirRaw = match[1].trim()
  // Resolve relative path against S
  const gitdir = isAbsolute(gitdirRaw) ? gitdirRaw : resolve(s, gitdirRaw)

  // gitdir must be a real directory (not a symlink)
  if (!isRealDir(gitdir)) {
    return s
  }

  // gitdir should be <common>/worktrees/<name>
  // Read commondir from that folder (must be a plain file, not symlink, within size)
  const commondirPath = join(gitdir, 'commondir')
  if (!isRealFileUnder256K(commondirPath)) {
    return s
  }

  let commondirContent: string
  try {
    commondirContent = readFileSync(commondirPath, 'utf8')
  } catch {
    return s
  }

  const commondirRaw = commondirContent.split('\n')[0].trim()
  // Resolve relative path against gitdir
  const commonGit = isAbsolute(commondirRaw) ? commondirRaw : resolve(gitdir, commondirRaw)

  // If the common git folder is called .git, return its parent
  if (basename(commonGit) === '.git') {
    return dirname(commonGit)
  }

  // Bare-style repository: return S
  return s
}

/**
 * Walk up from a starting path looking for a folder R where R/docs and R/docs/initiatives
 * are both real directories (not links). Stops at the filesystem root or after 32 levels.
 * Never checks any folder that is an ancestor of home.
 * Returns null if not found.
 */
function walkUp(start: string, home: string, maxLevels: number): string | null {
  let current = start
  let level = 0

  while (level < maxLevels) {
    level++

    // Skip checking if current is an ancestor of home (home's path starts with current + separator)
    if (!isAncestorOf(current, home)) {
      // Check if this folder has docs/initiatives
      const docsPath = join(current, 'docs')
      const initPath = join(docsPath, 'initiatives')

      if (isRealDirectory(docsPath) && isRealDirectory(initPath)) {
        return current
      }
    }

    // If we're at home, don't go above it
    if (current === home) {
      break
    }

    const parent = dirname(current)
    // Check if we've reached the root
    if (parent === current) {
      break
    }

    // If the parent would be above home and we started under home, stop
    if (isUnderOrEqual(start, home) && !isUnderOrEqual(parent, home)) {
      break
    }

    current = parent
  }

  return null
}

/** Check if ancestor is a strict ancestor of descendant (descendant's path starts with ancestor/). */
function isAncestorOf(ancestor: string, descendant: string): boolean {
  if (ancestor === descendant) return false
  const rel = relative(ancestor, descendant)
  return rel.length > 0 && !rel.startsWith('..') && !isAbsolute(rel)
}

/** Check if path is under or equal to base. */
function isUnderOrEqual(path: string, base: string): boolean {
  const rel = relative(base, path)
  return !rel.startsWith('..') && !isAbsolute(rel)
}

/** Check if a path is a real directory (not a symlink). */
function isRealDirectory(path: string): boolean {
  try {
    const stat = lstatSync(path)
    return stat.isDirectory() && !stat.isSymbolicLink()
  } catch {
    return false
  }
}

/**
 * Find the initiative root by walking up from S, then (if not found) from M.
 * At most 32 levels each (the start folder is level 1).
 * Never goes above home (stops after checking home itself).
 * Never checks any folder that is an ancestor of home, wherever the start is.
 */
export function findRoot(s: string, m: string, home: string): string | null {
  // Try from S first
  const fromS = walkUp(s, home, 32)
  if (fromS) {
    return fromS
  }

  // If S !== M, try from M
  if (s !== m) {
    const fromM = walkUp(m, home, 32)
    if (fromM) {
      return fromM
    }
  }

  return null
}

/**
 * Build the work item string: relative(R, M) with backslashes replaced by forward slashes,
 * or '.' when empty; then a space; then branch with leading refs/heads/ removed.
 */
export function workItem(root: string, m: string, branch: string): string {
  let rel = relative(root, m).replace(/\\/g, '/')
  if (!rel) {
    rel = '.'
  }
  const cleanBranch = branch.replace(/^refs\/heads\//, '')
  return `${rel} ${cleanBranch}`
}

/** The folder of a row on this computer: absolute and not a network path; null for any other row. */
function localPath(row: RawWorktree): string | null {
  const { hostId, path } = row
  if (hostId !== 'local' || typeof path !== 'string' || !isAbsolute(path)) return null
  return path.startsWith('//') || path.startsWith('\\\\') ? null : path
}

export type Focus = { path: string; branch: string } | null

/**
 * Extract focus from worktree rows.
 * workspaceId must be a non-empty string.
 * The row's address.worktree must equal workspaceId, hostId must be 'local',
 * path must be absolute and not start with // or \\.
 */
export function focusFrom(rows: RawWorktree[], workspaceId: unknown, contextBranch: string | undefined): Focus {
  // workspaceId must be a non-empty string
  if (typeof workspaceId !== 'string' || workspaceId === '') {
    return null
  }

  for (const row of rows) {
    if (row.address?.worktree !== workspaceId) {
      continue
    }
    const path = localPath(row)
    if (path === null) {
      return null
    }

    const branch = row.branch ?? contextBranch ?? ''
    return { path, branch }
  }

  return null
}

/**
 * The open workspace on this computer that Orca would open the file in, or null: the deepest folder
 * that holds it, as Orca chooses. With none, Orca would add a folder to the person's projects; it passes
 * over an archived workspace, and opens nothing while one being removed holds the file.
 */
export function holder(rows: RawWorktree[], file: string): string | null {
  let deepest: string | null = null
  for (const row of rows) {
    const path = localPath(row)
    if (path === null || (row.isArchived === true && row.removing !== true) || !isAncestorOf(path, file)) continue
    if (row.removing === true) return null
    if (deepest === null || path.length > deepest.length) deepest = path
  }
  return deepest
}
