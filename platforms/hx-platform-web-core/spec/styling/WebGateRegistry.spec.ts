import { WebGateRegistry } from "../../src/styling/WebGateRegistry"
import { FakeAnimation } from "../webDocumentFakes"

function createRegistry(declarations: string[]): WebGateRegistry {
  const gates = new WebGateRegistry()

  gates.add({ id: "hx-rule", conditions: [{ pseudo: "Hover" }, { gate: "g1" }], declarations })

  return gates
}

describe("WebGateRegistry", () => {
  it("then owns a CSS animation playing a timeline a gated rule names, in either animation property", () => {
    const shorthand = createRegistry(["animation", "hx-pop 200ms ease, hx-fade 1s"])
    const longhand = createRegistry(["animation-name", "hx-pop"])

    expect(shorthand.isOwned("g1", new FakeAnimation("hx-fade"))).toBeTrue()
    expect(longhand.isOwned("g1", new FakeAnimation("hx-pop"))).toBeTrue()
    expect(shorthand.isOwned("g1", new FakeAnimation("hx-spin"))).toBeFalse()
  })

  it("then owns a transition of a property a gated rule declares, as itself or through a shorthand", () => {
    const gates = createRegistry(["border-color", "red", "background", "blue", "opacity", "0.5"])
    const owns = (property: string): boolean => gates.isOwned("g1", new FakeAnimation(undefined, property))

    expect(owns("border-top-color")).toBeTrue()
    expect(owns("background-color")).toBeTrue()
    expect(owns("opacity")).toBeTrue()
    expect(owns("border-top-width")).toBeFalse()
    expect(owns("color")).toBeFalse()
  })

  it("then owns nothing for another gate, or once the rule is removed", () => {
    const gates = createRegistry(["animation", "hx-pop 1s"])

    expect(gates.isOwned("g2", new FakeAnimation("hx-pop"))).toBeFalse()

    gates.remove("hx-rule")
    expect(gates.isOwned("g1", new FakeAnimation("hx-pop"))).toBeFalse()
  })

  it("then ignores a rule behind no gate", () => {
    const gates = new WebGateRegistry()

    gates.add({ id: "hx-plain", conditions: [], declarations: ["animation", "hx-pop 1s"] })

    expect(gates.isOwned("undefined", new FakeAnimation("hx-pop"))).toBeFalse()
  })
})
