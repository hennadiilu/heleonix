import { Errors } from "@heleonix/hx-core"
import type { HeleonixError } from "@heleonix/hx-core"
import { RootElement } from "@heleonix/hx-platform-web"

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

const asElement = (element: FakeElement): HTMLElement => element as unknown as HTMLElement

const isNoRootHost = (error: unknown): boolean => (error as HeleonixError).code === Errors.noRootHost.code

describe("RootElement", () => {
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

  it("then publishes a variable on the root element", () => {
    const rootElement = new RootElement()
    const element = new FakeElement()

    rootElement.attach(asElement(element))
    rootElement.publishVariable("--hx-a", "1")

    expect(element.style.props.get("--hx-a")).toBe("1")
    expect(documentElement.style.props.size).toBe(0)
  })

  it("then unpublishes a variable from the root element", () => {
    const rootElement = new RootElement()
    const element = new FakeElement()

    rootElement.attach(asElement(element))
    rootElement.publishVariable("--hx-a", "1")
    rootElement.unpublishVariable("--hx-a")

    expect(element.style.props.size).toBe(0)
  })

  it("then writes a sheet into the root element once it has content", () => {
    const rootElement = new RootElement()
    const element = new FakeElement()

    rootElement.attach(asElement(element))

    const sheet = rootElement.createSheet()

    expect(element.children.length).toBe(0)

    sheet.textContent = "a {}"

    expect(element.children.map((child) => child.textContent)).toEqual(["a {}"])
    expect(head.children.length).toBe(0)
  })

  it("then removes on clear the variables and sheets it published on the root element", () => {
    const rootElement = new RootElement()
    const element = new FakeElement()

    rootElement.attach(asElement(element))
    rootElement.publishVariable("--hx-a", "1")
    rootElement.createSheet().textContent = "a {}"
    rootElement.clear()

    expect(element.style.props.size).toBe(0)
    expect(element.children.length).toBe(0)
  })

  it("then refuses a write before a root element is attached, so nothing lands on the document", () => {
    const rootElement = new RootElement()
    const sheet = rootElement.createSheet()

    expect(() => rootElement.publishVariable("--hx-a", "1")).toThrowMatching(isNoRootHost)
    expect(() => (sheet.textContent = "a {}")).toThrowMatching(isNoRootHost)
    expect(documentElement.style.props.size).toBe(0)
    expect(head.children.length).toBe(0)
  })

  it("then refuses a write after clear, so a late write between runs does not land on the document", () => {
    const rootElement = new RootElement()
    const element = new FakeElement()

    rootElement.attach(asElement(element))
    rootElement.clear()

    expect(() => rootElement.publishVariable("--hx-a", "1")).toThrowMatching(isNoRootHost)
    expect(element.style.props.size).toBe(0)
    expect(documentElement.style.props.size).toBe(0)
  })
})
