// Craftar Initiatives worker: reads initiatives and handles panel requests.
// Writes nothing but backlog items and priority.md.
import type { OrcaWorkerApi, Disposable } from 'orca/worker'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { basename, join } from 'node:path'
import {
  findOrcaCli,
  makeCliRunner,
  readWorktrees,
  openOwnPanel,
  openOwnScreen,
  ownPluginKey,
  type CliRunner,
  type RawWorktree,
} from './orca-cli'
import { readRoot, readFolder, plainChain, mayHoldAnItem, isRealFile, type Cache, type Folder } from './folder'
import { ENTITY_ID_RE } from './grammar'
import { buildViews, moveRef, type View, type Ref } from './view'
import { mainCheckout, findRoot, workItem, focusFrom, holder, type Focus } from './locate'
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

// PanelView is a View with dir, every item's body and every absent optional key removed,
// plus priorityText: string | null. A body is sent alone, when the screen asks for it.
type PanelView = Omit<View, 'dir'> & { priorityText: string | null }

/** Remove undefined keys from an object recursively, to produce clean JSON.
 *  Also removes 'dir', so no answer holds an absolute path, and 'body', which no page draws from a
 *  read: Orca limits an answer's size. */
function stripForPage<T>(obj: T): T {
  if (obj === null || typeof obj !== 'object') return obj
  if (Array.isArray(obj)) return obj.map(stripForPage) as T
  const result: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined && k !== 'dir' && k !== 'body') {
      result[k] = stripForPage(v)
    }
  }
  return result as T
}

/** Convert a View to a PanelView (remove dir and bodies, strip undefined, add priorityText). */
function toPanelView(view: View, priorityText: string | null): PanelView {
  const { dir, ...rest } = view
  return stripForPage({ ...rest, priorityText })
}

/** Ref pattern: ^(demands|backlog)/[a-z0-9][a-z0-9-]{0,63}$ */
const REF_PATTERN = /^(demands|backlog)\/[a-z0-9][a-z0-9-]{0,63}$/

/** What the screen may ask the text of: the initiative itself, or an item by its folder and id. */
type TextRef = { folder: 'fronts' | 'demands' | 'plans' | 'backlog'; id: string } | 'initiative'

function textRef(ref: unknown): TextRef | null {
  if (typeof ref !== 'string') return null
  if (ref === 'initiative') return ref
  const at = ref.indexOf('/')
  const folder = ref.slice(0, at)
  const id = ref.slice(at + 1)
  if (folder !== 'fronts' && folder !== 'demands' && folder !== 'plans' && folder !== 'backlog') return null
  return ENTITY_ID_RE.test(id) ? { folder, id } : null
}

