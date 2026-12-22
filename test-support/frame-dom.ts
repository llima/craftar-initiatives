// The few DOM calls the panel page makes, and Orca's global `orca`, for tests that run in Node.
// Based on the Craftar Graph pattern. No em dash or en dash.

/** Whether the first tag holding `attr` in `html` carries `disabled`. */
function disabledIn(html: string, attr: string): boolean {
  const at = html.indexOf(attr)
  if (at < 0) return false
  const tag = html.slice(html.lastIndexOf('<', at), html.indexOf('>', at) + 1)
  return /\sdisabled[\s>]/.test(tag)
}

export class El {
  id = ''
  tagName = 'DIV'
  className = ''
  style: Record<string, string> = {}
  dataset: Record<string, string> = {}
  kids: El[] = []
  textContent = ''
  private html = ''
  /** Tag attributes from parsing, for getAttribute. */
  attrs: Record<string, string> = {}
  /** Setting the HTML makes fresh child elements, as a real DOM does: the caches are dropped. */
  get innerHTML(): string {
    return this.html
  }
  set innerHTML(v: string) {
    this.html = v
    this.forget()
  }
  /** Drop the child elements made from the earlier HTML. */
  forget(): void {
    this.childCache.clear()
    this.allCache.clear()
  }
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
  // Cache for child elements queried with querySelector
  private childCache: Map<string, El> = new Map()
  private allCache: Map<string, El[]> = new Map()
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
    this.attrs[name] = value
    // Sync hidden attribute
    if (name === 'hidden') this.hidden = true
    // Sync data-* attributes
    if (name.startsWith('data-')) {
      this.dataset[name.slice(5)] = value
    }
  }
  getAttribute(name: string): string | null {
    if (name === 'id') return this.id || this.attrs['id'] || null
    if (name in this.attrs) return this.attrs[name]
    return null
  }
  contains(): boolean {
    return false
  }
  addEventListener(name: string, f: (e: unknown) => void): void {
    if (!this.on[name]) this.on[name] = []
    this.on[name].push(f)
  }
  /** The text of this element and all below it, as a real textContent reads. */
  text(): string {
    return this.textContent + this.kids.map((k) => k.text()).join('')
  }
  setPointerCapture(): void {}
  releasePointerCapture(): void {}
  cloneNode(): El {
    return new El()
  }
  querySelector(selector: string): El | null {
    // Check cache first
    const key = `${selector}\0${this.innerHTML}`
    if (this.childCache.has(key)) {
      return this.childCache.get(key)!
    }

    // Basic selector support for id and data-* attributes
    const idMatch = selector.match(/^#(.+)$/)
    if (idMatch && this.innerHTML.includes(`id="${idMatch[1]}"`)) {
      const el = new El()
      el.id = idMatch[1]
      el.innerHTML = this.innerHTML  // Pass down innerHTML for nested queries
      this.childCache.set(key, el)
      return el
    }
    // Support [data-name="value"] or [data-name] (without value)
    const dataMatch = selector.match(/^\[data-(\w+)(?:="([^"]*)")?\]$/)
    if (dataMatch) {
      const [, name, value] = dataMatch
      if (value !== undefined) {
        // Attribute with value
        if (this.innerHTML.includes(`data-${name}="${value}"`)) {
          const el = new El()
          el.dataset[name] = value
          el.disabled = disabledIn(this.innerHTML, `data-${name}="${value}"`)
          el.innerHTML = this.innerHTML  // Pass down innerHTML for nested queries
          this.childCache.set(key, el)
          return el
        }
      } else {
        // Attribute without value
        const pattern = new RegExp(`data-${name}(?:="[^"]*"|\\s|>)`)
        if (pattern.test(this.innerHTML)) {
          const el = new El()
          el.dataset[name] = ''
          el.disabled = disabledIn(this.innerHTML, `data-${name}`)
          el.innerHTML = this.innerHTML
          this.childCache.set(key, el)
          return el
        }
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
        el.innerHTML = this.innerHTML
        this.childCache.set(key, el)
        return el
      }
    }
    // Support for textarea and input[type="url"]
    if (selector === 'textarea') {
      if (this.innerHTML.includes('<textarea')) {
        const el = new El()
        el.tagName = 'TEXTAREA'
        el.innerHTML = this.innerHTML
        this.childCache.set(key, el)
        return el
      }
    }
    if (selector === 'input[type="url"]') {
      if (this.innerHTML.includes('type="url"')) {
        const el = new El()
        el.tagName = 'INPUT'
        el.type = 'url'
        el.innerHTML = this.innerHTML
        this.childCache.set(key, el)
        return el
      }
    }
    return null
  }
  querySelectorAll(selector: string): El[] {
    // [data-name]: one element per tag carrying it, with every data-* attribute of that tag,
    // the same elements for the same HTML, so a test reaches the listeners the page attached
    const dataMatch = selector.match(/^\[data-(\w+)\]$/)
    if (!dataMatch) return []
    const key = `all:${selector}\0${this.innerHTML}`
    const cached = this.allCache.get(key)
    if (cached) return cached
    const els: El[] = []
    for (const tag of this.innerHTML.matchAll(new RegExp(`<(\\w+)[^>]*\\sdata-${dataMatch[1]}(?:="[^"]*")?[^>]*>`, 'g'))) {
      const el = new El()
      el.tagName = tag[1].toUpperCase()
      // Parse all attributes from the tag for getAttribute
      for (const [, attr, val] of tag[0].matchAll(/(\w[\w-]*)="([^"]*)"/g)) {
        el.attrs[attr] = val
        if (attr.startsWith('data-')) el.dataset[attr.slice(5)] = val
        if (attr === 'aria-pressed') el.attrs['aria-pressed'] = val
      }
      el.disabled = /\sdisabled[\s>]/.test(tag[0])
      if (/\shidden[\s>]/.test(tag[0])) el.hidden = true
      els.push(el)
    }
    this.allCache.set(key, els)
    return els
  }
  getBoundingClientRect() {
    return { top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 }
  }
  focusOptions?: { preventScroll?: boolean }
  focus(options?: { preventScroll?: boolean }): void {
    // Set document.activeElement to this element
    const doc = (globalThis as Record<string, unknown>).document as { activeElement: El | null } | undefined
    if (doc) doc.activeElement = this
    this.focusOptions = options
  }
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
  /** A key pressed on the page: what listens on the document hears it. */
  pressKey: (key: string, target?: { tagName: string }) => void
}

