// Read initiative folders with the last good read cache (Spec 66, sections 4, 5.2, 5.3, 11).
import { lstatSync, readdirSync, readFileSync } from 'node:fs'
import { join, basename, dirname, sep } from 'node:path'
import { parse, isInteger, isTimestamp, isDate, momentOf, MAX_BYTES, type Value } from './grammar'

// Patterns
/** An initiative folder's name, unanchored, for a pattern of a whole path. */
export const INITIATIVE_FOLDER = '\\d{4}-\\d{2}-\\d{2}-[a-z0-9][a-z0-9-]{0,63}'
const INITIATIVE_FOLDER_RE = new RegExp(`^${INITIATIVE_FOLDER}$`)
export const ENTITY_ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/
const PRIORITY_REF_RE = /^- (demands|backlog)\/([a-z0-9][a-z0-9-]{0,63})$/

// Cache: keyed by absolute file path, value is the entity
export type Cache = Map<string, unknown>

export type Unreadable = { file: string; reason: string }

export type Initiative = {
  id: string
  dir: string
  schema: number
  title: string
  date: string
  state: 'open' | 'paused' | 'closing'
  run?: string
  updated?: string
  body: string
  stale: boolean
  readOnly: false | 'newer schema'
}

/** On whom an item waits (`user`, `fronts/<id>` or a third party's name) and since when (Spec 66, section 5.5). */
export type WaitKeys = { waitsOn?: string; waitsSince?: string }

export type Front = WaitKeys & {
  id: string
  title: string
  state: 'queued' | 'running' | 'waiting' | 'done' | 'parked'
  agent?: string
  work: string[]
  body: string
  stale: boolean
}

export type Demand = WaitKeys & {
  id: string
  title: string
  front: string
  state: 'queued' | 'running' | 'done' | 'dropped'
  proof?: string
  delivered?: string
  from?: string
  link?: string
  created?: string
  body: string
  stale: boolean
}

export type Plan = WaitKeys & {
  id: string
  title: string
  demand: string
  state: 'draft' | 'running' | 'done' | 'dropped'
  proof?: string
  delivered?: string
  body: string
  stale: boolean
}

export type Backlog = {
  id: string
  state: 'new' | 'seen'
  source: 'plugin' | 'coordinator'
  created: string
  link?: string
  title?: string
  schema: number
  body: string
  stale: boolean
}

export type Priority = {
  refs: { folder: 'demands' | 'backlog'; id: string }[]
  text: string | null
  writable: boolean
  updated?: string
  by?: string
  stale: boolean
}

export type Folder =
  | {
      id: string
      dir: string
      ok: true
      initiative: Initiative
      fronts: Front[]
      demands: Demand[]
      plans: Plan[]
      backlog: Backlog[]
      priority: Priority
      unreadable: Unreadable[]
    }
  | { id: string; dir: string; ok: false; unreadable: Unreadable[] }

// Known schema version
const KNOWN_SCHEMA = 1

// State sets per entity type
const INITIATIVE_STATES = new Set(['open', 'paused', 'closing'])
const FRONT_STATES = new Set(['queued', 'running', 'waiting', 'done', 'parked'])
const DEMAND_STATES = new Set(['queued', 'running', 'done', 'dropped'])
const PLAN_STATES = new Set(['draft', 'running', 'done', 'dropped'])
const BACKLOG_STATES = new Set(['new', 'seen'])
const BACKLOG_SOURCES = new Set(['plugin', 'coordinator'])
const PRIORITY_BY = new Set(['plugin', 'coordinator'])

// Helper: check if a path exists, is not a symlink, and is a directory
function isRealDirectory(path: string): boolean {
  try {
    const stat = lstatSync(path)
    return stat.isDirectory() && !stat.isSymbolicLink()
  } catch {
    return false
  }
}

/**
 * The initiative folder, `initiatives/` and `docs/` above it are each a plain folder, none a link.
 * A press checks this before its fresh read, so a folder swapped for a link is never read through.
 */
export function plainChain(dir: string): boolean {
  const initiatives = dirname(dir)
  return isRealDirectory(dir) && isRealDirectory(initiatives) && isRealDirectory(dirname(initiatives))
}

