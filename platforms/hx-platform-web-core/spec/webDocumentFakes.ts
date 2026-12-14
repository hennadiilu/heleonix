import type { IScheduler, Orientation } from "@heleonix/hx-core"
import type { IWebAnimation, IWebBox, IWebDocument, IWebEventLoop } from "@heleonix/hx-platform-web-core"
import { WebScheduler } from "../src/WebScheduler"
import type { StyleSheetElement } from "../src/elements/StyleSheetElement"

export const immediate: IScheduler = {
  scheduleCompute: (job) => void job(),
  scheduleCommit: (job) => void job(),
  hold: () => ({ dispose: () => {} }),
}

// Runs every callback at once, so a scheduler on it flushes each phase as soon as it is asked to.
export const immediateLoop: IWebEventLoop = {
  queueMicrotask: (callback) => callback(),
  requestAnimationFrame: (callback) => callback(),
}

export function createImmediateScheduler(): WebScheduler {
  return new WebScheduler(immediateLoop)
}

// An event loop whose frames run when a test runs them.
export class FrameLoop implements IWebEventLoop {
  public readonly frames: (() => void)[] = []

  public queueMicrotask(callback: () => void): void {
    callback()
  }

  public requestAnimationFrame(callback: () => void): void {
    this.frames.push(callback)
  }

  public runFrame(): void {
    const frames = this.frames.splice(0)

    for (const frame of frames) {
      frame()
    }
  }
}

export class FakeAnimation implements IWebAnimation {
  public restarts = 0

  private ending = Promise.withResolvers<void>()

  public constructor(
    public readonly timeline?: string,
    public readonly property?: string,
  ) {}

  public restart(): void {
    this.restarts += 1
    this.ending = Promise.withResolvers<void>()
  }

  public waitForEnd(): Promise<void> {
    return this.ending.promise
  }

  public end(): void {
    this.ending.resolve()
  }
}

// A sheet's rules as written to it, in order, and how many were written at once.
export class FakeSheet implements StyleSheetElement {
  public textContent: string | null = null

  public readonly rules: string[] = []

  public readonly writes: number[] = []

  public insertRules(rules: readonly string[], index: number): void {
    this.rules.splice(index, 0, ...rules)
    this.writes.push(rules.length)
  }

  public deleteRule(index: number): void {
    this.rules.splice(index, 1)
  }
}

export class FakeNode {
  public data: unknown = undefined

  public readonly attributes = new Map<string, string>()

  public readonly classes = new Set<string>()

  public classWrites = 0

  public readonly styles = new Map<string, string>()

  public readonly properties = new Map<string, unknown>()

  public readonly children: FakeNode[] = []

  public readonly listeners = new Map<string, Set<(event: unknown, path: readonly FakeNode[]) => void>>()

  public parent: FakeNode | undefined

  public text = ""

  public readonly rules: string[] = []

  public constructor(public readonly tag: string) {}

  // Reaches every listener from the top down to this node, as a capturing one is reached.
  public dispatch(event: string, payload: unknown, bubbles = true): void {
    const chain: FakeNode[] = [this]

    for (let node = this.parent; node; node = node.parent) {
      chain.push(node)
    }

    for (let index = chain.length - 1; index >= 0; index--) {
      for (const listener of chain[index].listeners.get(event) ?? []) {
        listener(payload, bubbles ? chain.slice(0, index + 1) : [this])
      }
    }
  }
}

export class FakeWebDocument implements IWebDocument<FakeNode> {
  public readonly root = new FakeNode("body")

  // Layout, as a test lays it out: each node's box, the page's view, the
  // element that scrolls, and what was scrolled.
  public readonly boxes = new Map<FakeNode, IWebBox>()

  public viewBox: IWebBox | undefined

  // The elements scrolling around a list, nearest first.
  public scrollers: FakeNode[] = []

  public readonly scrolls: { scroller: FakeNode | undefined; orientation: Orientation; distance: number }[] = []

  public readonly scrollHandlers = new Set<() => void>()

