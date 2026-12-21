// View model: pure functions over Folder data (Spec 66, sections 6, 7, 9).
// No file access, no Orca calls.
import { mayHoldAnItem, type Folder, type Initiative, type Front, type Demand, type Plan, type Backlog, type Priority, type Unreadable } from './folder'

export type Ref = `demands/${string}` | `backlog/${string}`

export type PriorityRow =
  | { ref: Ref; kind: 'demand'; id: string; title: string; state: string; movable: boolean; stale: boolean; via?: string }
  | { ref: Ref; kind: 'backlog'; id: string; title: string; state: 'new' | 'seen'; movable: true; stale: boolean }
  | { ref: Ref; kind: 'gone'; id: string; movable: false }
  | { ref: Ref; kind: 'unreadable'; id: string; file: string; movable: false }

export type View = {
  id: string
  dir: string
  ok: boolean
  initiative?: Initiative
  matchedFront: string | null
  writable: false | 'closing' | 'newer schema' | 'unreadable' | 'paused' | true
  priorityWritable: boolean
  /** priority.md is being written: the last good read is shown and moves wait */
  priorityStale: boolean
  fronts: { front: Front; matched: boolean; parallel: boolean; demands: { demand: Demand; plans: Plan[] }[] }[]
  noFront: { demand: Demand; plans: Plan[] }[]
  noDemand: Plan[]
  backlog: (Backlog & { label: string })[]
  priority: PriorityRow[]
  unreadable: Unreadable[]
}

// State order for sorting
const FRONT_STATE_ORDER: Record<Front['state'], number> = {
  running: 0,
  waiting: 1,
  queued: 2,
  done: 3,
  parked: 4,
}

const DEMAND_STATE_ORDER: Record<Demand['state'], number> = {
  running: 0,
  queued: 1,
  done: 2,
  dropped: 3,
}

const PLAN_STATE_ORDER: Record<Plan['state'], number> = {
  running: 0,
  draft: 1,
  done: 2,
  dropped: 3,
}

const BACKLOG_STATE_ORDER: Record<Backlog['state'], number> = {
  new: 0,
  seen: 1,
}

/**
 * Build the label for a backlog item.
 * Uses title if present and non-empty, else the first non-empty line of body (trimmed, max 120 chars).
 * Returns '(no text)' for an empty body.
 */
export function backlogLabel(b: { title?: string; body: string }): string {
  if (b.title && b.title.length > 0) {
    return b.title
  }
  const lines = b.body.split('\n')
  for (const line of lines) {
    const trimmed = line.trim()
    if (trimmed.length > 0) {
      return trimmed.length > 120 ? trimmed.slice(0, 120) : trimmed
    }
  }
  return '(no text)'
}

/**
 * Move a ref in the order array.
 * Returns a new array; the input is not mutated.
 */
export function moveRef(order: Ref[], ref: Ref, how: 'up' | 'down' | 'first'): Ref[] {
  const result = [...order]
  const idx = result.indexOf(ref)

  if (idx === -1) {
    return result
  }

  if (how === 'up') {
    if (idx === 0) return result
    ;[result[idx - 1], result[idx]] = [result[idx], result[idx - 1]]
  } else if (how === 'down') {
    if (idx === result.length - 1) return result
    ;[result[idx], result[idx + 1]] = [result[idx + 1], result[idx]]
  } else if (how === 'first') {
    if (idx === 0) return result
    result.splice(idx, 1)
    result.unshift(ref)
  }

  return result
}

/**
 * Compute the writable status for a view.
 */
function computeWritable(folder: Folder): View['writable'] {
  if (!folder.ok) {
    return 'unreadable'
  }
  if (folder.initiative.stale) {
    return 'unreadable'
  }
  if (folder.initiative.readOnly === 'newer schema') {
    return 'newer schema'
  }
  if (folder.initiative.state === 'closing') {
    return 'closing'
  }
  if (folder.initiative.state === 'paused') {
    return 'paused'
  }
  return true
}

/**
 * Sort fronts by state order, then by id.
 */
function sortFronts(fronts: Front[]): Front[] {
  return [...fronts].sort((a, b) => {
    const stateCompare = FRONT_STATE_ORDER[a.state] - FRONT_STATE_ORDER[b.state]
    if (stateCompare !== 0) return stateCompare
    return a.id.localeCompare(b.id)
  })
}

/**
 * Sort demands by state order, then by id.
 */