export type FrameOptions = {
  /** What `orca.document` is, for an editor's page; a panel has none. */
  document?: unknown
}

/** Puts a frame's globals in place for `run`, as Orca does before it imports an editor's entry. */
export async function withFrame(
  request: OrcaPanelRequest,
  run: (frame: Frame) => Promise<void>,
  options: FrameOptions = {}
): Promise<void> {
  const g = globalThis as Record<string, unknown>
  const before = { orca: g.orca, document: g.document, window: g.window, CSS: g.CSS }
  const head = new El()
  const body = new El()
  const found = new Map<string, El>()
  /** The innerHTML of #content when each element in `found` was made. */
  const foundContentHtml = new Map<string, string>()
  const timers: Frame['timers'] = []
  const timeouts: Frame['timeouts'] = []
  let timeoutId = 1
  // Handlers registered with orca.plugin.on (worker bridge)
  const pluginOn: OrcaOn = []
  // Handlers registered with orca.on (frame events from Orca)
  const frameOn: OrcaOn = []
  const getElementById = (id: string): El | null => {
    // The panel draws into #content, so an id may live in the shell or in the content drawn
    const contentHtml = found.get('content')?.innerHTML ?? ''
    const html = body.innerHTML + contentHtml
    if (!html.includes(`id="${id}"`)) return null
    // If the id is not in the shell and the content HTML changed, make a new element
    const inShell = body.innerHTML.includes(`id="${id}"`)
    if (found.has(id) && !inShell && foundContentHtml.get(id) !== contentHtml) {
      found.delete(id)
    }
    if (!found.has(id)) {
      const el = new El()
      el.id = id
      // Parse attributes from the tag that holds this id
      const pattern = new RegExp(`<(\\w+)[^>]*\\sid="${id}"[^>]*>`)
      const match = pattern.exec(html)
      if (match) {
        el.tagName = match[1].toUpperCase()
        // Parse all attributes from the tag
        for (const [, attr, val] of match[0].matchAll(/(\w[\w-]*)="([^"]*)"/g)) {
          el.attrs[attr] = val
          if (attr.startsWith('data-')) el.dataset[attr.slice(5)] = val
        }
        if (/\shidden[\s>]/.test(match[0])) el.hidden = true
        if (/\sdisabled[\s>]/.test(match[0])) el.disabled = true
      }
      found.set(id, el)
      foundContentHtml.set(id, contentHtml)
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
      el.tagName = tag.toUpperCase()
      return el
    },
    createTextNode: (text: string) => {
      const el = new El()
      el.tagName = '#text'
      el.textContent = text
      return el
    },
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
    ...(options.document === undefined ? {} : { document: options.document }),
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
      pressKey: (key, target = { tagName: 'BODY' }) => {
        for (const f of docListeners.keydown ?? []) f({ key, target, preventDefault: () => {} })
      },
    })
  } finally {
    // The page is hidden before it goes, so that no refresh of its outlives the frame
    visibility.state = 'hidden'
    for (const f of docListeners.visibilitychange ?? []) f({})
    Object.assign(g, before)
  }
}
