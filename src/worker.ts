// Craftar Initiatives worker: reads initiatives and handles panel requests.
// Writes nothing but backlog items and priority.md.
import type { OrcaWorkerApi, Disposable } from 'orca/worker'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'
import {
  findOrcaCli,
  makeCliRunner,
  readWorktrees,
  openOwnPanel,
  ownPluginKey,
  type CliRunner,
  type RawWorktree,
} from './orca-cli'
import { readRoot, readFolder, plainChain, type Cache, type Folder } from './folder'
import { buildViews, moveRef, type View, type Ref } from './view'
import { mainCheckout, findRoot, workItem, focusFrom, type Focus } from './locate'
import { createBacklog, type Clock, realClock } from './backlog'
import { replacePriority } from './priority'

// Test hooks
let runnerOverride: CliRunner | null = null
export function setCliRunnerForTests(r: CliRunner | null): void {
  runnerOverride = r
}

let homeOverride: string | null = null
export function setHomeForTests(home: string | null): void {
  homeOverride = home
}

let clockOverride: Clock | null = null
export function setClockForTests(clock: Clock | null): void {
  clockOverride = clock
}

/** Clamps refresh interval: below 10 becomes 10, above 600 becomes 600, non-number becomes 20. */
function clampRefresh(v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return 20
  const rounded = Math.round(v)
  if (rounded < 10) return 10
  if (rounded > 600) return 600
  return rounded
}

function getHome(): string {
  return homeOverride ?? homedir()
}

function getClock(): Clock {
  return clockOverride ?? realClock
}

// PanelView is a View with dir removed and every entity's absent optional key removed,
// plus priorityText: string | null
type PanelView = Omit<View, 'dir'> & { priorityText: string | null }

/** Remove undefined keys from an object recursively, to produce clean JSON.
 *  Also removes the 'dir' key to ensure no absolute paths in answers. */
function stripUndefinedAndDir<T>(obj: T): T {
  if (obj === null || typeof obj !== 'object') return obj
  if (Array.isArray(obj)) return obj.map(stripUndefinedAndDir) as T
  const result: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined && k !== 'dir') {
      result[k] = stripUndefinedAndDir(v)
    }
  }
  return result as T
}

/** Convert a View to a PanelView (remove dir, strip undefined, add priorityText). */
function toPanelView(view: View, priorityText: string | null): PanelView {
  const { dir, ...rest } = view
  return stripUndefinedAndDir({ ...rest, priorityText })
}

/** Ref pattern: ^(demands|backlog)/[a-z0-9][a-z0-9-]{0,63}$ */
const REF_PATTERN = /^(demands|backlog)\/[a-z0-9][a-z0-9-]{0,63}$/

