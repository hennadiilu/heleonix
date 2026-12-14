const HANDLERS = ["click", "input", "change", "keydown", "focus", "blur", "submit"]

const REFLECTED: Readonly<Record<string, string>> = {
  id: "id",
  title: "title",
  type: "type",
  placeholder: "placeholder",
  value: "value",
  tabIndex: "tabindex",
  htmlFor: "for",
}

const BOOLEANS: Readonly<Record<string, string>> = {
  disabled: "disabled",
  readOnly: "readonly",
  checked: "checked",
  hidden: "hidden",
}

export class FakeText {
  public readonly nodeType = 3

  public parentNode: FakeElement | null = null

  public constructor(public data: string) {}

  public get nodeValue(): string {
    return this.data
  }

  public set nodeValue(value: string) {
    this.data = value
  }
}

// An element whose IDL properties read and write the attributes they reflect,
// so it holds what a browser holds for a page parsed from the same markup: a
// live `value` the client sets is the `value` attribute such a page starts with,
// and a textarea's value is its text.
export class FakeElement {
  [property: string]: unknown

  public readonly nodeType = 1

  public parentNode: FakeElement | null = null

  public readonly childNodes: (FakeElement | FakeText)[] = []

  public readonly attributes = new Map<string, string>()

  public readonly classes = new Set<string>()

  public readonly styles = new Map<string, string>()

  public readonly listeners = new Map<string, Set<(event: unknown) => void>>()

  public readonly listenerOptions = new Map<(event: unknown) => void, unknown>()

  public readonly classList = {
    add: (...names: string[]): void => names.forEach((name) => this.classes.add(name)),
    remove: (name: string): void => void this.classes.delete(name),
  }

  public readonly style = {
    setProperty: (name: string, value: string): void => void this.styles.set(name, value),
    removeProperty: (name: string): void => void this.styles.delete(name),
  }

  public constructor(public readonly tagName: string) {}

  public get children(): FakeElement[] {
    return this.childNodes.filter((child): child is FakeElement => child instanceof FakeElement)
  }

  public get nextSibling(): FakeElement | FakeText | null {
    const siblings = this.parentNode?.childNodes ?? []

    return siblings[siblings.indexOf(this) + 1] ?? null
  }

  public get firstChild(): FakeElement | FakeText | null {
    return this.childNodes[0] ?? null
  }

  public get lastChild(): FakeElement | FakeText | null {
    return this.childNodes[this.childNodes.length - 1] ?? null
  }

  public get firstElementChild(): FakeElement | null {
    return this.children[0] ?? null
  }

  public get nextElementSibling(): FakeElement | null {
    const siblings = this.parentNode?.children ?? []

    return siblings[siblings.indexOf(this) + 1] ?? null
  }

  public get textContent(): string {
    return this.childNodes.map((child) => (child instanceof FakeText ? child.data : child.textContent)).join("")
  }

  public get className(): string {
    return [...this.classes].join(" ")
  }

  public set textContent(value: string | null) {
    for (const child of this.childNodes.splice(0)) {
      child.parentNode = null
    }

    if (value) {
      this.appendText(value)
    }
  }

  public set className(value: string) {
    this.setAttribute("class", value)
  }

  // Attributes, classes, styles and children; what was set only as a property stays behind.
  public cloneNode(deep: boolean): FakeElement {
    const copy = new FakeElement(this.tagName)

    this.attributes.forEach((value, name) => copy.attributes.set(name, value))
    this.classes.forEach((name) => copy.classes.add(name))
    this.styles.forEach((value, name) => copy.styles.set(name, value))

    for (const child of deep ? this.childNodes : []) {
      const childCopy = child instanceof FakeText ? new FakeText(child.data) : child.cloneNode(true)

      childCopy.parentNode = copy
      copy.childNodes.push(childCopy)
    }

    return copy
  }

  // Nothing is laid out here: every element sits at the origin, sized nothing.
  public getBoundingClientRect(): { top: number; left: number; bottom: number; right: number } {
    return { top: 0, left: 0, bottom: 0, right: 0 }
  }

  public appendChild(node: FakeElement | FakeText): void {
    node.parentNode?.removeChild(node)

    this.childNodes.push(node)
    node.parentNode = this
  }

  public insertBefore(node: FakeElement, before: FakeElement | null): void {
    node.parentNode?.removeChild(node)

    this.childNodes.splice(before ? this.childNodes.indexOf(before) : this.childNodes.length, 0, node)
    node.parentNode = this
  }

  public removeChild(node: FakeElement | FakeText): void {
    this.childNodes.splice(this.childNodes.indexOf(node), 1)
    node.parentNode = null
  }

