import { Component, HeleonixError, PlatformComponent } from "@heleonix/hx-core"
import type { IComponentContext, IStaticNode, IStaticProperty, IStaticTemplate, MaybePromise } from "@heleonix/hx-core"
import type { IComponentDefinition, IComponentUsage } from "@heleonix/hx-language"
import { PROPERTY_NAME_SEGMENT_SEPARATOR } from "@heleonix/hx-language"
import type { IWebDocument } from "../IWebDocument"
import type { EventPayloadCreator } from "../events/EventPayloadCreator"
import type { IEventRaiser } from "../events/IEventRaiser"
import type { WebEventDispatcher } from "../events/WebEventDispatcher"
import { WebErrors } from "../errors/WebErrors"
import { StaticElement } from "./StaticElement"
import { WebScheduler } from "../WebScheduler"

type PropertyClassification = "event" | "property" | "attribute"

const TEXT_PROPERTY = "textContent"

const NO_ROOTS: readonly never[] = Object.freeze([])

// Where a hole of static content is written: a property of one of its nodes.
interface HoleTarget<TNode> {
  node: TNode
  tag: string
  name: string
}

// What a name means on an element depends on its document and its tag only, so
// every element of a tag shares what was found out.
const classifications = new WeakMap<object, Map<string, Map<string, PropertyClassification>>>()

// A template's nodes as built once in a document, which each element rendering
// it clones: apart, or within an element of their own, made with its literals.
interface IPrototype {
  nodes: readonly unknown[] | undefined
  owns: WeakMap<readonly IStaticProperty[], { readonly tag: string; readonly node: unknown }> | undefined
}

const prototypes = new WeakMap<object, WeakMap<IStaticTemplate, IPrototype>>()

function findClassifications(document: object, tag: string): Map<string, PropertyClassification> {
  let byTag = classifications.get(document)

  if (!byTag) {
    byTag = new Map()
    classifications.set(document, byTag)
  }

  let byName = byTag.get(tag)

  if (!byName) {
    byName = new Map()
    byTag.set(tag, byName)
  }

  return byName
}

// Shared by every element, so a placement or a flush makes nothing of its own.
const insertNative = (component: WebPlatformComponent<unknown>, anchor: unknown): void =>
  component["insertNative"](anchor)

const flushNative = (component: WebPlatformComponent<unknown>): void => component["flushPending"]()

export class WebPlatformComponent<TNode = unknown> extends PlatformComponent implements IEventRaiser {
  public static readonly hxName = "WebPlatformComponent"

  private document!: IWebDocument<TNode>

  private native!: TNode

  private events: WebEventDispatcher<TNode> | undefined

  // An adopted element has no definition, and shares what is known of the names
  // of others like it under no tag.
  private tag = ""

  // Until it is placed, its element is in no document, so what is written to it
  // is written at once; once placed, in the commit phase with every other write.
  private isPlaced = false

  private pendingProperties: Map<string, unknown> | undefined

  private holeTargets: HoleTarget<TNode>[] | undefined

  private pendingHoles: Map<number, unknown> | undefined

  private isFlushScheduled = false

  // The parent's element it was last placed in, for the commit placing it.
  private placedIn: TNode | undefined

  // The named nodes of its static content, whose events it registered.
  private namedNodes: TNode[] | undefined

  // The children it lets go of, removed by one job of the commit phase - all at
  // once when they are all it holds. Whatever is placed in it starts another
  // batch, so nothing placed runs before a removal it came after.
  private removals: TNode[] | undefined

  private ownRoots: readonly TNode[] | undefined

  public get roots(): readonly TNode[] {
    return this.native === undefined ? NO_ROOTS : (this.ownRoots ??= [this.native])
  }

  public static adopt<TNode>(
    context: IComponentContext,
    document: IWebDocument<TNode>,
    events: WebEventDispatcher<TNode>,
    element: TNode,
  ): WebPlatformComponent<TNode> {
    const component = new WebPlatformComponent<TNode>(context)

    component.document = document
    component.events = events
    component.native = element
    component.isPlaced = true

    return component
  }

  public override setContent(content: string): void {
    this.writeProperty(TEXT_PROPERTY, content)
  }

  public override setProperty(property: string, value: unknown): void {
    this.writeProperty(property, value)
  }