export default function activate(orca: OrcaWorkerApi): void {
  const disposables: Disposable[] = []

  // State in memory only
  const cache: Cache = new Map()
  const known: Map<string, string> = new Map() // initiative id -> dir
  let writeLock = false

  // Settings
  let refreshSeconds = 20
  let cliPath: string | null = null
  let ownKey = 'local.craftar-initiatives'

  // Set ownKey from worker path
  try {
    ownKey = ownPluginKey(fileURLToPath(import.meta.url))
  } catch {
    // Keep the default on error
  }

  async function loadSettings(): Promise<void> {
    try {
      const s = (await orca.settings.get()) as Record<string, unknown>
      refreshSeconds = clampRefresh(s.refreshSeconds)
      cliPath = findOrcaCli(typeof s.orcaCli === 'string' ? s.orcaCli : '', process.env.PATH ?? '')
    } catch {
      // Settings unavailable: defaults stand.
    }
  }

  const run: CliRunner = async (args, t) => {
    if (runnerOverride) return runnerOverride(args, t)
    return makeCliRunner(() => cliPath, () => ownKey)(args, t)
  }

  // Load settings on activation
  void loadSettings()

  // Handler: ini.read
  disposables.push(
    orca.panels.handle('ini.read', async () => {
      await loadSettings()

      // Clear known on every read (forget shown ids)
      known.clear()

      // 1. Read workspace context
      let ctx: { workspaceId?: unknown; branch?: string; displayName?: string } | null
      try {
        ctx = await orca.host.call('workspace.readContext')
      } catch {
        ctx = null
      }

      if (ctx === null) {
        return { state: 'none', worktree: null, refreshSeconds, message: 'No workspace in focus.' }
      }

      // 2. Read worktrees
      let rows: RawWorktree[]
      try {
        rows = await readWorktrees(run)
      } catch {
        return { state: 'error', refreshSeconds, message: 'Could not read the workspaces from Orca.' }
      }

      // 3. Find focus
      const focus = focusFrom(rows, ctx.workspaceId, ctx.branch)
      if (focus === null) {
        return {
          state: 'none',
          worktree: typeof ctx.displayName === 'string' ? ctx.displayName : null,
          refreshSeconds,
          message: 'This workspace is not a local folder.',
        }
      }

      // 4. Find root
      const m = mainCheckout(focus.path)
      const root = findRoot(focus.path, m, getHome())
      if (root === null) {
        return {
          state: 'none',
          worktree: typeof ctx.displayName === 'string' ? ctx.displayName : null,
          refreshSeconds,
          message: 'No initiative for this worktree. A coordinator opens one in docs/initiatives/.',
        }
      }

      // 5. Read folders and build views
      const folders = readRoot(root, cache)
      const wi = workItem(root, m, focus.branch)
      const views = buildViews(folders, wi)

      if (views.length === 0) {
        return {
          state: 'none',
          worktree: typeof ctx.displayName === 'string' ? ctx.displayName : null,
          refreshSeconds,
          message: 'No initiative for this worktree. A coordinator opens one in docs/initiatives/.',
        }
      }

      // 6. Update known map and build panel views
      const panelViews: PanelView[] = []
      for (const v of views) {
        known.set(v.id, v.dir)

        // Get priorityText from the folder
        const folder = folders.find((f) => f.id === v.id)
        const priorityText = folder?.ok ? folder.priority.text : null

        panelViews.push(toPanelView(v, priorityText))
      }

      return {
        state: 'ok',
        worktree: typeof ctx.displayName === 'string' ? ctx.displayName : null,
        refreshSeconds,
        views: panelViews,
      }
    })
  )

  // Handler: ini.backlog.add
  disposables.push(
    orca.panels.handle(
      'ini.backlog.add',
      async (input) => {
        // Lock check and acquisition must be atomic (single-threaded JS)
        if (writeLock) {
          return { ok: false, message: 'Another save is running.' }
        }
        writeLock = true

        const { initiative, text, link } = (input ?? {}) as { initiative?: string; text?: string; link?: string }

        // Check known
        if (typeof initiative !== 'string' || !known.has(initiative)) {
          writeLock = false
          return { ok: false, message: 'This initiative is no longer shown. Read again.' }
        }

        const dir = known.get(initiative)!

        try {
          // The folder and those above it are still plain folders: a link is never read through
          if (!plainChain(dir)) {
            return { ok: false, message: 'The initiative folder is gone.' }
          }

          // Fresh read
          const folder = readFolder(dir, cache)
          const views = buildViews([folder], null)
          if (views.length === 0) {
            return { ok: false, message: 'This initiative cannot be read right now.' }
          }

          const view = views[0]
          if (view.writable === 'unreadable') {
            return { ok: false, message: 'Not saved: initiative.md cannot be read now.' }
          }
          if (view.writable === 'closing') {
            return { ok: false, message: 'This initiative is closing: new items go to the next initiative.' }
          }
          if (view.writable === 'newer schema') {
            return { ok: false, message: 'This initiative needs a newer Craftar Initiatives.' }
          }
          // paused is writable, so continue

          // Create backlog item
          return createBacklog(dir, text, link, getClock())
        } finally {
          writeLock = false
        }
      }
    )
  )

  // Handler: ini.priority.move
  disposables.push(
    orca.panels.handle(
      'ini.priority.move',
      async (input) => {
        const { initiative, ref, how, shown } = (input ?? {}) as { initiative?: string; ref?: string; how?: string; shown?: string | null }

        // Validate how
        if (how !== 'up' && how !== 'down' && how !== 'first') {
          const err = new Error('Invalid how parameter') as Error & { code: string }
          err.code = 'invalid_params'
          throw err
        }

        // Validate shown
        if (shown !== null && (typeof shown !== 'string' || Buffer.byteLength(shown, 'utf8') > 262144)) {
          const err = new Error('Invalid shown parameter') as Error & { code: string }
          err.code = 'invalid_params'
          throw err
        }

        // Lock check
        if (writeLock) {
          return { ok: false, message: 'Another save is running.' }
        }

        // Check known
        if (typeof initiative !== 'string' || !known.has(initiative)) {
          return { ok: false, message: 'This initiative is no longer shown. Read again.' }
        }

        const dir = known.get(initiative)!

        // Validate ref pattern
        if (typeof ref !== 'string' || !REF_PATTERN.test(ref)) {
          return { ok: false, message: 'This item cannot be moved.' }
        }

        writeLock = true
        try {
          // The folder and those above it are still plain folders: a link is never read through
          if (!plainChain(dir)) {
            return { ok: false, message: 'The initiative folder is gone.' }
          }

          // Fresh read
          const folder = readFolder(dir, cache)
          const views = buildViews([folder], null)
          if (views.length === 0) {
            return { ok: false, message: 'This initiative cannot be read right now.' }
          }

          const view = views[0]

          // A half written priority.md: its last good read is shown, and the order waits for it
          if (view.priorityStale) {
            return { ok: false, message: 'Not moved: priority.md is being written.' }
          }

          // Check priorityWritable
          if (!view.priorityWritable) {
            if (view.writable === 'unreadable') {
              return { ok: false, message: 'Not saved: initiative.md cannot be read now.' }
            }
            if (view.writable === 'closing') {
              return { ok: false, message: 'This initiative is closing: new items go to the next initiative.' }
            }
            if (view.writable === 'newer schema') {
              return { ok: false, message: 'This initiative needs a newer Craftar Initiatives.' }
            }
            return { ok: false, message: 'The order cannot be changed here.' }
          }

          // Check if any listed ref points to an unreadable file (exists but cannot be read)
          // A file that doesn't exist at all (reason: 'not found') is ok to drop.
          if (folder.ok) {
            const unreadableFiles = new Set(
              folder.unreadable
                .filter((u) => u.reason !== 'not found')
                .map((u) => u.file)
            )
            for (const r of folder.priority.refs) {
              const filePath = `${r.folder}/${r.id}.md`
              if (unreadableFiles.has(filePath) || unreadableFiles.has(`${r.folder}/`)) {
                return { ok: false, message: 'Not moved: a listed item cannot be read now.' }
              }
            }
          }

          // Check ref is a movable row
          const priorityRow = view.priority.find((r) => r.ref === ref)
          if (!priorityRow || !priorityRow.movable) {
            return { ok: false, message: 'This item cannot be moved.' }
          }

          // Get movable refs order
          const order = view.priority.filter((r) => r.movable).map((r) => r.ref)
          const nextOrder = moveRef(order, ref as Ref, how)

          // Replace priority
          const result = replacePriority(dir, shown ?? null, nextOrder, getClock())
          if (result.ok) {
            return { ok: true }
          }
          if (result.changed) {
            return { ok: false, changed: true, message: 'The order changed since it was shown. This is the new one.' }
          }
          return { ok: false, message: result.message }
        } finally {
          writeLock = false
        }
      }
    )
  )

  // Command: craftar-initiatives.open
  disposables.push(
    orca.commands.register('craftar-initiatives.open', async () => {
      try {
        await openOwnPanel(run, ownKey)
        return 'Opened.'
      } catch {
        return 'Could not open the panel.'
      }
    })
  )
}

export function deactivate(): void {
  // Nothing to clean up: state is in memory only
}