/** An unreadable entry that may be an item: not a file that is gone, nor a name that is not an id. */
export function mayHoldAnItem(u: Unreadable): boolean {
  return u.reason !== 'not found' && u.reason !== 'bad id'
}

// Helper: check if a path exists and is a regular file (not a symlink)
export function isRealFile(path: string): { ok: true; size: number } | { ok: false; reason: string } {
  try {
    const stat = lstatSync(path)
    if (stat.isSymbolicLink() || !stat.isFile()) {
      return { ok: false, reason: 'not a plain file' }
    }
    if (stat.size > MAX_BYTES) {
      return { ok: false, reason: 'too large' }
    }
    return { ok: true, size: stat.size }
  } catch {
    return { ok: false, reason: 'not found' }
  }
}

// Helper: get string value from keys
function getString(keys: Map<string, Value>, key: string): string | undefined {
  const v = keys.get(key)
  return typeof v === 'string' ? v : undefined
}

// Helper: get array value from keys
function getArray(keys: Map<string, Value>, key: string): string[] | undefined {
  const v = keys.get(key)
  return Array.isArray(v) ? v : undefined
}

// Helper: check link starts with http:// or https://
function isHttpLink(v: string | undefined): v is string {
  return typeof v === 'string' && (v.startsWith('http://') || v.startsWith('https://'))
}

// Helper: a string that says something, trimmed
function getText(keys: Map<string, Value>, key: string): string | undefined {
  return getString(keys, key)?.trim() || undefined
}

// Helper: the keys of a wait. A value of another shape is left out: it never makes a file unreadable
function waitKeys(keys: Map<string, Value>): WaitKeys {
  const waitsOn = getText(keys, 'waits-on')
  if (waitsOn === undefined) return {}
  const waitsSince = getString(keys, 'waits-since')
  return momentOf(waitsSince) ? { waitsOn, waitsSince } : { waitsOn }
}

// Read a file and parse it, returning the entity or an error
type ReadResult<T> =
  | { ok: true; entity: T }
  | { ok: false; reason: string; content: string | null }

function readInitiativeFile(
  filePath: string,
  id: string,
  dir: string
): ReadResult<Initiative> {
  const fileCheck = isRealFile(filePath)
  if (!fileCheck.ok) {
    return { ok: false, reason: fileCheck.reason, content: null }
  }

  let content: string
  try {
    content = readFileSync(filePath, 'utf8')
  } catch {
    return { ok: false, reason: 'read error', content: null }
  }

  const parsed = parse(content)
  if (!parsed.ok) {
    return { ok: false, reason: parsed.reason, content }
  }

  const { keys, body } = parsed

  // schema: must be an integer
  const schemaStr = getString(keys, 'schema')
  if (!isInteger(schemaStr)) {
    return { ok: false, reason: schemaStr === undefined ? 'missing schema' : 'bad schema', content }
  }
  const schema = parseInt(schemaStr, 10)
  if (schema < 1) {
    return { ok: false, reason: 'bad schema', content }
  }

  // kind: must be 'initiative'
  const kind = getString(keys, 'kind')
  if (kind !== 'initiative') {
    return { ok: false, reason: kind === undefined ? 'missing kind' : 'kind is not initiative', content }
  }

  // title: required, non-empty string
  const title = getString(keys, 'title')
  if (!title) {
    return { ok: false, reason: 'missing title', content }
  }

  // date: required, must be a date
  const date = getString(keys, 'date')
  if (!isDate(date)) {
    return { ok: false, reason: 'missing date', content }
  }

  // state: required, must be in INITIATIVE_STATES
  const state = getString(keys, 'state')
  if (!state) {
    return { ok: false, reason: 'missing state', content }
  }
  if (!INITIATIVE_STATES.has(state)) {
    return { ok: false, reason: `bad state ${state}`, content }
  }

  // Optional: run, updated
  const run = getString(keys, 'run')
  const updated = getString(keys, 'updated')

  const entity: Initiative = {
    id,
    dir,
    schema,
    title,
    date,
    state: state as Initiative['state'],
    body,
    stale: false,
    readOnly: schema > KNOWN_SCHEMA ? 'newer schema' : false,
  }
  if (run !== undefined) entity.run = run
  if (isTimestamp(updated)) entity.updated = updated

  return { ok: true, entity }
}

