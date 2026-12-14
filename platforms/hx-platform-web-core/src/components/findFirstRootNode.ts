import type { Component } from "@heleonix/hx-core"
import { WebPlatformComponent } from "./WebPlatformComponent"

// The first of the top-level web elements of a component's subtree, as
// `collectRootNodes` finds them.
export function findFirstRootNode<TNode>(component: Component): TNode | undefined {
  if (component instanceof WebPlatformComponent) {
    return (component as WebPlatformComponent<TNode>)["native"]
  }

  const children = component.children

  for (let i = 0; i < children.length; i++) {
    const node = findFirstRootNode<TNode>(children[i])

    if (node !== undefined) {
      return node
    }
  }

  return undefined
}
