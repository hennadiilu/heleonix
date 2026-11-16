import { Component, HeleonixError, PlatformComponent } from "@heleonix/hx-core"
import type { IComponentContext, SchedulerJob } from "@heleonix/hx-core"
import type { IComponentDefinition, IComponentUsage } from "@heleonix/hx-language"
import { PROPERTY_NAME_SEGMENT_SEPARATOR, getPropertySegments, joinFQPropertyName } from "@heleonix/hx-language"
import type { IWebDocument } from "../IWebDocument"
import { WebErrors } from "../errors/WebErrors"

type PropertyClassification = "event" | "property" | "attribute"

interface ListenerEntry {
  count: number
  stopListening: () => void
  subscribers: Set<(event: unknown) => void>
}

interface EventSubscriptionEntry {
  remove: () => void
  activeSubPaths: Set<string>
}

export class WebPlatformComponent<TNode = unknown> extends PlatformComponent {
  public static readonly hxName = "WebPlatformComponent"

  private document!: IWebDocument<TNode>

  private native!: TNode

  private readonly pendingProperties = new Map<string, unknown>()

  private readonly classifyCache = new Map<string, PropertyClassification>()

  private readonly eventSubscriptions = new Map<string, EventSubscriptionEntry>()

  private readonly listeners = new Map<string, ListenerEntry>()

  public get roots(): readonly TNode[] {
    return this.native === undefined ? [] : [this.native]
  }

  public static adopt<TNode>(
    context: IComponentContext,
    document: IWebDocument<TNode>,
    element: TNode,
  ): WebPlatformComponent<TNode> {
    const component = new WebPlatformComponent<TNode>(context)

    component.document = document
    component.native = element

    return component
  }

  public override setContent(content: string): void {
    this.scheduleWrite("textContent", content)
  }

  public override setProperty(property: string, value: unknown): void {
    this.scheduleWrite(property, value)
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
  ): Promise<void> {
    if (!(platformParent instanceof WebPlatformComponent)) {
      throw new HeleonixError(WebErrors.noWebParent, definition.tag)
    }

    this.document = (platformParent as WebPlatformComponent<TNode>).document
    this.native = this.document.createElement(definition.tag)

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

    const document = this.document
    const parentNative = (parent as WebPlatformComponent<TNode>).native
    const native = this.native
    const anchorNative =
      anchor instanceof WebPlatformComponent ? (anchor as WebPlatformComponent<TNode>).native : undefined

    this.context.scheduler.scheduleCommit(() => document.insertChild(parentNative, native, anchorNative))
  }

  public override unmount(): void {
    const parent = this.platformParent

    if (!(parent instanceof WebPlatformComponent)) {
      return
    }

    const document = this.document
    const parentNative = (parent as WebPlatformComponent<TNode>).native
    const native = this.native

    this.context.scheduler.scheduleCommit(() => document.removeChild(parentNative, native))
  }

  public override destroy(): void {
    super.destroy()

    for (const entry of this.eventSubscriptions.values()) {
      entry.remove()
    }

    this.eventSubscriptions.clear()

    this.classifyCache.clear()

    this.pendingProperties.clear()
  }

  public override activateEndpoint(localPath: string): void {
    const kind = this.classify(localPath)

    switch (kind) {
      case "event": {
        const sepIdx = localPath.indexOf(PROPERTY_NAME_SEGMENT_SEPARATOR)
        const eventName = sepIdx >= 0 ? localPath.slice(0, sepIdx) : localPath
        const subPath = sepIdx >= 0 ? localPath.slice(sepIdx + 1) : ""

        this.acquireEventSource(eventName, subPath)

        break
      }
      case "property": {
        // DOM → state for IDL props is explicit: bind `input.target.value` (or another event + path).
        break
      }
      default: {
        break
      }
    }
  }

  public override deactivateEndpoint(localPath: string): void {
    const kind = this.classify(localPath)

    switch (kind) {
      case "event": {
        const sepIdx = localPath.indexOf(PROPERTY_NAME_SEGMENT_SEPARATOR)
        const eventName = sepIdx >= 0 ? localPath.slice(0, sepIdx) : localPath
        const subPath = sepIdx >= 0 ? localPath.slice(sepIdx + 1) : ""

        this.releaseEventSource(eventName, subPath)

        break
      }
      case "property": {
        break
      }
      default: {
        break
      }
    }
  }