function readFrontFile(filePath: string, id: string): ReadResult<Front> {
  const fileCheck = isRealFile(filePath)
  if (!fileCheck.ok) {
    return { ok: false, reason: fileCheck.reason, content: null }
  }

  let content: string
  try {
    content = readFileSync(filePath, 'utf8')
  } catch {
    return { ok: false, reason: 'read error', content: null }
  }

  const parsed = parse(content)
  if (!parsed.ok) {
    return { ok: false, reason: parsed.reason, content }
  }

  const { keys, body } = parsed

  // kind: must be 'front'
  const kind = getString(keys, 'kind')
  if (kind !== 'front') {
    return { ok: false, reason: kind === undefined ? 'missing kind' : 'kind is not front', content }
  }

  // title: required, non-empty string
  const title = getString(keys, 'title')
  if (!title) {
    return { ok: false, reason: 'missing title', content }
  }

  // state: required, must be in FRONT_STATES
  const state = getString(keys, 'state')
  if (!state) {
    return { ok: false, reason: 'missing state', content }
  }
  if (!FRONT_STATES.has(state)) {
    return { ok: false, reason: `bad state ${state}`, content }
  }

  // Optional: agent, work
  const agent = getString(keys, 'agent')
  const workArray = getArray(keys, 'work')

  const entity: Front = {
    ...waitKeys(keys),
    id,
    title,
    state: state as Front['state'],
    work: workArray ?? [],
    body,
    stale: false,
  }
  if (agent !== undefined) entity.agent = agent

  return { ok: true, entity }
}

function readDemandFile(filePath: string, id: string): ReadResult<Demand> {
  const fileCheck = isRealFile(filePath)
  if (!fileCheck.ok) {
    return { ok: false, reason: fileCheck.reason, content: null }
  }

  let content: string
  try {
    content = readFileSync(filePath, 'utf8')
  } catch {
    return { ok: false, reason: 'read error', content: null }
  }

  const parsed = parse(content)
  if (!parsed.ok) {
    return { ok: false, reason: parsed.reason, content }
  }

  const { keys, body } = parsed

  // kind: must be 'demand'
  const kind = getString(keys, 'kind')
  if (kind !== 'demand') {
    return { ok: false, reason: kind === undefined ? 'missing kind' : 'kind is not demand', content }
  }

  // title: required, non-empty string
  const title = getString(keys, 'title')
  if (!title) {
    return { ok: false, reason: 'missing title', content }
  }

  // front: required, string (an id)
  const front = getString(keys, 'front')
  if (!front) {
    return { ok: false, reason: 'missing front', content }
  }

  // state: required, must be in DEMAND_STATES
  const state = getString(keys, 'state')
  if (!state) {
    return { ok: false, reason: 'missing state', content }
  }
  if (!DEMAND_STATES.has(state)) {
    return { ok: false, reason: `bad state ${state}`, content }
  }

  // proof: required when state is 'done' or 'dropped'
  const proof = getString(keys, 'proof')
  if ((state === 'done' || state === 'dropped') && !proof) {
    return { ok: false, reason: 'missing proof', content }
  }

  // Optional: from, link, created
  const from = getString(keys, 'from')
  const link = getString(keys, 'link')
  const created = getString(keys, 'created')

  const entity: Demand = {
    ...waitKeys(keys),
    id,
    title,
    front,
    state: state as Demand['state'],
    body,
    stale: false,
  }
  if (proof !== undefined) entity.proof = proof
  const delivered = getText(keys, 'delivered')
  if (delivered !== undefined) entity.delivered = delivered
  if (from !== undefined) entity.from = from
  if (isHttpLink(link)) entity.link = link
  if (isTimestamp(created)) entity.created = created

  return { ok: true, entity }
}

