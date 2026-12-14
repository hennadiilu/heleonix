import type { Component } from "@heleonix/hx-core"
import { WebPlatformComponent } from "./WebPlatformComponent"
import { appendRootNodes } from "./appendRootNodes"

const NO_NODES: readonly never[] = Object.freeze([])

// A component renders into the top-level web elements of its subtree: its own
// element, or - for a component without one - the first web element down each
// branch of its children, in document order. Styling re-applies after every build
// and update, so the elements collected then are the ones the component renders.
export function collectRootNodes<TNode>(component: Component): readonly TNode[] {
  if (component instanceof WebPlatformComponent) {
    return (component as WebPlatformComponent<TNode>).roots
  }

  const children = component.children

  if (children.length === 0) {
    return NO_NODES
  }

  if (children.length === 1) {
    return collectRootNodes<TNode>(children[0])
  }

  const nodes: TNode[] = []

  appendRootNodes(component, nodes)

  return nodes
}
