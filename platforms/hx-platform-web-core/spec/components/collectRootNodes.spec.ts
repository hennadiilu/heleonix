import type { Component, IComponentContext } from "@heleonix/hx-core"
import { WebPlatformComponent } from "../../src/components/WebPlatformComponent"
import { collectRootNodes } from "../../src/components/collectRootNodes"
import { WebEventDispatcher } from "../../src/events/WebEventDispatcher"
import { createImmediateScheduler, FakeNode, FakeWebDocument } from "../webDocumentFakes"

const document = new FakeWebDocument()

function createElement(tag: string, children: Component[] = []): { component: Component; node: FakeNode } {
  const node = new FakeNode(tag)
  const component = WebPlatformComponent.adopt(
    {} as IComponentContext,
    document,
    new WebEventDispatcher(document, createImmediateScheduler()),
    node,
  )

  Object.defineProperty(component, "children", { value: children })

  return { component, node }
}

function createDeclarative(children: Component[]): Component {
  return { children } as unknown as Component
}

describe("collectRootNodes", () => {
  it("then collects the element of a web element itself", () => {
    const { component, node } = createElement("p")

    expect(collectRootNodes(component)).toEqual([node])
  })

  it("then collects the top-level elements of a component without one, through nested components, in order", () => {
    const label = createElement("label")
    const span = createElement("span")
    const p = createElement("p")
    const component = createDeclarative([createDeclarative([label.component, span.component]), p.component])

    expect(collectRootNodes(component)).toEqual([label.node, span.node, p.node])
  })

  it("then stops at the first element down a branch, leaving the elements inside it to that element", () => {
    const inner = createElement("b")
    const outer = createElement("div", [inner.component])

    expect(collectRootNodes(createDeclarative([outer.component]))).toEqual([outer.node])
  })

  it("then collects nothing for a component that renders no element", () => {
    expect(collectRootNodes(createDeclarative([createDeclarative([])]))).toEqual([])
  })
})
