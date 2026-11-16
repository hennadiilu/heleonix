import type { Component } from "@heleonix/hx-core"
import { WebPlatformComponent } from "./WebPlatformComponent"

// A component renders into the top-level web elements of its subtree: its own
// element, or - for a component without one - the first web element down each
// branch of its children, in document order. Styling re-applies after every build
// and update, so the elements collected then are the ones the component renders.
export function collectRootNodes<TNode>(component: Component): readonly TNode[] {
  if (component instanceof WebPlatformComponent) {
    return (component as WebPlatformComponent<TNode>).roots
  }

  return component.children.flatMap((child) => collectRootNodes<TNode>(child))
}
