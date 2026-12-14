import { Errors } from "@heleonix/hx-core"
import type { HeleonixError } from "@heleonix/hx-core"
import { RootElement } from "../../src/elements/RootElement"
import { FakeNode, FakeWebDocument } from "../webDocumentFakes"

const isNoRootHost = (error: unknown): boolean => (error as HeleonixError).code === Errors.noRootHost.code

describe("RootElement", () => {
  let document: FakeWebDocument

  beforeEach(() => {
    document = new FakeWebDocument()
  })

  it("then publishes a variable on the root element", () => {
    const rootElement = new RootElement(document)
    const element = new FakeNode("main")

    rootElement.attach(element)
    rootElement.publishVariable("--hx-a", "1")

    expect(element.styles.get("--hx-a")).toBe("1")
    expect(document.root.styles.size).toBe(0)
  })

  it("then unpublishes a variable from the root element", () => {
    const rootElement = new RootElement(document)
    const element = new FakeNode("main")

    rootElement.attach(element)
    rootElement.publishVariable("--hx-a", "1")
    rootElement.unpublishVariable("--hx-a")

    expect(element.styles.size).toBe(0)
  })

  it("then writes a sheet into the root element once it has content", () => {
    const rootElement = new RootElement(document)
    const element = new FakeNode("main")

    rootElement.attach(element)

    const sheet = rootElement.createSheet()

    expect(element.children.length).toBe(0)

    sheet.textContent = "a {}"

    expect(element.children.map((child) => [child.tag, child.text])).toEqual([["style", "a {}"]])
    expect(sheet.textContent).toBe("a {}")
  })

  it("then appends a sheet's style element with its first rule, and writes each rule into it at its position", () => {
    const rootElement = new RootElement(document)
    const element = new FakeNode("main")

    rootElement.attach(element)

    const sheet = rootElement.createSheet()

    sheet.deleteRule(0)

    expect(element.children.length).toBe(0)

    sheet.insertRules(["b {}"], 0)
    sheet.insertRules(["a {}"], 0)
    sheet.deleteRule(1)

    expect(element.children.map((child) => [child.tag, child.rules])).toEqual([["style", ["a {}"]]])
  })

  it("then removes on clear the variables and sheets it published on the root element", () => {
    const rootElement = new RootElement(document)
    const element = new FakeNode("main")

    rootElement.attach(element)
    rootElement.publishVariable("--hx-a", "1")
    rootElement.createSheet().textContent = "a {}"
    rootElement.clear()

    expect(element.styles.size).toBe(0)
    expect(element.children.length).toBe(0)
  })

  it("then refuses a write before a root element is attached, so nothing lands on the document", () => {
    const rootElement = new RootElement(document)
    const sheet = rootElement.createSheet()

    expect(() => rootElement.publishVariable("--hx-a", "1")).toThrowMatching(isNoRootHost)
    expect(() => (sheet.textContent = "a {}")).toThrowMatching(isNoRootHost)
    expect(document.root.styles.size).toBe(0)
    expect(document.root.children.length).toBe(0)
  })

  it("then refuses a write after clear, so a late write between runs does not land on the document", () => {
    const rootElement = new RootElement(document)
    const element = new FakeNode("main")

    rootElement.attach(element)
    rootElement.clear()

    expect(() => rootElement.publishVariable("--hx-a", "1")).toThrowMatching(isNoRootHost)
    expect(element.styles.size).toBe(0)
  })
})
