// The few DOM calls the panel page makes, and Orca's global `orca`, for tests that run in Node.
// Based on the Craftar Graph pattern. No em dash or en dash.

export class El {
  id = ''
  tagName = 'DIV'
  className = ''
  style: Record<string, string> = {}
  dataset: Record<string, string> = {}
  kids: El[] = []
  textContent = ''
  innerHTML = ''
  value = ''
  clientWidth = 0
  clientHeight = 0
  scrollTop = 0
  hidden = false
  disabled = false
  maxLength = 0
  type = ''
  placeholder = ''
  selectionStart = 0
  selectionEnd = 0
  onclick: (() => void) | null = null
  classList = { add: () => {}, remove: () => {}, toggle: () => false, contains: () => false }
  on: Record<string, ((e: unknown) => void)[]> = {}
  get firstChild(): El | null {
    return this.kids[0] ?? null
  }
  get firstElementChild(): El | null {
    const tag = this.kids[0] ? null : /^\s*<\w+([^>]*)>/.exec(this.innerHTML)
    if (!tag) return this.kids[0] ?? null
    const el = new El()
    el.innerHTML = this.innerHTML
    el.className = /class="([^"]*)"/.exec(tag[1])?.[1] ?? ''
    for (const [, name, value] of tag[1].matchAll(/data-(\w+)="([^"]*)"/g)) el.dataset[name] = value
    return el
  }
  get content(): El {
    const c = new El()
    c.innerHTML = this.innerHTML
    return c
  }
  find(test: (e: El) => boolean): El | null {
    for (const k of this.kids) {
      const hit = test(k) ? k : k.find(test)
      if (hit) return hit
    }
    return null
  }
  get nextSibling(): El | null {
    return null
  }
  appendChild(k: El): El {
    this.kids.push(k)
    return k
  }
  append(...k: El[]): void {
    this.kids.push(...k)
  }
  replaceChildren(...k: El[]): void {
    this.kids = k
  }
  removeChild(k: El): El {
    this.kids = this.kids.filter((x) => x !== k)
    return k
  }
  setAttribute(name: string, value: string): void {
    if (name === 'id') this.id = value
  }
  getAttribute(name: string): string | null {
    if (name === 'id') return this.id || null
    return null
  }
  contains(): boolean {
    return false
  }
  addEventListener(name: string, f: (e: unknown) => void): void {
    if (!this.on[name]) this.on[name] = []
    this.on[name].push(f)
  }
  setPointerCapture(): void {}
  releasePointerCapture(): void {}
  cloneNode(): El {
    return new El()
  }
  querySelector(selector: string): El | null {
    // Basic selector support for id and data-* attributes
    const idMatch = selector.match(/^#(.+)$/)
    if (idMatch && this.innerHTML.includes(`id="${idMatch[1]}"`)) {
      const el = new El()
      el.id = idMatch[1]
      return el
    }
    const dataMatch = selector.match(/^\[data-(\w+)="([^"]*)"\]$/)
    if (dataMatch) {
      const [, name, value] = dataMatch
      if (this.innerHTML.includes(`data-${name}="${value}"`)) {
        const el = new El()
        el.dataset[name] = value
        return el
      }
    }
    // Support for tag names and attribute selectors
    const tagAttrMatch = selector.match(/^(\w+)\[([^=]+)(?:="([^"]*)")?\]$/)
    if (tagAttrMatch) {
      const [, _tag, attr, attrValue] = tagAttrMatch
      const pattern = attrValue !== undefined
        ? new RegExp(`<\\w+[^>]*${attr}="${attrValue}"[^>]*>`)
        : new RegExp(`<\\w+[^>]*${attr}[^>]*>`)
      if (pattern.test(this.innerHTML)) {
        const el = new El()
        if (attr.startsWith('data-')) {
          el.dataset[attr.slice(5)] = attrValue || ''
        }
        return el
      }
    }
    // Support for textarea and input[type="url"]
    if (selector === 'textarea') {
      if (this.innerHTML.includes('<textarea')) {
        const el = new El()
        el.tagName = 'TEXTAREA'
        return el
      }
    }
    if (selector === 'input[type="url"]') {
      if (this.innerHTML.includes('type="url"')) {
        const el = new El()
        el.tagName = 'INPUT'
        el.type = 'url'
        return el
      }
    }
    return null
  }
  querySelectorAll(selector: string): El[] {
    const els: El[] = []
    // Basic support for [data-*] selectors
    const dataMatch = selector.match(/^\[data-(\w+)\]$/)
    if (dataMatch) {
      const name = dataMatch[1]
      const regex = new RegExp(`data-${name}="([^"]*)"`, 'g')
      for (const match of this.innerHTML.matchAll(regex)) {
        const el = new El()
        el.dataset[name] = match[1]
        els.push(el)
      }
    }
    return els
  }
  getBoundingClientRect() {
    return { top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 }
  }
  focus(): void {}
  blur(): void {}
}

export type OrcaPanelRequest = (name: string, input: unknown) => Promise<unknown>
export type OrcaOn = { event: string; handler: () => void }[]

export type Frame = {
  head: El
  body: El
  byId: (id: string) => El
  timers: { run: () => void; ms: number }[]
  timeouts: { run: () => void; ms: number; id: number }[]
  clearTimeoutById: (id: number) => void
  /** Fire an event through orca.on (Orca's frame events). */
  postFrameEvent: (event: string) => void
  /** Fire an event through orca.plugin.on (worker bridge events). */
  postPluginEvent: (event: string) => void
  visibility: { state: 'visible' | 'hidden' }
}

/** Puts a frame's globals in place for `run`, as Orca does before it imports an editor's entry. */
export async function withFrame(
  request: OrcaPanelRequest,
  run: (frame: Frame) => Promise<void>
): Promise<void> {
  const g = globalThis as Record<string, unknown>
  const before = { orca: g.orca, document: g.document, window: g.window, CSS: g.CSS }
  const head = new El()
  const body = new El()
  const found = new Map<string, El>()
  const timers: Frame['timers'] = []
  const timeouts: Frame['timeouts'] = []
  let timeoutId = 1
  // Handlers registered with orca.plugin.on (worker bridge)
  const pluginOn: OrcaOn = []
  // Handlers registered with orca.on (frame events from Orca)
  const frameOn: OrcaOn = []

  const getElementById = (id: string): El | null => {
    if (!body.innerHTML.includes(`id="${id}"`)) return null
    if (!found.has(id)) {
      const el = new El()
      el.id = id
      found.set(id, el)
    }
    return found.get(id)!
  }

  const visibility = { state: 'visible' as 'visible' | 'hidden' }

  const docListeners: Record<string, ((e: unknown) => void)[]> = {}
  g.document = {
    head,
    body,
    activeElement: null,
    get visibilityState() {
      return visibility.state
    },
    querySelectorAll: (selector: string) => body.querySelectorAll(selector),
    querySelector: (selector: string) => body.querySelector(selector),
    createElement: (tag: string) => {
      const el = new El()
      if (tag === 'style') el.textContent = ''
      return el
    },
    createTextNode: () => new El(),
    getElementById,
    addEventListener: (event: string, handler: (e: unknown) => void) => {
      if (!docListeners[event]) docListeners[event] = []
      docListeners[event].push(handler)
    },
    hasFocus: () => true,
  }
  Object.defineProperty(g.document, 'visibilityState', {
    get: () => visibility.state,
  })
  g.CSS = { escape: (x: string) => x }
  g.window = {
    setInterval: (f: () => void, ms: number) => {
      timers.push({ run: f, ms })
      return timers.length
    },
    setTimeout: (f: () => void, ms: number) => {
      const id = timeoutId++
      timeouts.push({ run: f, ms, id })
      return id
    },
    clearTimeout: (id: number) => {
      const idx = timeouts.findIndex((t) => t.id === id)
      if (idx !== -1) timeouts.splice(idx, 1)
    },
    addEventListener: () => {},
  }
  g.orca = {
    // orca.on: Orca's frame events (workspace.changed, theme, etc.)
    on: (event: string, handler: () => void) => {
      frameOn.push({ event, handler })
      return () => {
        const idx = frameOn.findIndex((o) => o.event === event && o.handler === handler)
        if (idx !== -1) frameOn.splice(idx, 1)
      }
    },
    plugin: {
      request,
      // orca.plugin.on: worker bridge events (what the worker posts)
      on: (event: string, handler: () => void) => {
        pluginOn.push({ event, handler })
        return () => {
          const idx = pluginOn.findIndex((o) => o.event === event && o.handler === handler)
          if (idx !== -1) pluginOn.splice(idx, 1)
        }
      },
    },
  }

  try {
    await run({
      head,
      body,
      byId: (id) => getElementById(id)!,
      timers,
      timeouts,
      clearTimeoutById: (id) => {
        const idx = timeouts.findIndex((t) => t.id === id)
        if (idx !== -1) timeouts.splice(idx, 1)
      },
      postFrameEvent: (event) => {
        for (const o of frameOn) {
          if (o.event === event) o.handler()
        }
      },
      postPluginEvent: (event) => {
        for (const o of pluginOn) {
          if (o.event === event) o.handler()
        }
      },
      visibility,
    })
  } finally {
    Object.assign(g, before)
  }
}