function readPlanFile(filePath: string, id: string): ReadResult<Plan> {
  const fileCheck = isRealFile(filePath)
  if (!fileCheck.ok) {
    return { ok: false, reason: fileCheck.reason, content: null }
  }

  let content: string
  try {
    content = readFileSync(filePath, 'utf8')
  } catch {
    return { ok: false, reason: 'read error', content: null }
  }

  const parsed = parse(content)
  if (!parsed.ok) {
    return { ok: false, reason: parsed.reason, content }
  }

  const { keys, body } = parsed

  // kind: must be 'plan'
  const kind = getString(keys, 'kind')
  if (kind !== 'plan') {
    return { ok: false, reason: kind === undefined ? 'missing kind' : 'kind is not plan', content }
  }

  // title: required, non-empty string
  const title = getString(keys, 'title')
  if (!title) {
    return { ok: false, reason: 'missing title', content }
  }

  // demand: required, string (an id)
  const demand = getString(keys, 'demand')
  if (!demand) {
    return { ok: false, reason: 'missing demand', content }
  }

  // state: required, must be in PLAN_STATES
  const state = getString(keys, 'state')
  if (!state) {
    return { ok: false, reason: 'missing state', content }
  }
  if (!PLAN_STATES.has(state)) {
    return { ok: false, reason: `bad state ${state}`, content }
  }

  // proof: required when state is 'done' or 'dropped'
  const proof = getString(keys, 'proof')
  if ((state === 'done' || state === 'dropped') && !proof) {
    return { ok: false, reason: 'missing proof', content }
  }

  const entity: Plan = {
    ...waitKeys(keys),
    id,
    title,
    demand,
    state: state as Plan['state'],
    body,
    stale: false,
  }
  if (proof !== undefined) entity.proof = proof
  const delivered = getText(keys, 'delivered')
  if (delivered !== undefined) entity.delivered = delivered

  return { ok: true, entity }
}

function readBacklogFile(filePath: string, id: string): ReadResult<Backlog> {
  const fileCheck = isRealFile(filePath)
  if (!fileCheck.ok) {
    return { ok: false, reason: fileCheck.reason, content: null }
  }

  let content: string
  try {
    content = readFileSync(filePath, 'utf8')
  } catch {
    return { ok: false, reason: 'read error', content: null }
  }

  const parsed = parse(content)
  if (!parsed.ok) {
    return { ok: false, reason: parsed.reason, content }
  }

  const { keys, body } = parsed

  // schema: must be an integer
  const schemaStr = getString(keys, 'schema')
  if (!isInteger(schemaStr)) {
    return { ok: false, reason: schemaStr === undefined ? 'missing schema' : 'bad schema', content }
  }
  const schema = parseInt(schemaStr, 10)
  if (schema < 1) {
    return { ok: false, reason: 'bad schema', content }
  }

  // kind: must be 'backlog'
  const kind = getString(keys, 'kind')
  if (kind !== 'backlog') {
    return { ok: false, reason: kind === undefined ? 'missing kind' : 'kind is not backlog', content }
  }

  // state: required, must be in BACKLOG_STATES
  const state = getString(keys, 'state')
  if (!state) {
    return { ok: false, reason: 'missing state', content }
  }
  if (!BACKLOG_STATES.has(state)) {
    return { ok: false, reason: `bad state ${state}`, content }
  }

  // source: required, must be in BACKLOG_SOURCES
  const source = getString(keys, 'source')
  if (!source) {
    return { ok: false, reason: 'missing source', content }
  }
  if (!BACKLOG_SOURCES.has(source)) {
    return { ok: false, reason: `bad source ${source}`, content }
  }

  // created: required, must be a timestamp
  const created = getString(keys, 'created')
  if (!isTimestamp(created)) {
    return { ok: false, reason: 'missing created', content }
  }

  // Optional: link, title
  const link = getString(keys, 'link')
  const title = getString(keys, 'title')

  const entity: Backlog = {
    id,
    state: state as Backlog['state'],
    source: source as Backlog['source'],
    created,
    schema,
    body,
    stale: false,
  }
  if (isHttpLink(link)) entity.link = link
  // title: at most 120 characters
  if (title !== undefined && title.length <= 120) entity.title = title

  return { ok: true, entity }
}

type PriorityReadResult =
  | { ok: true; entity: Priority }
  | { ok: false; reason: string; content: string | null }