function sortDemands(demands: Demand[]): Demand[] {
  return [...demands].sort((a, b) => {
    const stateCompare = DEMAND_STATE_ORDER[a.state] - DEMAND_STATE_ORDER[b.state]
    if (stateCompare !== 0) return stateCompare
    return a.id.localeCompare(b.id)
  })
}

/**
 * Sort plans by state order, then by id.
 */
function sortPlans(plans: Plan[]): Plan[] {
  return [...plans].sort((a, b) => {
    const stateCompare = PLAN_STATE_ORDER[a.state] - PLAN_STATE_ORDER[b.state]
    if (stateCompare !== 0) return stateCompare
    return a.id.localeCompare(b.id)
  })
}

/**
 * Sort backlog by state order (new before seen), then by id.
 */
function sortBacklog(backlog: Backlog[]): Backlog[] {
  return [...backlog].sort((a, b) => {
    const stateCompare = BACKLOG_STATE_ORDER[a.state] - BACKLOG_STATE_ORDER[b.state]
    if (stateCompare !== 0) return stateCompare
    return a.id.localeCompare(b.id)
  })
}

/**
 * Find the matching front for a workItem in a list of fronts.
 * Returns the first front by id whose work array contains the workItem exactly.
 */
function findMatchingFront(fronts: Front[], workItem: string): string | null {
  const matches = fronts.filter((f) => f.work.includes(workItem))
  if (matches.length === 0) return null
  matches.sort((a, b) => a.id.localeCompare(b.id))
  return matches[0].id
}

/**
 * Build a single view from a folder.
 */
function buildView(
  folder: Folder,
  matchedFrontId: string | null
): View {
  const writable = computeWritable(folder)

  if (!folder.ok) {
    return {
      id: folder.id,
      dir: folder.dir,
      ok: false,
      matchedFront: null,
      writable,
      priorityWritable: false,
      priorityStale: false,
      fronts: [],
      noFront: [],
      noDemand: [],
      backlog: [],
      priority: [],
      unreadable: folder.unreadable,
    }
  }

  const { initiative, fronts, demands, plans, backlog, priority, unreadable } = folder

  // Build a set of front ids for lookup
  const frontIds = new Set(fronts.map((f) => f.id))

  // Build a set of demand ids for lookup
  const demandIds = new Set(demands.map((d) => d.id))

  // Count running fronts for parallel calculation
  const runningFrontCount = fronts.filter((f) => f.state === 'running').length

  // Sort and group fronts
  const sortedFronts = sortFronts(fronts)

  // Group demands by front
  const demandsByFront = new Map<string, Demand[]>()
  const orphanDemands: Demand[] = []
  for (const demand of demands) {
    if (frontIds.has(demand.front)) {
      const list = demandsByFront.get(demand.front) ?? []
      list.push(demand)
      demandsByFront.set(demand.front, list)
    } else {
      orphanDemands.push(demand)
    }
  }

  // Group plans by demand
  const plansByDemand = new Map<string, Plan[]>()
  const orphanPlans: Plan[] = []
  for (const plan of plans) {
    if (demandIds.has(plan.demand)) {
      const list = plansByDemand.get(plan.demand) ?? []
      list.push(plan)
      plansByDemand.set(plan.demand, list)
    } else {
      orphanPlans.push(plan)
    }
  }

  // Build fronts array with demands and plans
  const viewFronts = sortedFronts.map((front) => {
    const frontDemands = demandsByFront.get(front.id) ?? []
    const sortedDemands = sortDemands(frontDemands)
    return {
      front,
      matched: front.id === matchedFrontId,
      parallel: front.state === 'running' && runningFrontCount >= 2,
      demands: sortedDemands.map((demand) => ({
        demand,
        plans: sortPlans(plansByDemand.get(demand.id) ?? []),
      })),
    }
  })

  // Build noFront array
  const sortedOrphanDemands = sortDemands(orphanDemands)
  const noFront = sortedOrphanDemands.map((demand) => ({
    demand,
    plans: sortPlans(plansByDemand.get(demand.id) ?? []),
  }))

  // Build noDemand array
  const noDemand = sortPlans(orphanPlans)

  // Build backlog array with labels
  const sortedBacklog = sortBacklog(backlog)
  const viewBacklog = sortedBacklog.map((b) => ({
    ...b,
    label: backlogLabel(b),
  }))

  // Build priority array
  const priorityWritable = (writable === true || writable === 'paused') && priority.writable && !priority.stale
  const viewPriority = buildPriority(priority, demands, backlog, unreadable)

  return {
    id: folder.id,
    dir: folder.dir,
    ok: true,
    initiative,
    matchedFront: matchedFrontId,
    writable,
    priorityWritable,
    priorityStale: priority.stale,
    fronts: viewFronts,
    noFront,
    noDemand,
    backlog: viewBacklog,
    priority: viewPriority,
    unreadable,
  }
}