  public isHeard(eventName: string): boolean {
    return this.context.components.isHeard(eventName)
  }

  public raiseEvent(eventName: string, event: unknown, createPayload: EventPayloadCreator): void {
    const native = this.native

    this.context.components.raiseEvent(this, eventName, () =>
      createPayload(event as Readonly<Record<string, unknown>>, native),
    )
  }

  // An element renders into the document of the web element it is placed in,
  // which the root host carries from the runtime that adopted it.
  public override build(
    fqName: string,
    definition: IComponentDefinition,
    usage: IComponentUsage,
    parent: Component | undefined,
    scopedParent: Component | undefined,
    platformParent: PlatformComponent | undefined,
  ): MaybePromise<void> {
    if (!(platformParent instanceof WebPlatformComponent)) {
      throw new HeleonixError(WebErrors.noWebParent, definition.tag)
    }

    this.document = (platformParent as WebPlatformComponent<TNode>).document
    this.events = (platformParent as WebPlatformComponent<TNode>).events
    this.tag = definition.tag

    return super.build(fqName, definition, usage, parent, scopedParent, platformParent)
  }

  // Placement goes through the commit phase, in order with every other write,
  // so what a dimension switch builds, moves or removes reaches the page with
  // the rest of the switch. The nodes are captured now: a destroy right after an
  // unmount releases them.
  public override mount(anchor?: PlatformComponent): void {
    const parent = this.platformParent

    if (!(parent instanceof WebPlatformComponent)) {
      return
    }

    this.isPlaced = true

    const document = this.document
    const parentNative = (parent as WebPlatformComponent<TNode>).native
    const native = this.native
    const anchorNative =
      anchor instanceof WebPlatformComponent ? (anchor as WebPlatformComponent<TNode>).native : undefined

    ;(parent as WebPlatformComponent<TNode>).removals = undefined

    const scheduler = this.context.scheduler

    this.placedIn = parentNative

    if (scheduler instanceof WebScheduler) {
      scheduler.scheduleCommitFor(insertNative, this as WebPlatformComponent<unknown>, anchorNative)
    } else {
      scheduler.scheduleCommit(() => document.insertChild(parentNative, native, anchorNative))
    }
  }

  public override unmount(): void {
    const parent = this.platformParent

    if (parent instanceof WebPlatformComponent) {
      ;(parent as WebPlatformComponent<TNode>).queueRemoval(this.native)
    }
  }

  public override destroy(): void {
    this.events?.unregister(this.native)

    this.unregisterNamed()

    super.destroy()

    this.pendingProperties = undefined
    this.holeTargets = undefined
    this.pendingHoles = undefined
  }

  // Its element, cloned with the static content in it when given some - one
  // clone of a prototype holding its literals and the content's nodes.
  protected override renderOwn(template: IStaticTemplate | undefined, literals: readonly IStaticProperty[]): boolean {
    const tag = this.tag

    if (template === undefined) {
      this.native = this.document.createElement(tag)
      this.events?.register(this.native, this)

      return false
    }

    const native = this.document.cloneNode(this.findOwnPrototype(template, literals))
    const targets: HoleTarget<TNode>[] = new Array<HoleTarget<TNode>>(template.holes.length)

    this.native = native
    this.events?.register(native, this)

    for (const literal of literals) {
      if (this.classify(native, tag, literal.name) === "property") {
        this.writeNative(native, tag, literal.name, literal.value)
      }
    }

    this.adoptChildren(template.nodes, native, targets)

    if (template.textHole !== undefined) {
      targets[template.textHole] = { node: native, tag, name: TEXT_PROPERTY }
    }

    this.holeTargets = targets

    return true
  }

  // Static nodes are cloned apart and placed at once - in the commit phase once
  // the element is rendered - written the way the element writes its own.
  protected override renderStatic(template: IStaticTemplate, isRendered: boolean): boolean {
    const targets: HoleTarget<TNode>[] = new Array<HoleTarget<TNode>>(template.holes.length)
    const prototype = this.findPrototype(template)
    const nodes: TNode[] = []

    for (let i = 0; i < prototype.length; i++) {
      const native = this.document.cloneNode(prototype[i])

      this.adoptStatic(template.nodes[i], native, targets)
      nodes.push(native)
    }

    if (template.textHole !== undefined) {
      targets[template.textHole] = { node: this.native, tag: this.tag, name: TEXT_PROPERTY }
    }

    this.holeTargets = targets

    const text = template.text

    if (isRendered) {
      this.removals = undefined
      this.context.scheduler.scheduleCommit(() => this.placeStatic(text, nodes))
    } else {
      this.placeStatic(text, nodes)
    }

    return true
  }