  // What is watched scrolling - `undefined` for the page - in the order watched.
  public readonly scrollWatches: (FakeNode | undefined)[] = []

  public readonly sizeHandlers = new Map<FakeNode, () => void>()

  public readonly events = new Set(["click", "input"])

  public readonly properties = new Set(["value", "textContent"])

  // What runs on each node, as a test animates it.
  public readonly animations = new Map<FakeNode, IWebAnimation[]>()

  public animationReads = 0

  public clones = 0

  public clears = 0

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

  // Each removal of every child at once is counted.
  public removeChildren(parent: FakeNode, nodes: readonly FakeNode[]): void {
    const held = nodes.filter((node) => node.parent === parent)

    if (held.length > 0 && held.length === parent.children.length) {
      this.clears++
    }

    for (const node of held) {
      this.detach(node)
    }
  }

  public setText(node: FakeNode, text: string): void {
    node.text = text
  }

  public insertRules(node: FakeNode, rules: readonly string[], index: number): void {
    node.rules.splice(index, 0, ...rules)
  }

  public deleteRule(node: FakeNode, index: number): void {
    node.rules.splice(index, 1)
  }

  // As an element clones: its text content goes with it, what was set only as a
  // property stays behind.
  public cloneNode(node: FakeNode): FakeNode {
    const copy = new FakeNode(node.tag)

    node.attributes.forEach((value, name) => copy.attributes.set(name, value))
    node.classes.forEach((name) => copy.classes.add(name))
    node.styles.forEach((value, name) => copy.styles.set(name, value))
    copy.text = node.text

    if (node.properties.has("textContent")) {
      copy.properties.set("textContent", node.properties.get("textContent"))
    }

    for (const child of node.children) {
      const childCopy = this.cloneNode(child)

      childCopy.parent = copy
      copy.children.push(childCopy)
    }

    this.clones++

    return copy
  }

  public findFirstChild(node: FakeNode): FakeNode | undefined {
    return node.children[0]
  }

  public findNextSibling(node: FakeNode): FakeNode | undefined {
    const siblings = node.parent?.children

    return siblings ? siblings[siblings.indexOf(node) + 1] : undefined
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

  public addClasses(node: FakeNode, names: readonly string[]): void {
    for (const name of names) {
      node.classes.add(name)
    }

    node.classWrites += 1
  }

  public removeClass(node: FakeNode, name: string): void {
    node.classes.delete(name)
  }

  public setNodeData(node: FakeNode, data: unknown): void {
    node.data = data
  }

  public findNodeData(node: FakeNode): unknown {
    return node.data
  }

  public listen(
    node: FakeNode,
    event: string,
    handler: (event: unknown, path: readonly FakeNode[]) => void,
  ): () => void {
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

  public readBox(node: FakeNode): IWebBox | undefined {
    return this.boxes.get(node)
  }

  public readViewBox(): IWebBox | undefined {
    return this.viewBox
  }

  public findScroller(node: FakeNode): FakeNode | undefined {
    return this.scrollers[this.scrollers.indexOf(node) + 1]
  }

  public watchScroll(scroller: FakeNode | undefined, handler: () => void): () => void {
    this.scrollHandlers.add(handler)
    this.scrollWatches.push(scroller)

    return () => {
      this.scrollHandlers.delete(handler)
      this.scrollWatches.splice(this.scrollWatches.indexOf(scroller), 1)
    }
  }

  public watchSize(node: FakeNode, handler: () => void): () => void {
    this.sizeHandlers.set(node, handler)

    return () => this.sizeHandlers.delete(node)
  }

  public scrollBy(scroller: FakeNode | undefined, orientation: Orientation, distance: number): void {
    this.scrolls.push({ scroller, orientation, distance })
  }

  public readAnimations(node: FakeNode): readonly IWebAnimation[] {
    this.animationReads += 1

    return this.animations.get(node) ?? []
  }

  private detach(node: FakeNode): void {
    const parent = node.parent

    if (parent) {
      parent.children.splice(parent.children.indexOf(node), 1)
      node.parent = undefined
    }
  }
}