/**
 * Build the priority rows from the priority refs and the actual demands and backlog.
 */
function buildPriority(
  priority: Priority,
  demands: Demand[],
  backlog: Backlog[],
  unreadable: Unreadable[]
): PriorityRow[] {
  const result: PriorityRow[] = []
  // A listed item whose file, or whose folder, cannot be read: named by its file, never gone
  const fileOf = (folder: string, id: string): string | null => {
    const file = `${folder}/${id}.md`
    return unreadable.some((u) => u.file === file || u.file === `${folder}/`) ? file : null
  }
  const placed = new Set<string>() // Track placed refs

  // Build maps for quick lookup
  const demandMap = new Map(demands.map((d) => [d.id, d]))
  const backlogMap = new Map(backlog.map((b) => [b.id, b]))

  // Group demands by their `from` field
  const demandsByFrom = new Map<string, Demand[]>()
  for (const demand of demands) {
    if (demand.from) {
      const list = demandsByFrom.get(demand.from) ?? []
      list.push(demand)
      demandsByFrom.set(demand.from, list)
    }
  }

  // Step 1: Walk the listed refs in order
  for (const r of priority.refs) {
    const refStr: Ref = `${r.folder}/${r.id}`
    const badFile = fileOf(r.folder, r.id)

    if (placed.has(refStr)) {
      continue // Skip duplicates
    }

    if (r.folder === 'demands') {
      const demand = demandMap.get(r.id)
      if (demand) {
        placed.add(refStr)
        result.push({
          ref: refStr,
          kind: 'demand',
          id: demand.id,
          title: demand.title,
          state: demand.state,
          movable: demand.state !== 'done' && demand.state !== 'dropped',
          stale: demand.stale,
        })
      } else if (badFile) {
        placed.add(refStr)
        result.push({ ref: refStr, kind: 'unreadable', id: r.id, file: badFile, movable: false })
      } else {
        // Demand does not exist: gone row
        placed.add(refStr)
        result.push({
          ref: refStr,
          kind: 'gone',
          id: r.id,
          movable: false,
        })
      }
    } else if (r.folder === 'backlog') {
      const backlogItem = backlogMap.get(r.id)
      if (backlogItem) {
        // Backlog item exists: add it
        placed.add(refStr)
        result.push({
          ref: refStr,
          kind: 'backlog',
          id: backlogItem.id,
          title: backlogLabel(backlogItem),
          state: backlogItem.state,
          movable: true,
          stale: backlogItem.stale,
        })
      } else if (badFile) {
        placed.add(refStr)
        result.push({ ref: refStr, kind: 'unreadable', id: r.id, file: badFile, movable: false })
      } else {
        // Backlog item does not exist: triaged, expand to demands with this `from`
        const fromKey = `backlog/${r.id}`
        const triaged = demandsByFrom.get(fromKey) ?? []

        const demandsUnreadable = unreadable.some((u) => mayHoldAnItem(u) && u.file.startsWith('demands/'))
        if (triaged.length === 0 && demandsUnreadable) {
          // It may have become a demand that cannot be read now: say so, never gone, and name no
          // one file as the cause, since which demand it became is not known
          placed.add(refStr)
          result.push({ ref: refStr, kind: 'unreadable', id: r.id, file: 'demands/', movable: false })
        } else if (triaged.length === 0) {
          // No demands: gone row
          placed.add(refStr)
          result.push({
            ref: refStr,
            kind: 'gone',
            id: r.id,
            movable: false,
          })
        } else {
          // Sort triaged demands by created (ascending), then by id for those without created
          const withCreated = triaged.filter((d) => d.created !== undefined)
          const withoutCreated = triaged.filter((d) => d.created === undefined)

          withCreated.sort((a, b) => a.created!.localeCompare(b.created!))
          withoutCreated.sort((a, b) => a.id.localeCompare(b.id))

          const sortedTriaged = [...withCreated, ...withoutCreated]

          for (const demand of sortedTriaged) {
            const demandRef: Ref = `demands/${demand.id}`
            if (placed.has(demandRef)) continue
            placed.add(demandRef)
            result.push({
              ref: demandRef,
              kind: 'demand',
              id: demand.id,
              title: demand.title,
              state: demand.state,
              movable: demand.state !== 'done' && demand.state !== 'dropped',
              stale: demand.stale,
              via: fromKey,
            })
          }
        }
      }
    }
  }

  // Step 2: Add unlisted items in creation order
  // Items with created first, by created ascending then ref; then items without created, by ref
  type Unlisted = { ref: Ref; created?: string; item: Demand | Backlog }
  const unlisted: Unlisted[] = []

  for (const demand of demands) {
    const ref: Ref = `demands/${demand.id}`
    if (!placed.has(ref)) {
      unlisted.push({ ref, created: demand.created, item: demand })
    }
  }

  for (const b of backlog) {
    const ref: Ref = `backlog/${b.id}`
    if (!placed.has(ref)) {
      unlisted.push({ ref, created: b.created, item: b })
    }
  }

  // Sort: items with created first (by created asc, then ref), then without created (by ref)
  const withCreated = unlisted.filter((u) => u.created !== undefined)
  const withoutCreated = unlisted.filter((u) => u.created === undefined)

  withCreated.sort((a, b) => {
    const cmp = a.created!.localeCompare(b.created!)
    if (cmp !== 0) return cmp
    return a.ref.localeCompare(b.ref)
  })

  withoutCreated.sort((a, b) => a.ref.localeCompare(b.ref))

  const sortedUnlisted = [...withCreated, ...withoutCreated]

  for (const u of sortedUnlisted) {
    if ('state' in u.item && (u.item.state === 'new' || u.item.state === 'seen')) {
      // Backlog item
      const b = u.item as Backlog
      result.push({
        ref: u.ref,
        kind: 'backlog',
        id: b.id,
        title: backlogLabel(b),
        state: b.state,
        movable: true,
        stale: b.stale,
      })
    } else {
      // Demand
      const d = u.item as Demand
      result.push({
        ref: u.ref,
        kind: 'demand',
        id: d.id,
        title: d.title,
        state: d.state,
        movable: d.state !== 'done' && d.state !== 'dropped',
        stale: d.stale,
      })
    }
  }

  return result
}