function readPriorityFile(filePath: string): PriorityReadResult {
  const fileCheck = isRealFile(filePath)
  if (!fileCheck.ok) {
    if (fileCheck.reason === 'not found') {
      // Missing file: default priority
      return {
        ok: true,
        entity: { refs: [], text: null, writable: true, stale: false },
      }
    }
    return { ok: false, reason: fileCheck.reason, content: null }
  }

  let content: string
  try {
    content = readFileSync(filePath, 'utf8')
  } catch {
    return { ok: false, reason: 'read error', content: null }
  }

  const parsed = parse(content)
  if (!parsed.ok) {
    return { ok: false, reason: parsed.reason, content }
  }

  const { keys, body } = parsed

  // schema: must be an integer
  const schemaStr = getString(keys, 'schema')
  if (!isInteger(schemaStr)) {
    return { ok: false, reason: schemaStr === undefined ? 'missing schema' : 'bad schema', content }
  }
  const schema = parseInt(schemaStr, 10)
  if (schema < 1) {
    return { ok: false, reason: 'bad schema', content }
  }

  // kind: must be 'priority'
  const kind = getString(keys, 'kind')
  if (kind !== 'priority') {
    return { ok: false, reason: kind === undefined ? 'missing kind' : 'kind is not priority', content }
  }

  // updated: required, must be a timestamp
  const updated = getString(keys, 'updated')
  if (!isTimestamp(updated)) {
    return { ok: false, reason: 'missing updated', content }
  }

  // by: required, must be in PRIORITY_BY
  const by = getString(keys, 'by')
  if (!by) {
    return { ok: false, reason: 'missing by', content }
  }
  if (!PRIORITY_BY.has(by)) {
    return { ok: false, reason: `bad by ${by}`, content }
  }

  // Parse refs from body
  const refs: { folder: 'demands' | 'backlog'; id: string }[] = []
  const seen = new Set<string>()
  for (const rawLine of body.split('\n')) {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine
    const match = line.match(PRIORITY_REF_RE)
    if (match) {
      const folder = match[1] as 'demands' | 'backlog'
      const id = match[2]
      const key = `${folder}/${id}`
      if (!seen.has(key)) {
        seen.add(key)
        refs.push({ folder, id })
      }
    }
  }

  const entity: Priority = {
    refs,
    text: content,
    writable: schema <= KNOWN_SCHEMA,
    updated,
    by,
    stale: false,
  }

  return { ok: true, entity }
}

// Read entities from a subfolder
function readEntities<T>(
  initDir: string,
  subfolderName: string,
  cache: Cache,
  readFn: (filePath: string, id: string) => ReadResult<T>,
  unreadable: Unreadable[]
): T[] {
  const subfolderPath = join(initDir, subfolderName)
  if (!isRealDirectory(subfolderPath)) {
    // Absent is fine; anything else in its place (a link, a file) is told, never read through
    try {
      lstatSync(subfolderPath)
      unreadable.push({ file: `${subfolderName}/`, reason: 'not a plain folder' })
    } catch {
      // absent
    }
    return []
  }

  const entities: T[] = []
  let entries: string[]
  try {
    entries = readdirSync(subfolderPath)
  } catch {
    unreadable.push({ file: `${subfolderName}/`, reason: 'cannot be listed' })
    return []
  }

  for (const entry of entries) {
    // Ignore names starting with . or not ending in .md
    if (entry.startsWith('.') || !entry.endsWith('.md')) {
      continue
    }

    const id = entry.slice(0, -3) // Remove .md
    const filePath = join(subfolderPath, entry)
    const relPath = `${subfolderName}/${entry}`

    // Check id pattern
    if (!ENTITY_ID_RE.test(id)) {
      unreadable.push({ file: relPath, reason: 'bad id' })
      continue
    }

    const result = readFn(filePath, id)
    if (result.ok) {
      cache.set(filePath, result.entity)
      entities.push(result.entity)
    } else {
      // Check cache for stale entity
      const cached = cache.get(filePath)
      if (cached) {
        const staleEntity = { ...(cached as T), stale: true }
        entities.push(staleEntity)
      } else {
        unreadable.push({ file: relPath, reason: result.reason })
      }
    }
  }

  // Remove deleted files from cache
  for (const cachedPath of cache.keys()) {
    if (cachedPath.startsWith(subfolderPath + sep)) {
      const entry = cachedPath.slice(subfolderPath.length + 1)
      if (!entries.includes(entry)) {
        cache.delete(cachedPath)
      }
    }
  }

  // Sort by id
  entities.sort((a, b) => {
    const aId = (a as { id: string }).id
    const bId = (b as { id: string }).id
    return aId.localeCompare(bId)
  })

  return entities
}

