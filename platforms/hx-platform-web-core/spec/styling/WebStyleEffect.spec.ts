import { WebStyleEffect } from "../../src/styling/WebStyleEffect"
import { FakeNode, FakeWebDocument, immediate } from "../webDocumentFakes"

function createEffect(...roots: FakeNode[]): WebStyleEffect<FakeNode> {
  return new WebStyleEffect(new FakeWebDocument(), roots, immediate)
}

describe("WebStyleEffect", () => {
  it("then sets/removes a variable under the custom property its id names on every root", () => {
    const a = new FakeNode("div")
    const b = new FakeNode("div")
    const effect = createEffect(a, b)

    effect.setVariable({ id: "hx-p", text: false }, "5px")
    expect(a.styles.get("--hx-p")).toBe("5px")
    expect(b.styles.get("--hx-p")).toBe("5px")

    effect.removeVariable({ id: "hx-p", text: false })
    expect(a.styles.has("--hx-p")).toBeFalse()
  })

  it("then adds and removes a rule's class on every root", () => {
    const root = new FakeNode("div")
    const effect = createEffect(root)

    effect.addClass("hx-abc")
    expect(root.classes.has("hx-abc")).toBeTrue()

    effect.removeClass("hx-abc")
    expect(root.classes.has("hx-abc")).toBeFalse()
  })

  it("then toggles a gate attribute (for @hx-if) on every root", () => {
    const root = new FakeNode("div")
    const effect = createEffect(root)

    effect.setAttribute("data-hx-is-saving", "")
    expect(root.attributes.get("data-hx-is-saving")).toBe("")

    effect.removeAttribute("data-hx-is-saving")
    expect(root.attributes.has("data-hx-is-saving")).toBeFalse()
  })

  it("then writes inline CSSOM properties directly (no mangling)", () => {
    const root = new FakeNode("div")
    const effect = createEffect(root)

    effect.setProperty("color", "red")
    expect(root.styles.get("color")).toBe("red")

    effect.removeProperty("color")
    expect(root.styles.has("color")).toBeFalse()
  })

  it("then writes nothing for a component without roots of its own", () => {
    const effect = createEffect()

    expect(() => effect.addClass("hx-abc")).not.toThrow()
  })
})