/**
 * Build views from folders.
 * Order: by initiative.date descending, then folder id descending; ok:false sorts by folder id.
 * The view holding the matched front (if any) moves first.
 */
export function buildViews(folders: Folder[], workItem: string | null): View[] {
  // First, find which initiative has a matched front (only one)
  let matchedFolderId: string | null = null
  let matchedFrontIdByFolder = new Map<string, string | null>()

  if (workItem !== null) {
    // Sort folders by date desc, then id desc to determine priority
    const sortedForMatch = [...folders].sort((a, b) => {
      const dateA = a.ok ? a.initiative.date : ''
      const dateB = b.ok ? b.initiative.date : ''
      const dateCmp = dateB.localeCompare(dateA)
      if (dateCmp !== 0) return dateCmp
      return b.id.localeCompare(a.id)
    })

    for (const folder of sortedForMatch) {
      if (!folder.ok) continue
      const matchedFrontId = findMatchingFront(folder.fronts, workItem)
      if (matchedFrontId !== null) {
        matchedFolderId = folder.id
        matchedFrontIdByFolder.set(folder.id, matchedFrontId)
        break
      }
    }
  }

  // Sort folders: by date desc, then id desc
  const sorted = [...folders].sort((a, b) => {
    const dateA = a.ok ? a.initiative.date : ''
    const dateB = b.ok ? b.initiative.date : ''
    const dateCmp = dateB.localeCompare(dateA)
    if (dateCmp !== 0) return dateCmp
    return b.id.localeCompare(a.id)
  })

  // Build views
  const views = sorted.map((folder) => {
    const matchedFrontId = matchedFrontIdByFolder.get(folder.id) ?? null
    return buildView(folder, matchedFrontId)
  })

  // Move the view with matched front to first position
  if (matchedFolderId !== null) {
    const idx = views.findIndex((v) => v.id === matchedFolderId)
    if (idx > 0) {
      const [matched] = views.splice(idx, 1)
      views.unshift(matched)
    }
  }

  return views
}