  private acquireEventSource(eventName: string, subPath: string): void {
    if (this.classify(eventName) !== "event") {
      return
    }

    let entry = this.eventSubscriptions.get(eventName)

    if (!entry) {
      const activeSubPaths = new Set<string>()

      const remove = this.addListener(eventName, (event) => {
        const payload = this.buildEventPayload(event, activeSubPaths)

        this.context.state.emitEvent(joinFQPropertyName(this.fqName, eventName), payload)
      })

      entry = { remove, activeSubPaths }

      this.eventSubscriptions.set(eventName, entry)
    }

    entry.activeSubPaths.add(subPath)
  }

  private releaseEventSource(eventName: string, subPath: string): void {
    const entry = this.eventSubscriptions.get(eventName)

    if (!entry) {
      return
    }

    entry.activeSubPaths.delete(subPath)

    if (entry.activeSubPaths.size === 0) {
      entry.remove()

      this.eventSubscriptions.delete(eventName)
    }
  }

  private classify(name: string): PropertyClassification {
    const cached = this.classifyCache.get(name)

    if (cached !== undefined) {
      return cached
    }

    const kind = this.classifyName(name)

    this.classifyCache.set(name, kind)

    return kind
  }

  private classifyName(name: string): PropertyClassification {
    const sepIdx = name.indexOf(PROPERTY_NAME_SEGMENT_SEPARATOR)
    const head = sepIdx >= 0 ? name.slice(0, sepIdx) : name

    if (this.document.hasEvent(this.native, head)) {
      return "event"
    }

    if (sepIdx < 0 && this.document.hasProperty(this.native, head)) {
      return "property"
    }

    return "attribute"
  }

  private writeAttribute(name: string, value: unknown): void {
    const normalized = this.normalizeAttribute(value)

    if (normalized === null || normalized === undefined || normalized === false) {
      this.document.removeAttribute(this.native, name)

      return
    }

    if (normalized === true) {
      this.document.setAttribute(this.native, name, "")

      return
    }

    this.document.setAttribute(this.native, name, normalized)
  }

  private addListener(eventName: string, handler: (event: unknown) => void): () => void {
    const native = this.native

    let entry = this.listeners.get(eventName)

    if (!entry) {
      const subscribers = new Set<(event: unknown) => void>()

      const stopListening = this.document.listen(native, eventName, (event) => {
        for (const sub of subscribers) {
          sub(event)
        }
      })

      entry = { count: 0, stopListening, subscribers }

      this.listeners.set(eventName, entry)
    }

    entry.subscribers.add(handler)
    entry.count++

    return () => {
      const e = this.listeners.get(eventName)

      if (!e) {
        return
      }

      e.subscribers.delete(handler)
      e.count--

      if (e.count <= 0) {
        e.stopListening()

        this.listeners.delete(eventName)
      }
    }
  }

  private scheduleWrite(property: string, value: unknown): void {
    this.pendingProperties.set(property, value)

    this.context.scheduler.scheduleCommit(this.flushProperties)
  }

  private readonly flushProperties: SchedulerJob = () => {
    for (const [name, value] of this.pendingProperties) {
      const kind = this.classify(name)

      switch (kind) {
        case "property":
          this.document.setProperty(this.native, name, value)
          break
        case "attribute":
          this.writeAttribute(name, value)
          break
        case "event":
          // Events are output-only; never written.
          break
      }
    }

    this.pendingProperties.clear()
  }

  private buildEventPayload(event: unknown, subPaths: Set<string>): Record<string, unknown> {
    const result: Record<string, unknown> = {}

    for (const path of subPaths) {
      if (!path) {
        continue
      }

      const segments = getPropertySegments(path)

      let src: Record<string, unknown> | null | undefined = event as Record<string, unknown>

      let dst: Record<string, unknown> = result

      let aborted = false

      for (let i = 0; i < segments.length - 1; i++) {
        const seg = segments[i]

        if (src == null || typeof src !== "object") {
          aborted = true

          break
        }

        const next = src[seg]

        if (next == null || typeof next !== "object") {
          aborted = true

          break
        }

        src = next as Record<string, unknown>

        const existing = dst[seg]

        if (existing === undefined || existing === null || typeof existing !== "object") {
          dst[seg] = {}
        }

        dst = dst[seg] as Record<string, unknown>
      }

      if (!aborted && src != null && typeof src === "object") {
        const last = segments[segments.length - 1]

        dst[last] = src[last]
      }
    }

    return result
  }

  private normalizeAttribute(value: unknown): string | boolean | null | undefined {
    if (value === null || value === undefined || typeof value === "boolean" || typeof value === "string") {
      return value
    }

    // eslint-disable-next-line @typescript-eslint/no-base-to-string
    return String(value)
  }
}
