// What a wait and a delivery look like (Spec 66, section 5.5): pure functions the panel and the screen share.
// No file access, no HTML: whoever draws these texts escapes them. No em dash or en dash anywhere.
import type { WaitKeys } from './folder'
import { momentOf } from './grammar'

type FrontFacts = WaitKeys & { id: string; title: string; state: string }
export type Fronts = readonly { front: FrontFacts }[]

export type Wait = {
  /** On the person, or on nobody the file names. */
  yours: boolean
  /** 'for you', 'for <a front's title>', 'for <a third party>', WITH_FRONT, or '' when the file does not say. */
  who: string
  /** ' since 14:20', ' since Dec 24', or ''. */
  since: string
}

export const WITH_FRONT = 'with its front'

const NAME_MAX = 60
// The contract's id. src/folder.ts has it too, but loads node:fs, which no page may
const FRONT_REF = /^fronts\/([a-z0-9][a-z0-9-]{0,63})$/
const FINISHED = new Set(['done', 'dropped'])

/** The time when it is today, else the day, both local. */
export function sinceText(at: string | undefined, now = new Date()): string {
  const then = momentOf(at)
  if (!then) return ''
  const two = (n: number): string => String(n).padStart(2, '0')
  return then.toDateString() === now.toDateString()
    ? ` since ${two(then.getHours())}:${two(then.getMinutes())}`
    : ` since ${then.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`
}

function named(fronts: Fronts, on: string): string {
  if (on === 'user') return 'you'
  const id = on.match(FRONT_REF)?.[1]
  if (id !== undefined) return fronts.find((f) => f.front.id === id)?.front.title ?? id
  const letters = [...on]
  return letters.length > NAME_MAX ? `${letters.slice(0, NAME_MAX - 1).join('')}\u2026` : on
}

function ownWait(fronts: Fronts, keys: WaitKeys): Wait | null {
  if (!keys.waitsOn) return null
  return { yours: keys.waitsOn === 'user', who: `for ${named(fronts, keys.waitsOn)}`, since: sinceText(keys.waitsSince) }
}

/** On whom a waiting front waits; null for a front in another state. */
export function frontWait(fronts: Fronts, front: FrontFacts): Wait | null {
  if (front.state !== 'waiting') return null
  return ownWait(fronts, front) ?? { yours: true, who: '', since: '' }
}

/** On whom a demand or a plan waits: by its own keys, else a running one waits with a front that waits. */
export function itemWait(fronts: Fronts, item: WaitKeys & { state: string }, frontId: string | undefined): Wait | null {
  if (FINISHED.has(item.state)) return null
  const own = ownWait(fronts, item)
  if (own || item.state !== 'running') return own
  const front = fronts.find((f) => f.front.id === frontId)?.front
  const wait = front ? frontWait(fronts, front) : null
  return wait && { yours: wait.yours, who: WITH_FRONT, since: '' }
}

/** Done, and waiting to be merged: the item itself is not finished. */
export function isDelivered(item: { state: string; delivered?: string }): boolean {
  return Boolean(item.delivered) && !FINISHED.has(item.state)
}

/** The word and the mark of a state: a wait on someone else than the person has a mark of its own. */
export function look(state: string, wait: Wait | null): { word: string; mark: string } {
  if (!wait) return { word: state, mark: state }
  return { word: 'waiting', mark: wait.yours ? 'waiting' : 'elsewhere' }
}