  public setAttribute(name: string, value: string): void {
    const attribute = name.toLowerCase()

    if (attribute === "class") {
      this.classes.clear()

      for (const token of value.split(/\s+/).filter(Boolean)) {
        this.classes.add(token)
      }
    } else {
      this.attributes.set(attribute, value)
    }
  }

  public removeAttribute(name: string): void {
    const attribute = name.toLowerCase()

    if (attribute === "class") {
      this.classes.clear()
    } else {
      this.attributes.delete(attribute)
    }
  }

  public addEventListener(event: string, handler: (event: unknown) => void, options?: unknown): void {
    let listeners = this.listeners.get(event)

    if (!listeners) {
      listeners = new Set()
      this.listeners.set(event, listeners)
    }

    listeners.add(handler)
    this.listenerOptions.set(handler, options)
  }

  public removeEventListener(event: string, handler: (event: unknown) => void): void {
    this.listeners.get(event)?.delete(handler)
    this.listenerOptions.delete(handler)
  }

  // Dispatches an event at this element, reaching every listener from the top
  // down, as a capturing one is reached; the fields are those of the event.
  public dispatch(type: string, fields: Record<string, unknown> = {}, bubbles = true): void {
    const path: FakeElement[] = [this]

    for (let node = this.parentNode; node; node = node.parentNode) {
      path.push(node)
    }

    const event = { type, bubbles, ...fields, composedPath: () => [...path] }

    for (let index = path.length - 1; index >= 0; index--) {
      for (const listener of path[index].listeners.get(type) ?? []) {
        listener(event)
      }
    }
  }

  private appendText(data: string): void {
    const text = new FakeText(data)

    text.parentNode = this
    this.childNodes.push(text)
  }
}

for (const event of HANDLERS) {
  Object.defineProperty(FakeElement.prototype, `on${event}`, {
    get: () => null,
    set: () => {},
  })
}

for (const [property, attribute] of Object.entries(REFLECTED)) {
  Object.defineProperty(FakeElement.prototype, property, {
    get(this: FakeElement): string {
      return this.attributes.get(attribute) ?? ""
    },
    set(this: FakeElement, value: unknown): void {
      if (property === "value" && this.tagName === "textarea") {
        this.textContent = String(value)
      } else {
        this.setAttribute(attribute, String(value))
      }
    },
  })
}

for (const [property, attribute] of Object.entries(BOOLEANS)) {
  Object.defineProperty(FakeElement.prototype, property, {
    get(this: FakeElement): boolean {
      return this.attributes.has(attribute)
    },
    set(this: FakeElement, value: unknown): void {
      if (value) {
        this.setAttribute(attribute, "")
      } else {
        this.removeAttribute(attribute)
      }
    },
  })
}

// The sheet a browser parses for a style element: it refuses a rule it cannot
// parse - here, one using an unknown pseudo-element - and a position past its
// rules, and parses the element's text anew, dropping what it refuses, once the
// text changes.
export class FakeStyleSheet {
  private rules: { cssText: string }[] = []

  private text = ""

  public constructor(private readonly owner?: FakeElement) {}

  public get cssRules(): { cssText: string }[] {
    this.parseText()

    return this.rules
  }

  // Whether the rules stand for the element's text, parsed from it.
  public get isParsedFromText(): boolean {
    this.parseText()

    return this.text !== ""
  }

  public insertRule(rule: string, index: number): number {
    if (rule.includes("::-unknown") || index > this.cssRules.length) {
      throw new SyntaxError(`cannot insert ${rule} at ${index}`)
    }

    this.cssRules.splice(index, 0, { cssText: rule })

    return index
  }

  public deleteRule(index: number): void {
    if (index >= this.cssRules.length) {
      throw new RangeError(`no rule at ${index}`)
    }

    this.cssRules.splice(index, 1)
  }

  private parseText(): void {
    const text = this.owner?.textContent ?? ""

    if (text === this.text) {
      return
    }

    const rules: string[] = []
    let depth = 0
    let start = 0

    for (let i = 0; i < text.length; i++) {
      if (text[i] === "{") {
        depth++
      } else if (text[i] === "}" && --depth === 0) {
        rules.push(text.slice(start, i + 1).trim())
        start = i + 1
      }
    }

    this.text = text
    this.rules = rules.filter((rule) => !rule.includes("::-unknown")).map((cssText) => ({ cssText }))
  }
}

export class FakeDocument {
  public readonly body = new FakeElement("body")

  public querySelector(selector: string): FakeElement | null {
    return selector === "body" ? this.body : null
  }

  public createElement(tag: string): FakeElement {
    const element = new FakeElement(tag.toLowerCase())

    if (element.tagName === "style") {
      element.sheet = new FakeStyleSheet(element)
    }

    return element
  }

  public createTextNode(data: string): FakeText {
    return new FakeText(data)
  }
}