export default function activate(orca: OrcaWorkerApi): void {
  const disposables: Disposable[] = []

  // State in memory only
  const cache: Cache = new Map()
  let known: Map<string, string> = new Map() // initiative id -> dir, as the last read showed them
  let readsStarted = 0
  let lastShown = 0
  let writeLock = false
  let opening = false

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
      const mine = ++readsStarted
      await loadSettings()

      /** What this read shows is what a press may name, unless a read started later has already ended. */
      const show = (dirs: Map<string, string>): void => {
        if (mine < lastShown) return
        lastShown = mine
        known = dirs
      }
      const none = (worktree: string | null, message: string) => {
        show(new Map())
        return { state: 'none', worktree, refreshSeconds, message }
      }

      // 1. Read workspace context
      let ctx: { workspaceId?: unknown; branch?: string; displayName?: string } | null
      try {
        ctx = await orca.host.call('workspace.readContext')
      } catch {
        ctx = null
      }

      if (ctx === null) {
        return none(null, 'No workspace in focus.')
      }

      const name = typeof ctx.displayName === 'string' ? ctx.displayName : null

      // 2. Read worktrees. A failure forgets nothing: another page may still show what it read, and
      // every press checks the folder again.
      let rows: RawWorktree[]
      try {
        rows = await readWorktrees(run)
      } catch {
        return { state: 'error', refreshSeconds, message: 'Could not read the workspaces from Orca.' }
      }

      // 3. Find focus
      const focus = focusFrom(rows, ctx.workspaceId, ctx.branch)
      if (focus === null) {
        return none(name, 'This workspace is not a local folder.')
      }

      // 4. Find root
      const m = mainCheckout(focus.path)
      const root = findRoot(focus.path, m, getHome())
      if (root === null) {
        return none(name, 'No initiative for this worktree. A coordinator opens one in docs/initiatives/.')
      }

      // 5. Read folders and build views
      const folders = readRoot(root, cache)
      const wi = workItem(root, m, focus.branch)
      const views = buildViews(folders, wi)

      if (views.length === 0) {
        return none(name, 'No initiative for this worktree. A coordinator opens one in docs/initiatives/.')
      }

      // 6. Build the panel views, and remember what they show
      const shownDirs = new Map<string, string>()
      const panelViews: PanelView[] = []
      for (const v of views) {
        shownDirs.set(v.id, v.dir)

        // Get priorityText from the folder
        const folder = folders.find((f) => f.id === v.id)
        const priorityText = folder?.ok ? folder.priority.text : null

        panelViews.push(toPanelView(v, priorityText))
      }

      show(shownDirs)
      return {
        state: 'ok',
        worktree: name,
        refreshSeconds,
        views: panelViews,
      }
    })
  )

  // Handler: ini.text, the text of one item the screen opened. It reads, and writes nothing.
  disposables.push(
    orca.panels.handle('ini.text', async (input) => {
      const { initiative, ref } = (input ?? {}) as { initiative?: unknown; ref?: unknown }
      const dir = typeof initiative === 'string' ? known.get(initiative) : undefined
      if (dir === undefined) {
        return { ok: false, message: 'This initiative is no longer shown. Read again.' }
      }
      const wanted = textRef(ref)
      if (wanted === null) {
        return { ok: false, message: 'This item is not shown here.' }
      }
      // The folder and those above it are still plain folders: a link is never read through
      if (!plainChain(dir)) {
        return { ok: false, message: 'The initiative folder is gone.' }
      }

      const folder = readFolder(dir, cache)
      if (!folder.ok) {
        return { ok: false, message: 'This initiative cannot be read right now.' }
      }
      const items: { id: string; body: string; stale: boolean }[] =
        wanted === 'initiative' ? [folder.initiative] : folder[wanted.folder]
      const item = wanted === 'initiative' ? items[0] : items.find((i) => i.id === wanted.id)
      if (item) {
        return { ok: true, text: item.body, stale: item.stale }
      }
      const places = wanted === 'initiative' ? [] : [`${wanted.folder}/`, `${wanted.folder}/${wanted.id}.md`]
      if (folder.unreadable.some((u) => places.includes(u.file) && mayHoldAnItem(u))) {
        return { ok: false, message: 'This item cannot be read right now.' }
      }
      return { ok: false, message: 'This item is no longer there.' }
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

          // Anything under demands/ or backlog/ that cannot be read may hold a listed item's place
          // (its own file, its folder, or the demand a listed backlog item was turned into): the
          // order waits, so no item is dropped from priority.md. A file that does not exist may go,
          // and a file whose name is not an id is no item at all (Spec 66 section 4).
          if (folder.ok && folder.unreadable.some((u) => mayHoldAnItem(u) && /^(demands|backlog)\//.test(u.file))) {
            return { ok: false, message: 'Not moved: a listed item cannot be read now.' }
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

  // Handler: ini.screen.open, the panel's Open screen. It asks Orca to show the initiative's own
  // initiative.md in this plugin's editor, and writes nothing.
  disposables.push(
    orca.panels.handle('ini.screen.open', async (input) => {
      const { initiative } = (input ?? {}) as { initiative?: unknown }
      const dir = typeof initiative === 'string' ? known.get(initiative) : undefined
      if (dir === undefined) {
        return { ok: false, message: 'This initiative is no longer shown. Read again.' }
      }
      if (!plainChain(dir)) {
        return { ok: false, message: 'The initiative folder is gone.' }
      }
      const file = join(dir, 'initiative.md')
      if (!isRealFile(file).ok) {
        return { ok: false, message: 'initiative.md cannot be read right now.' }
      }
      if (opening) {
        return { ok: false, message: 'The screen is already opening.' }
      }
      opening = true
      try {
        let rows: RawWorktree[]
        try {
          rows = await readWorktrees(run)
        } catch {
          return { ok: false, message: 'Could not read the workspaces from Orca.' }
        }
        const at = holder(rows, file)
        if (at === null) {
          return { ok: false, message: 'No open workspace on this computer holds this initiative.' }
        }
        // Orca brings that workspace into focus, and the screen shows the initiatives of the one in focus
        const root = findRoot(at, mainCheckout(at), getHome())
        if (root === null || join(root, 'docs', 'initiatives', basename(dir)) !== dir) {
          return { ok: false, message: 'Orca would open this file in a workspace that does not show this initiative. Open its own repository in Orca first.' }
        }
        await openOwnScreen(run, ownKey, file)
        return { ok: true }
      } catch {
        // Orca's words may name the path
        return { ok: false, message: 'Orca did not open the screen.' }
      } finally {
        opening = false
      }
    })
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
