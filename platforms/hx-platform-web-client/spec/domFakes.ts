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
  public parentNode: FakeElement | null = null

  public constructor(public readonly data: string) {}
}

// An element whose IDL properties read and write the attributes they reflect,
// so it holds what a browser holds for a page parsed from the same markup: a
// live `value` the client sets is the `value` attribute such a page starts with,
// and a textarea's value is its text.
export class FakeElement {
  [property: string]: unknown

  public parentNode: FakeElement | null = null

  public readonly childNodes: (FakeElement | FakeText)[] = []

  public readonly attributes = new Map<string, string>()

  public readonly classes = new Set<string>()

  public readonly styles = new Map<string, string>()

  public readonly listeners = new Map<string, Set<(event: unknown) => void>>()

  public readonly classList = {
    add: (name: string): void => void this.classes.add(name),
    remove: (name: string): void => void this.classes.delete(name),
  }

  public readonly style = {
    setProperty: (name: string, value: string): void => void this.styles.set(name, value),
    removeProperty: (name: string): void => void this.styles.delete(name),
  }

  public constructor(public readonly tagName: string) {}

  public get nextSibling(): FakeElement | FakeText | null {
    const siblings = this.parentNode?.childNodes ?? []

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

  public insertBefore(node: FakeElement, before: FakeElement | null): void {
    node.parentNode?.removeChild(node)

    this.childNodes.splice(before ? this.childNodes.indexOf(before) : this.childNodes.length, 0, node)
    node.parentNode = this
  }

  public removeChild(node: FakeElement): void {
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

  public addEventListener(event: string, handler: (event: unknown) => void): void {
    let listeners = this.listeners.get(event)

    if (!listeners) {
      listeners = new Set()
      this.listeners.set(event, listeners)
    }

    listeners.add(handler)
  }

  public removeEventListener(event: string, handler: (event: unknown) => void): void {
    this.listeners.get(event)?.delete(handler)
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

export class FakeDocument {
  public readonly body = new FakeElement("body")

  public querySelector(selector: string): FakeElement | null {
    return selector === "body" ? this.body : null
  }

  public createElement(tag: string): FakeElement {
    return new FakeElement(tag.toLowerCase())
  }
}
