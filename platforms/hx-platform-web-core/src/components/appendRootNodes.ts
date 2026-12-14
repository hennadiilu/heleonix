import type { Component } from "@heleonix/hx-core"
import { WebPlatformComponent } from "./WebPlatformComponent"

// The top-level web elements of a component's subtree, as `collectRootNodes`
// finds them, added to `nodes`.
export function appendRootNodes<TNode>(component: Component, nodes: TNode[]): void {
  if (component instanceof WebPlatformComponent) {
    const native = (component as WebPlatformComponent<TNode>)["native"]

    if (native !== undefined) {
      nodes.push(native)
    }

    return
  }

  const children = component.children

  for (let i = 0; i < children.length; i++) {
    appendRootNodes(children[i], nodes)
  }
}
