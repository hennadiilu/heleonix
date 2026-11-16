import type { HeleonixError, IComponentContext } from "@heleonix/hx-core"
import { joinFQPropertyName } from "@heleonix/hx-language"
import { WebPlatformComponent } from "../../src/components/WebPlatformComponent"
import { WebErrors } from "../../src/errors/WebErrors"
import { FakeNode, FakeWebDocument, immediate } from "../webDocumentFakes"

function createElement(): {
  component: WebPlatformComponent<FakeNode>
  node: FakeNode
  emitEvent: jasmine.Spy
} {
  const emitEvent = jasmine.createSpy("emitEvent")
  const context = { scheduler: immediate, state: { emitEvent } } as unknown as IComponentContext
  const node = new FakeNode("input")

  return { component: WebPlatformComponent.adopt(context, new FakeWebDocument(), node), node, emitEvent }
}

describe("WebPlatformComponent", () => {
  it("then writes a name the element has as a property, and any other as an attribute", () => {
    const { component, node } = createElement()

    component.setProperty("value", 5)
    component.setProperty("data-count", 5)

    expect(node.properties.get("value")).toBe(5)
    expect(node.attributes.get("data-count")).toBe("5")
    expect(node.attributes.has("value")).toBeFalse()
  })

  it("then writes true as an empty attribute and removes it for false, null and undefined", () => {
    const { component, node } = createElement()

    component.setProperty("disabled", true)
    expect(node.attributes.get("disabled")).toBe("")

    for (const value of [false, null, undefined]) {
      component.setProperty("disabled", true)
      component.setProperty("disabled", value)

      expect(node.attributes.has("disabled")).withContext(String(value)).toBeFalse()
    }
  })

  it("then never writes an event or a path into it", () => {
    const { component, node } = createElement()

    component.setProperty("click", "x")
    component.setProperty("input.target.value", "x")

    expect(node.attributes.size).toBe(0)
    expect(node.properties.size).toBe(0)
  })

  it("then writes content as the text property of the element", () => {
    const { component, node } = createElement()

    component.setContent("Hello")

    expect(node.properties.get("textContent")).toBe("Hello")
  })

  it("then listens once per event, emitting each event with only the paths bound to it", () => {
    const { component, node, emitEvent } = createElement()

    component.activateEndpoint("input.target.value")
    component.activateEndpoint("input.type")

    expect(node.listeners.get("input")?.size).toBe(1)

    node.dispatch("input", { type: "input", target: { value: "Ann", id: "x" }, timeStamp: 1 })

    expect(emitEvent).toHaveBeenCalledOnceWith(joinFQPropertyName(component.fqName, "input"), {
      target: { value: "Ann" },
      type: "input",
    })

    component.deactivateEndpoint("input.target.value")
    expect(node.listeners.get("input")?.size).toBe(1)

    component.deactivateEndpoint("input.type")
    expect(node.listeners.get("input")?.size).toBe(0)
  })

  it("then refuses to build outside a web root, where it has no document to render into", () => {
    const component = new WebPlatformComponent({} as IComponentContext)

    expect(() =>
      component.build("App.el", { tag: "el", dimension: {} }, { tag: "el" }, undefined, undefined, undefined),
    ).toThrowMatching((error) => (error as HeleonixError).code === WebErrors.noWebParent.code)
  })
})
