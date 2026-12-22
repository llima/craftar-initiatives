// Orca CLI location utilities and runner with an allow list.
import { execFile } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { INITIATIVE_FOLDER } from './folder'

/**
 * The name Orca's CLI has on each platform: `orca-ide` on Linux (where `orca` is GNOME's screen
 * reader); `orca` elsewhere (Windows, macOS).
 */
export function orcaCliName(platform: NodeJS.Platform = process.platform): string {
  return platform === 'linux' ? 'orca-ide' : 'orca'
}

/**
 * Finds the Orca CLI binary. If `configured` is a non empty absolute path to an existing file,
 * returns it. A non empty relative `configured` returns null (we refuse guessing). Otherwise
 * searches `pathEnv` for the platform's CLI name, checking only absolute entries.
 */
export function findOrcaCli(
  configured: string,
  pathEnv: string,
  platform: NodeJS.Platform = process.platform
): string | null {
  // If configured is provided and non empty, check it.
  if (configured) {
    if (!isAbsolute(configured)) return null
    if (existsSync(configured) && statSync(configured).isFile()) return configured
    return null
  }

  // Search PATH for the CLI.
  return findOnPath(platform === 'win32' ? 'orca.exe' : orcaCliName(platform), pathEnv, platform)
}

/** A program of this name in an absolute entry of `pathEnv`, never a relative one. Git is found the same way. */
export function findOnPath(name: string, pathEnv: string, platform: NodeJS.Platform = process.platform): string | null {
  for (const entry of pathEnv.split(platform === 'win32' ? ';' : ':')) {
    if (!isAbsolute(entry)) continue
    const candidate = join(entry, name)
    try {
      if (existsSync(candidate) && statSync(candidate).isFile()) return candidate
    } catch {
      // Skip entries we cannot stat.
    }
  }
  return null
}

// Plugin key pattern for craftar-initiatives
const PLUGIN_KEY_RE = /^(local|[a-z0-9-]+)\.craftar-initiatives$/

/** Extract the plugin key from an installed plugin path, or return the development key. */
export function ownPluginKey(workerPath: string): string {
  // Pattern: .../plugins/<publisher>.craftar-initiatives/<64 hex>/..., with either separator
  const match = workerPath.match(/[\\/]plugins[\\/]([a-z0-9-]+\.craftar-initiatives)[\\/][a-f0-9]{64}[\\/]/)
  if (match) return match[1]
  return 'local.craftar-initiatives'
}

export type CliRunner = (args: string[], timeoutMs: number) => Promise<unknown>

const INITIATIVE_FILE_RE = new RegExp(`[\\\\/]docs[\\\\/]initiatives[\\\\/]${INITIATIVE_FOLDER}[\\\\/]initiative\\.md$`)

/** An initiative's own initiative.md: absolute, on no network path, with no control character and no `.` or `..`. */
function isInitiativeFile(file: string): boolean {
  return (
    isAbsolute(file) &&
    !/^(\/\/|\\\\)/.test(file) &&
    !/[\u0000-\u001f\u007f]/.test(file) &&
    !file.split(/[\\/]/).some((part) => part === '.' || part === '..') &&
    INITIATIVE_FILE_RE.test(file)
  )
}

/**
 * Validates that args match the allow list. Throws if not allowed.
 * Allowed commands:
 *   worktree ps --limit <1-4 digits>
 *   plugin open <ownKey> --panel initiatives
 *   plugin open <ownKey> --editor <absolute .../docs/initiatives/<initiative>/initiative.md>
 */
export function assertAllowed(args: string[], ownKey: string): void {
  if (args.length === 0) {
    throw new Error('not allowed: ' + args.join(' '))
  }

  // worktree ps --limit <digits 1-4>
  if (args[0] === 'worktree' && args[1] === 'ps' && args[2] === '--limit' && args.length === 4) {
    const limit = args[3]
    if (/^\d{1,4}$/.test(limit)) {
      return
    }
  }

  // plugin open <ownKey> --panel initiatives
  if (args[0] === 'plugin' && args[1] === 'open' && args[2] === ownKey && args[3] === '--panel' && args[4] === 'initiatives' && args.length === 5) {
    if (PLUGIN_KEY_RE.test(ownKey)) {
      return
    }
  }

  // plugin open <ownKey> --editor <an initiative's initiative.md>
  if (args[0] === 'plugin' && args[1] === 'open' && args[2] === ownKey && args[3] === '--editor' && args.length === 5) {
    if (PLUGIN_KEY_RE.test(ownKey) && isInitiativeFile(args[4])) {
      return
    }
  }

  throw new Error('not allowed: ' + args.join(' '))
}

/**
 * Creates a CLI runner that validates commands before running and parses JSON output.
 */
export function makeCliRunner(getPath: () => string | null, getOwnKey: () => string): CliRunner {
  return (args, timeoutMs) =>
    new Promise((resolve, reject) => {
      try {
        assertAllowed(args, getOwnKey())
      } catch (e) {
        reject(e)
        return
      }

      const path = getPath()
      if (!path) {
        reject(new Error('Orca CLI not found'))
        return
      }

      execFile(
        path,
        [...args, '--json'],
        { timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024, windowsHide: true },
        (err, stdout) => {
          let parsed: { id?: string; ok?: boolean; result?: unknown; error?: { message?: string; code?: string } } | null = null
          try {
            parsed = JSON.parse(stdout)
          } catch {
            parsed = null
          }
          if (parsed && parsed.ok === true) {
            return resolve(parsed.result)
          }
          const message = parsed?.error?.message || (err ? String(err.message || err) : 'no readable answer')
          reject(Object.assign(new Error(message), { code: parsed?.error?.code }))
        }
      )
    })
}

export type RawWorktree = {
  branch?: string | null
  path?: string | null
  hostId?: string | null
  address?: { worktree?: string | null } | null
  isArchived?: boolean | null
  removing?: boolean | null
}

/** Read worktrees from `orca worktree ps`. */
export async function readWorktrees(run: CliRunner): Promise<RawWorktree[]> {
  const r = (await run(['worktree', 'ps', '--limit', '500'], 10_000)) as { worktrees?: RawWorktree[] }
  return r.worktrees ?? []
}

/** Open the plugin's initiatives panel. */
export async function openOwnPanel(run: CliRunner, ownKey: string): Promise<void> {
  await run(['plugin', 'open', ownKey, '--panel', 'initiatives'], 5_000)
}

/** Open an initiative's initiative.md in the plugin's own editor, the screen. */
export async function openOwnScreen(run: CliRunner, ownKey: string, file: string): Promise<void> {
  await run(['plugin', 'open', ownKey, '--editor', file], 15_000)
}
