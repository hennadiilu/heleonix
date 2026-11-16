import type { IScheduler } from "@heleonix/hx-core"
import type { IWebDocument } from "@heleonix/hx-platform-web-core"

export const immediate: IScheduler = {
  scheduleCompute: (job) => void job(),
  scheduleCommit: (job) => void job(),
  hold: () => ({ dispose: () => {} }),
}

export class FakeNode {
  public readonly attributes = new Map<string, string>()

  public readonly classes = new Set<string>()

  public readonly styles = new Map<string, string>()

  public readonly properties = new Map<string, unknown>()

  public readonly children: FakeNode[] = []

  public readonly listeners = new Map<string, Set<(event: unknown) => void>>()

  public parent: FakeNode | undefined

  public text = ""

  public constructor(public readonly tag: string) {}

  public dispatch(event: string, payload: unknown): void {
    for (const listener of this.listeners.get(event) ?? []) {
      listener(payload)
    }
  }
}

export class FakeWebDocument implements IWebDocument<FakeNode> {
  public readonly root = new FakeNode("body")

  public readonly events = new Set(["click", "input"])

  public readonly properties = new Set(["value", "textContent"])

  public findElement(selector: string): FakeNode | undefined {
    return selector === "body" ? this.root : undefined
  }

  public createElement(tag: string): FakeNode {
    return new FakeNode(tag)
  }

  public insertChild(parent: FakeNode, node: FakeNode, anchor: FakeNode | undefined): void {
    const before = anchor?.parent === parent ? anchor : undefined

    if (node.parent === parent && parent.children[parent.children.indexOf(node) + 1] === before) {
      return
    }

    this.detach(node)

    parent.children.splice(before ? parent.children.indexOf(before) : parent.children.length, 0, node)
    node.parent = parent
  }

  public removeChild(parent: FakeNode, node: FakeNode): void {
    if (node.parent === parent) {
      this.detach(node)
    }
  }

  public setText(node: FakeNode, text: string): void {
    node.text = text
  }

  public hasEvent(_node: FakeNode, name: string): boolean {
    return this.events.has(name)
  }

  public hasProperty(_node: FakeNode, name: string): boolean {
    return this.properties.has(name)
  }

  public setProperty(node: FakeNode, name: string, value: unknown): void {
    node.properties.set(name, value)
  }

  public setAttribute(node: FakeNode, name: string, value: string): void {
    node.attributes.set(name, value)
  }

  public removeAttribute(node: FakeNode, name: string): void {
    node.attributes.delete(name)
  }

  public setStyleProperty(node: FakeNode, name: string, value: string): void {
    node.styles.set(name, value)
  }

  public removeStyleProperty(node: FakeNode, name: string): void {
    node.styles.delete(name)
  }

  public addClass(node: FakeNode, name: string): void {
    node.classes.add(name)
  }

  public removeClass(node: FakeNode, name: string): void {
    node.classes.delete(name)
  }

  public listen(node: FakeNode, event: string, handler: (event: unknown) => void): () => void {
    let listeners = node.listeners.get(event)

    if (!listeners) {
      listeners = new Set()
      node.listeners.set(event, listeners)
    }

    listeners.add(handler)

    return () => {
      node.listeners.get(event)?.delete(handler)
    }
  }

  private detach(node: FakeNode): void {
    const parent = node.parent

    if (parent) {
      parent.children.splice(parent.children.indexOf(node), 1)
      node.parent = undefined
    }
  }
}