  protected override writeStatic(hole: number, value: unknown): void {
    if (!this.isPlaced) {
      const target = this.holeTargets?.[hole]

      if (target) {
        this.writeNative(target.node, target.tag, target.name, value)
      }

      return
    }

    ;(this.pendingHoles ??= new Map()).set(hole, value)

    this.scheduleFlush()
  }

  protected override clearStatic(): void {
    const native = this.native
    const tag = this.tag

    this.unregisterNamed()

    this.holeTargets = undefined
    this.pendingHoles = undefined

    this.context.scheduler.scheduleCommit(() => this.writeNative(native, tag, TEXT_PROPERTY, ""))
  }

  private findPrototype(template: IStaticTemplate): readonly TNode[] {
    const prototype = this.readPrototype(template)

    return (prototype.nodes ??= template.nodes.map((node) => this.createPrototype(node))) as readonly TNode[]
  }

  // Of the element's tag, its literals written and the content inside, as an
  // element of its own would hold them.
  private findOwnPrototype(template: IStaticTemplate, literals: readonly IStaticProperty[]): TNode {
    const owns = (this.readPrototype(template).owns ??= new WeakMap())
    const own = owns.get(literals)

    if (own?.tag === this.tag) {
      return own.node as TNode
    }

    const native = this.document.createElement(this.tag)

    for (const literal of literals) {
      this.writeNative(native, this.tag, literal.name, literal.value)
    }

    if (template.text !== undefined || template.textHole !== undefined) {
      this.writeNative(native, this.tag, TEXT_PROPERTY, template.text ?? "")
    }

    for (const node of template.nodes) {
      this.document.insertChild(native, this.createPrototype(node), undefined)
    }

    owns.set(literals, { tag: this.tag, node: native })

    return native
  }

  private readPrototype(template: IStaticTemplate): IPrototype {
    let byTemplate = prototypes.get(this.document)

    if (!byTemplate) {
      byTemplate = new WeakMap()
      prototypes.set(this.document, byTemplate)
    }

    let prototype = byTemplate.get(template)

    if (!prototype) {
      prototype = { nodes: undefined, owns: undefined }
      byTemplate.set(template, prototype)
    }

    return prototype
  }

  // Its literals and texts written, its holes left for each clone - a text hole
  // as an empty text, which each clone's write fills in.
  private createPrototype(node: IStaticNode): TNode {
    const native = this.document.createElement(node.tag)

    for (const property of node.properties) {
      if (property.hole === undefined) {
        this.writeNative(native, node.tag, property.name, property.value)
      }
    }

    if (node.text !== undefined || node.textHole !== undefined) {
      this.writeNative(native, node.tag, TEXT_PROPERTY, node.text ?? "")
    }

    for (const child of node.children) {
      this.document.insertChild(native, this.createPrototype(child), undefined)
    }

    return native
  }

  // A clone carries what was written as attributes and texts; a literal set as
  // a property is set again. Its holes are found where the template has them,
  // and its named nodes raise their events.
  private adoptStatic(node: IStaticNode, native: TNode, targets: HoleTarget<TNode>[]): void {
    if (node.name !== undefined && this.events) {
      this.events.register(native, new StaticElement(this, node, native))
      ;(this.namedNodes ??= []).push(native)
    }

    for (const property of node.properties) {
      if (property.hole !== undefined) {
        targets[property.hole] = { node: native, tag: node.tag, name: property.name }
      } else if (this.classify(native, node.tag, property.name) === "property") {
        this.writeNative(native, node.tag, property.name, property.value)
      }
    }

    if (node.textHole !== undefined) {
      targets[node.textHole] = { node: native, tag: node.tag, name: TEXT_PROPERTY }
    }

    this.adoptChildren(node.children, native, targets)
  }

