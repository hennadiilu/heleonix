import { Errors } from "@heleonix/hx-core"
import type { HeleonixError } from "@heleonix/hx-core"
import { WebAppHost } from "@heleonix/hx-platform-web"

class FakeStyle {
  public readonly props = new Map<string, string>()

  public setProperty(name: string, value: string): void {
    this.props.set(name, value)
  }

  public removeProperty(name: string): void {
    this.props.delete(name)
  }
}

class FakeNode {
  public textContent: string | null = null

  public parent: FakeElement | undefined

  public remove(): void {
    this.parent?.children.splice(this.parent.children.indexOf(this), 1)

    this.parent = undefined
  }
}

class FakeElement extends FakeNode {
  public readonly style = new FakeStyle()

  public readonly children: FakeNode[] = []

  public appendChild(child: FakeNode): void {
    child.parent = this

    this.children.push(child)
  }
}

const globals = globalThis as unknown as { document?: unknown }

const asRoot = (element: FakeElement): HTMLElement => element as unknown as HTMLElement

const isNoRootHost = (error: unknown): boolean => (error as HeleonixError).code === Errors.noRootHost.code

describe("WebAppHost", () => {
  let documentElement: FakeElement
  let head: FakeElement

  beforeEach(() => {
    documentElement = new FakeElement()
    head = new FakeElement()
    globals.document = { documentElement, head, createElement: () => new FakeNode() }
  })

  afterEach(() => {
    delete globals.document
  })

  it("then publishes a variable on the root host", () => {
    const host = new WebAppHost()
    const root = new FakeElement()

    host.setRoot(asRoot(root))
    host.publishVariable("--hx-a", "1")

    expect(root.style.props.get("--hx-a")).toBe("1")
    expect(documentElement.style.props.size).toBe(0)
  })

  it("then unpublishes a variable from the root host", () => {
    const host = new WebAppHost()
    const root = new FakeElement()

    host.setRoot(asRoot(root))
    host.publishVariable("--hx-a", "1")
    host.unpublishVariable("--hx-a")

    expect(root.style.props.size).toBe(0)
  })

  it("then writes a sheet into the root host once it has content", () => {
    const host = new WebAppHost()
    const root = new FakeElement()

    host.setRoot(asRoot(root))

    const sheet = host.createSheet()

    expect(root.children.length).toBe(0)

    sheet.textContent = "a {}"

    expect(root.children.map((child) => child.textContent)).toEqual(["a {}"])
    expect(head.children.length).toBe(0)
  })

  it("then removes on clear the variables and sheets it published on the root", () => {
    const host = new WebAppHost()
    const root = new FakeElement()

    host.setRoot(asRoot(root))
    host.publishVariable("--hx-a", "1")
    host.createSheet().textContent = "a {}"
    host.clear()

    expect(root.style.props.size).toBe(0)
    expect(root.children.length).toBe(0)
  })

  it("then refuses a write before the root host is known, so nothing lands on the document", () => {
    const host = new WebAppHost()
    const sheet = host.createSheet()

    expect(() => host.publishVariable("--hx-a", "1")).toThrowMatching(isNoRootHost)
    expect(() => (sheet.textContent = "a {}")).toThrowMatching(isNoRootHost)
    expect(documentElement.style.props.size).toBe(0)
    expect(head.children.length).toBe(0)
  })

  it("then refuses a write after clear, so a late write between runs does not land on the document", () => {
    const host = new WebAppHost()
    const root = new FakeElement()

    host.setRoot(asRoot(root))
    host.clear()

    expect(() => host.publishVariable("--hx-a", "1")).toThrowMatching(isNoRootHost)
    expect(root.style.props.size).toBe(0)
    expect(documentElement.style.props.size).toBe(0)
  })
})
