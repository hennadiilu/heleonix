import type { IWebDocument } from "@heleonix/hx-platform-web-core"
import { DomDocument } from "../src/DomDocument"
import { FakeDocument } from "./domFakes"
import type { FakeElement } from "./domFakes"

function createDocument(): {
  document: IWebDocument<FakeElement>
  body: FakeElement
  create: (tag: string) => FakeElement
} {
  const fake = new FakeDocument()
  const document = new DomDocument(fake as never) as unknown as IWebDocument<FakeElement>

  return { document, body: fake.body, create: (tag) => document.createElement(tag) }
}

describe("DomDocument", () => {
  it("then finds the root element by its selector", () => {
    const { document, body } = createDocument()

    expect(document.findElement("body")).toBe(body)
    expect(document.findElement("#missing")).toBeUndefined()
  })

  it("then places a node before its anchor, or last when the anchor is absent or elsewhere", () => {
    const { document, body, create } = createDocument()
    const [a, b, c] = ["a", "b", "c"].map(create)
    const stranger = create("section")

    document.insertChild(body, a, undefined)
    document.insertChild(body, c, stranger)
    document.insertChild(body, b, c)

    expect(body.childNodes.map((node) => (node as FakeElement).tagName)).toEqual(["a", "b", "c"])
  })

  it("then leaves a node already in its place where it is", () => {
    const { document, body, create } = createDocument()
    const [a, b] = ["a", "b"].map(create)

    document.insertChild(body, a, undefined)
    document.insertChild(body, b, undefined)

    const insertBefore = spyOn(body, "insertBefore").and.callThrough()

    document.insertChild(body, a, b)
    document.insertChild(body, b, undefined)

    expect(insertBefore).not.toHaveBeenCalled()
  })

  it("then removes only its own child", () => {
    const { document, body, create } = createDocument()
    const node = create("a")

    document.insertChild(body, node, undefined)
    document.removeChild(create("b"), node)
    expect(body.childNodes.length).toBe(1)

    document.removeChild(body, node)
    expect(body.childNodes.length).toBe(0)
  })

  it("then tells events and properties by probing the element", () => {
    const { document, create } = createDocument()
    const input = create("input")

    expect(document.hasEvent(input, "click")).toBeTrue()
    expect(document.hasEvent(input, "focusin")).toBeFalse()
    expect(document.hasProperty(input, "value")).toBeTrue()
    expect(document.hasProperty(input, "data-x")).toBeFalse()
  })

  it("then skips a property write that would not change it", () => {
    const { document, create } = createDocument()
    const input = create("input")

    document.setProperty(input, "value", "Ann")

    const setAttribute = spyOn(input, "setAttribute").and.callThrough()

    document.setProperty(input, "value", "Ann")

    expect(setAttribute).not.toHaveBeenCalled()
  })

  it("then stops listening once the returned remover runs", () => {
    const { document, create } = createDocument()
    const button = create("button")
    const handler = (): void => {}

    const stop = document.listen(button, "click", handler)
    expect(button.listeners.get("click")?.has(handler)).toBeTrue()

    stop()
    expect(button.listeners.get("click")?.has(handler)).toBeFalse()
  })
})