  private adoptChildren(nodes: readonly IStaticNode[], native: TNode, targets: HoleTarget<TNode>[]): void {
    let child = nodes.length > 0 ? this.document.findFirstChild(native) : undefined

    for (let i = 0; i < nodes.length; i++) {
      this.adoptStatic(nodes[i], child!, targets)

      child = i + 1 < nodes.length ? this.document.findNextSibling(child!) : undefined
    }
  }

  private queueRemoval(node: TNode): void {
    let removals = this.removals

    if (removals === undefined) {
      const batch: TNode[] = []
      const document = this.document
      const native = this.native

      removals = batch
      this.removals = batch

      this.context.scheduler.scheduleCommit(() => {
        if (this.removals === batch) {
          this.removals = undefined
        }

        document.removeChildren(native, batch)
      })
    }

    removals.push(node)
  }

  private unregisterNamed(): void {
    for (const node of this.namedNodes ?? []) {
      this.events?.unregister(node)
    }

    this.namedNodes = undefined
  }

  private writeNative(node: TNode, tag: string, name: string, value: unknown): void {
    switch (this.classify(node, tag, name)) {
      case "property":
        this.document.setProperty(node, name, value)
        break
      case "attribute":
        this.writeAttribute(node, name, value)
        break
      case "event":
        // Events are output-only; never written.
        break
    }
  }

  private classify(node: TNode, tag: string, name: string): PropertyClassification {
    const known = findClassifications(this.document, tag)
    let kind = known.get(name)

    if (kind === undefined) {
      kind = this.classifyName(node, name)

      known.set(name, kind)
    }

    return kind
  }

  private classifyName(node: TNode, name: string): PropertyClassification {
    const sepIdx = name.indexOf(PROPERTY_NAME_SEGMENT_SEPARATOR)
    const head = sepIdx >= 0 ? name.slice(0, sepIdx) : name

    if (this.document.hasEvent(node, head)) {
      return "event"
    }

    if (sepIdx < 0 && this.document.hasProperty(node, head)) {
      return "property"
    }

    return "attribute"
  }

  private writeAttribute(node: TNode, name: string, value: unknown): void {
    const normalized = this.normalizeAttribute(value)

    if (normalized === null || normalized === undefined || normalized === false) {
      this.document.removeAttribute(node, name)

      return
    }

    if (normalized === true) {
      this.document.setAttribute(node, name, "")

      return
    }

    this.document.setAttribute(node, name, normalized)
  }

  private writeProperty(property: string, value: unknown): void {
    if (!this.isPlaced) {
      this.writeNative(this.native, this.tag, property, value)

      return
    }

    ;(this.pendingProperties ??= new Map()).set(property, value)

    this.scheduleFlush()
  }

  // Once per element until the commit phase runs it, however many writes it holds.
  private scheduleFlush(): void {
    if (this.isFlushScheduled) {
      return
    }

    this.isFlushScheduled = true

    const scheduler = this.context.scheduler

    if (scheduler instanceof WebScheduler) {
      scheduler.scheduleCommitFor(flushNative, this as WebPlatformComponent<unknown>)
    } else {
      scheduler.scheduleCommit(() => this.flushPending())
    }
  }

  private insertNative(anchor: TNode | undefined): void {
    this.document.insertChild(this.placedIn!, this.native, anchor)
  }

  private placeStatic(text: string | undefined, nodes: readonly TNode[]): void {
    if (text !== undefined) {
      this.writeNative(this.native, this.tag, TEXT_PROPERTY, text)
    }

    for (const node of nodes) {
      this.document.insertChild(this.native, node, undefined)
    }
  }

  private flushPending(): void {
    this.isFlushScheduled = false

    const pending = this.pendingProperties
    const holes = this.pendingHoles
    const targets = this.holeTargets

    if (pending) {
      for (const name of pending.keys()) {
        this.writeNative(this.native, this.tag, name, pending.get(name))
      }

      this.pendingProperties = undefined
    }

    if (holes) {
      for (const hole of holes.keys()) {
        const target = targets?.[hole]

        if (target) {
          this.writeNative(target.node, target.tag, target.name, holes.get(hole))
        }
      }

      this.pendingHoles = undefined
    }
  }

  private normalizeAttribute(value: unknown): string | boolean | null | undefined {
    if (value === null || value === undefined || typeof value === "boolean" || typeof value === "string") {
      return value
    }

    // eslint-disable-next-line @typescript-eslint/no-base-to-string
    return String(value)
  }
}
