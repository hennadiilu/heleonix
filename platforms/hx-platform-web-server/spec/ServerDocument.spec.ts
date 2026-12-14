import { ServerDocument } from "../src/ServerDocument"
import { ServerNode } from "../src/ServerNode"

function createElement(tag: string): { document: ServerDocument; node: ServerNode } {
  const document = new ServerDocument()

  return { document, node: document.createElement(tag) }
}

describe("ServerDocument", () => {
  describe("names", () => {
    it("then tells an event by its name, as a client tells it by the element's handler property", () => {
      const { document, node } = createElement("button")

      expect(document.hasEvent(node, "click")).toBeTrue()
      expect(document.hasEvent(node, "pointerdown")).toBeTrue()
      expect(document.hasEvent(node, "focusin")).toBeFalse()
    })

    it("then never writes a handler property into the markup", () => {
      const { document, node } = createElement("button")

      expect(document.hasProperty(node, "onclick")).toBeTrue()

      document.setProperty(node, "onclick", "alert(1)")

      expect(node.attributes.size).toBe(0)
    })

    it("then writes a boolean property as a present or absent attribute", () => {
      const { document, node } = createElement("input")

      document.setProperty(node, "readOnly", 1)
      expect(node.attributes.get("readonly")).toBe("")

      document.setProperty(node, "readOnly", 0)
      expect(node.attributes.has("readonly")).toBeFalse()
    })

    it("then writes a renamed property under its attribute name", () => {
      const { document, node } = createElement("label")

      document.setProperty(node, "htmlFor", "field")
      document.setProperty(node, "className", "a b")

      expect(node.attributes.get("for")).toBe("field")
      expect([...node.classes]).toEqual(["a", "b"])
    })

    it("then writes text properties, and a textarea's value, as the element's text", () => {
      const { document, node } = createElement("textarea")

      document.setProperty(node, "value", "Hello")
      expect(node.children).toEqual(["Hello"])

      document.setProperty(node, "textContent", null)
      expect(node.children).toEqual([])
    })

    it("then lowercases attribute names, as a client's element does", () => {
      const { document, node } = createElement("div")

      document.setAttribute(node, "tabIndex", "2")

      expect([...node.attributes]).toEqual([["tabindex", "2"]])
    })

    it("then reads a class or style attribute into the classes and styles that effects write", () => {
      const { document, node } = createElement("div")

      document.addClasses(node, ["hx-a"])
      document.setAttribute(node, "class", " lead  wide ")
      document.setAttribute(node, "style", "color: red; ; margin:0")

      expect([...node.classes]).toEqual(["lead", "wide"])
      expect([...node.styles]).toEqual([
        ["color", "red"],
        ["margin", "0"],
      ])

      document.removeAttribute(node, "class")
      expect(node.classes.size).toBe(0)
    })
  })

  describe("placement", () => {
    it("then places a node before its anchor, or last without one", () => {
      const document = new ServerDocument()
      const [a, b, c] = ["a", "b", "c"].map((tag) => document.createElement(tag))

      document.insertChild(document.root, a, undefined)
      document.insertChild(document.root, c, undefined)
      document.insertChild(document.root, b, c)

      expect(document.root.children.map((child) => (child as ServerNode).tag)).toEqual(["a", "b", "c"])
    })

    it("then places a node last when its anchor is elsewhere, and moves a node already placed", () => {
      const document = new ServerDocument()
      const other = document.createElement("section")
      const [a, b] = ["a", "b"].map((tag) => document.createElement(tag))

      document.insertChild(document.root, a, undefined)
      document.insertChild(document.root, b, other)
      document.insertChild(document.root, a, undefined)

      expect(document.root.children.map((child) => (child as ServerNode).tag)).toEqual(["b", "a"])
      expect(a.parent).toBe(document.root)
    })

    it("then removes only its own child", () => {
      const document = new ServerDocument()
      const node = document.createElement("a")
      const stranger = document.createElement("b")

      document.insertChild(document.root, node, undefined)
      document.removeChild(stranger, node)
      expect(document.root.children.length).toBe(1)

      document.removeChild(document.root, node)
      expect(document.root.children.length).toBe(0)
      expect(node.parent).toBeUndefined()
    })

    it("then replaces the children of an element with its text", () => {
      const document = new ServerDocument()
      const child = document.createElement("b")

      document.insertChild(document.root, child, undefined)
      document.setText(document.root, "Hi")

      expect(document.root.children).toEqual(["Hi"])
      expect(child.parent).toBeUndefined()
    })
  })
})