export function readFolder(dir: string, cache: Cache): Folder {
  const id = basename(dir)
  const unreadable: Unreadable[] = []

  // Read initiative.md
  const initiativePath = join(dir, 'initiative.md')
  const initiativeResult = readInitiativeFile(initiativePath, id, dir)

  if (!initiativeResult.ok) {
    // Check cache for stale initiative
    const cached = cache.get(initiativePath) as Initiative | undefined
    if (cached) {
      // Return with stale initiative
      const staleInitiative = { ...cached, stale: true }
      cache.set(initiativePath, staleInitiative)

      const fronts = readEntities(dir, 'fronts', cache, readFrontFile, unreadable)
      const demands = readEntities(dir, 'demands', cache, readDemandFile, unreadable)
      const plans = readEntities(dir, 'plans', cache, readPlanFile, unreadable)
      const backlog = readEntities(dir, 'backlog', cache, readBacklogFile, unreadable)
      const priorityResult = readPriorityWithCache(dir, cache, unreadable)

      return {
        id,
        dir,
        ok: true,
        initiative: staleInitiative,
        fronts,
        demands,
        plans,
        backlog,
        priority: priorityResult,
        unreadable,
      }
    }

    // No cached initiative: return ok: false
    return {
      id,
      dir,
      ok: false,
      unreadable: [{ file: 'initiative.md', reason: initiativeResult.reason }],
    }
  }

  cache.set(initiativePath, initiativeResult.entity)

  const fronts = readEntities(dir, 'fronts', cache, readFrontFile, unreadable)
  const demands = readEntities(dir, 'demands', cache, readDemandFile, unreadable)
  const plans = readEntities(dir, 'plans', cache, readPlanFile, unreadable)
  const backlog = readEntities(dir, 'backlog', cache, readBacklogFile, unreadable)
  const priorityResult = readPriorityWithCache(dir, cache, unreadable)

  return {
    id,
    dir,
    ok: true,
    initiative: initiativeResult.entity,
    fronts,
    demands,
    plans,
    backlog,
    priority: priorityResult,
    unreadable,
  }
}

function readPriorityWithCache(
  dir: string,
  cache: Cache,
  unreadable: Unreadable[]
): Priority {
  const priorityPath = join(dir, 'priority.md')
  const result = readPriorityFile(priorityPath)

  if (result.ok) {
    if (result.entity.text !== null) {
      // File exists and was read successfully
      cache.set(priorityPath, result.entity)
    } else {
      // File does not exist: remove from cache if present
      cache.delete(priorityPath)
    }
    return result.entity
  }

  // Check cache for stale priority
  const cached = cache.get(priorityPath) as Priority | undefined
  if (cached) {
    return { ...cached, stale: true }
  }

  // Unreadable with no cache
  unreadable.push({ file: 'priority.md', reason: result.reason })
  return {
    refs: [],
    text: result.content,
    writable: false,
    stale: false,
  }
}

export function readRoot(root: string, cache: Cache): Folder[] {
  const docsPath = join(root, 'docs')
  if (!isRealDirectory(docsPath)) {
    return []
  }

  const initiativesPath = join(docsPath, 'initiatives')
  if (!isRealDirectory(initiativesPath)) {
    return []
  }

  let entries: string[]
  try {
    entries = readdirSync(initiativesPath)
  } catch {
    return []
  }

  const folders: Folder[] = []

  for (const entry of entries) {
    // Ignore names starting with .
    if (entry.startsWith('.')) {
      continue
    }

    // Check folder name pattern
    if (!INITIATIVE_FOLDER_RE.test(entry)) {
      continue
    }

    const folderPath = join(initiativesPath, entry)

    // Must be a real directory (not a symlink)
    if (!isRealDirectory(folderPath)) {
      continue
    }

    const folder = readFolder(folderPath, cache)
    folders.push(folder)
  }

  // Sort by folder name descending (newest first)
  folders.sort((a, b) => b.id.localeCompare(a.id))

  return folders
}
