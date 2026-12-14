import { Component } from "./Component"
import type { ComponentData } from "./ComponentData"
import type { FQPropertyName, IComponentDefinition, IComponentProperty, IComponentUsage } from "@heleonix/hx-language"
import {
  COMPONENT_NAME_SEGMENT_SEPARATOR,
  COMPONENT_PROPERTY_SEPARATOR,
  joinFQPropertyName,
  splitHandledPath,
} from "@heleonix/hx-language"
import type { PlatformComponent } from "./PlatformComponent"
import type { NoParts } from "./NoParts"
import type { IHandledSource } from "./IHandledSource"
import { ComponentManager } from "./ComponentManager"
import { ControlFollowers } from "./ControlFollowers"
import type { IEventHandling } from "./IEventHandling"
import { PatternFollower } from "./PatternFollower"
import type { Reach } from "./PatternFollower"
import type { MaybePromise } from "../common/MaybePromise"
import { thenMaybe } from "../common/thenMaybe"
import { HeleonixError } from "../errors/HeleonixError"
import { Errors } from "../errors/Errors"
import { reconcileBindings } from "./reconcileBindings"
import { isThenable } from "../common/isThenable"
import { StateAccess } from "../state/StateAccess"
import type { StateHandle } from "../state/StateHandle"
import { readUsagePlan } from "./readUsagePlan"
import { readDirectValue } from "./readDirectValue"

// What a named handler writes of each occurrence before its children read it:
// the payload of an event, or the value of a path, and where it comes from.
const VALUE_PROPERTIES = { event: "payload", change: "value" } as const

const SOURCE_PROPERTY = "source"

const SOURCE_STATE = "source.state"

// What a handler its template planned handles is matched by the plan.
const PLANNED = {}

// What `handleLatest()` collapses its occurrences under, and the changes of the
// one path a path of names reaches.
const LATEST = {}

const SINGLE = {}

type HandledKind = "event" | "change"

// Where each named handler writes its occurrences, opened as it first writes one:
// most handlers are unnamed, or never handle anything.
const outputs = new WeakMap<object, Map<string, StateHandle>>()

// What a named handler writes the value as, and where it comes from: for an
// event, the template it comes from, and its path held until it is handled.
interface IOccurrence {
  readonly property: string | undefined
  readonly value: unknown
  readonly source: IHandledSource | undefined
  readonly origin?: Component
  readonly held?: StateHandle
}

interface IEventOccurrence {
  readonly payload: object
  readonly source: IHandledSource | undefined
  readonly origin: Component | undefined
  readonly held: StateHandle | undefined
}

/**
 * A component that handles something - an event, a change - each time by building its children one after another,
 * statements that act as they are built, and destroying them once the last is done: `<OnRaising>`, `<OnUpdating>`.
 * It renders nothing and adds no name level of its own. It listens once its properties are bound, and again after
 * each update, and calls `handle()` or `handleLatest()` for what it hears; handlings run one after another, never two
 * at once. Editors expect statements among its children.
 *
 * A property declared `EventPattern` or `StatePattern` names what it handles with tags and wildcards among the
 * controls; `listenToEvents()` and `listenToChanges()` listen to what the text names, and a named handler writes each
 * occurrence's payload or value and source, which its children read as its properties.
 * @example
 * export class OnTick extends Handler<{ readonly interval: number }> {
 *   public static readonly hxName = "OnTick"
 *
 *   private timer: ReturnType<typeof setInterval> | undefined
 *
 *   protected listen(): void {
 *     this.stopListening()
 *     this.timer = setInterval(() => this.handleLatest(), Number(this.readProperty("interval")))
 *   }
 *
 *   protected stopListening(): void {
 *     clearInterval(this.timer)
 *   }
 * }
 */
export abstract class Handler<
  TProps extends ComponentData<TProps> = object,
  TEvents extends ComponentData<TEvents> = object,
> extends Component<TProps, TEvents, NoParts> {
  private handling: Promise<void> | undefined

  // The occurrences waiting to be handled once each, by what they collapse under.
  private latest: Map<unknown, IOccurrence | undefined> | undefined

  // What it listens to, and where: the one path a path of names reaches, or the
  // follower of the controls a path of tags and wildcards reaches.
  private pattern: string | undefined

  private kind: HandledKind | undefined

  private listening: StateHandle | PatternFollower | undefined

  private handled: IEventHandling | typeof PLANNED | undefined

  public override build(
    fqName: string,
    definition: IComponentDefinition,
    usage: IComponentUsage,
    parent: Component | undefined,
    scopedParent: Component | undefined,
    platformParent: PlatformComponent | undefined,
  ): MaybePromise<void> {
    return thenMaybe(super.build(fqName, definition, usage, parent, scopedParent, platformParent), () =>
      thenMaybe(this.applyBindings(readUsagePlan(usage).bound), () => (this.isDestroyed ? undefined : this.listen())),
    )
  }

  public override update(newDefinition: IComponentDefinition, newUsage: IComponentUsage): MaybePromise<void> {
    const bound = reconcileBindings(
      readUsagePlan(this.usage).bound,
      readUsagePlan(newUsage).bound,
      (property) => this.applyBinding(property),
      (property) => this.removeBinding(property),
      (property) => this.refreshBinding(property),
    )

    return thenMaybe(bound, () =>
      thenMaybe(super.update(newDefinition, newUsage), () => (this.isDestroyed ? undefined : this.listen())),
    )
  }

  public override destroy(): void {
    this.stopListening()
    this.stopListeningToPattern()

    for (const property of readUsagePlan(this.usage).bound) {
      this.removeBinding(property)
    }

    const written = outputs.get(this)

    if (written) {
      for (const handle of written.values()) {
        StateAccess.release(this.context.state, handle)
      }

      outputs.delete(this)
    }

    super.destroy()
  }

  /** Handles one occurrence, once the handlings before it are done. */
  protected handle(): void {
    void this.enqueue(() => this.pulse(undefined))
  }

  /** Handles what is current: occurrences arriving before their handling starts are handled once. */
  protected handleLatest(): void {
    this.queueLatest(LATEST, undefined)
  }

  /**
   * Listens to the events a pattern names - `saved`, `add:click`, `form.*:submit`, `**.button:click` - handling each
   * one; a named handler writes its payload as `payload` and where it comes from as `source` first.
   */
  protected listenToEvents(pattern: string): MaybePromise<void> {
    return this.listenTo(pattern, "event")
  }

  /**
   * Listens to the changes of the paths a pattern names - `count`, `card:title`, `**.input:value` - handling the
   * changes of each path collapsed, as `handleLatest()` does; a named handler writes the value as `value` and where it
   * comes from as `source` first.
   */
  protected listenToChanges(pattern: string): MaybePromise<void> {
    return this.listenTo(pattern, "change")
  }

  /** Stops listening to what `listenToEvents()` or `listenToChanges()` listens to. */
  protected stopListeningToPattern(): void {
    this.stopListeningAt()
    this.stopFollowing()
    this.stopHandling()

    this.pattern = undefined
    this.kind = undefined
  }

  /** The current value of one of its properties. */
  protected readProperty(name: string): unknown {
    const plan = readUsagePlan(this.usage)

    for (let i = 0; i < plan.direct.length; i++) {
      if (plan.direct[i].name === name) {
        return readDirectValue(plan, i)
      }
    }

    return StateAccess.read(this.context.state, this, name)
  }

  /** The state a path names as a binding in the handler's template reads it: `saved`, `add:click`, `card:title`. */
  protected resolvePath(path: string): FQPropertyName {
    return joinFQPropertyName(this.scopedParent?.fqName ?? "", path)
  }

  // Events are matched as they are raised. A path of changes of names is
  // listened to at its path, once the templates it passes - loaded as needed -
  // show none of its names is also a tag there; any other path of controls, at
  // each control it reaches.
  private listenTo(pattern: string, kind: HandledKind): MaybePromise<void> {
    if (pattern !== this.pattern || kind !== this.kind) {
      this.stopListeningToPattern()

      this.pattern = pattern
      this.kind = kind
    }

    const components = this.context.components
    const scope = this.scopedParent

    if (!scope || !(components instanceof ComponentManager)) {
      this.listenAt(pattern, kind)

      return
    }

    if (kind === "event") {
      this.handleEvents(pattern, scope, components)

      return
    }

    if (!pattern.includes(COMPONENT_PROPERTY_SEPARATOR)) {
      this.listenAt(pattern, kind)

      return
    }

    const isNamed = components.isNamePath(scope, pattern)

    if (isThenable(isNamed)) {
      return isNamed.then((value) => this.listenAs(value, pattern, kind, scope, components))
    }

    this.listenAs(isNamed, pattern, kind, scope, components)
  }

  private listenAs(
    isNamed: boolean,
    pattern: string,
    kind: HandledKind,
    scope: Component,
    components: ComponentManager,
  ): void {
    if (this.isDestroyed || pattern !== this.pattern || kind !== this.kind) {
      return
    }

    if (isNamed) {
      this.stopFollowing()
      this.listenAt(pattern, kind)
    } else {
      this.stopListeningAt()

      const { controls, member } = splitHandledPath(pattern)

      this.follow(controls, member, kind, scope, components)
    }
  }

  private listenAt(pattern: string, kind: HandledKind): void {
    if (this.listening !== undefined) {
      return
    }

    const state = this.context.state
    const handle = StateAccess.open(state, this.scopedParent, pattern)

    this.listening = handle

    if (kind === "event") {
      StateAccess.listen(state, handle, this.hear)
    } else {
      StateAccess.watch(state, handle, this.hear)
    }
  }

  private stopListeningAt(): void {
    const handle = this.listening

    if (handle === undefined || handle instanceof PatternFollower) {
      return
    }

    const state = this.context.state

    if (this.kind === "event") {
      StateAccess.unlisten(state, handle, this.hear)
    } else {
      StateAccess.unwatch(state, handle, this.hear)
    }

    this.listening = undefined
  }

  private follow(
    controls: readonly string[],
    member: string,
    kind: HandledKind,
    scope: Component,
    components: ComponentManager,
  ): void {
    if (this.listening instanceof PatternFollower) {
      return
    }

    const follower = new PatternFollower(
      this,
      scope,
      controls,
      member,
      this.context.state,
      components.followers,
      (reach, value) => this.receive(reach, value),
    )

    this.listening = follower

    follower.start()
  }

  private stopFollowing(): void {
    if (this.listening instanceof PatternFollower) {
      this.listening.stop()
      this.listening = undefined
    }
  }

  private handleEvents(pattern: string, scope: Component, components: ComponentManager): void {
    if (this.handled !== undefined) {
      return
    }

    if (components.followers.isPlanned(this)) {
      this.handled = PLANNED

      return
    }

    const handling = ControlFollowers.createHandling(pattern, this.usage, this)

    this.handled = handling

    components.followers.handle(handling, scope)
  }

  private stopHandling(): void {
    const handling = this.handled
    const components = this.context.components

    this.handled = undefined

    if (handling !== undefined && handling !== PLANNED && components instanceof ComponentManager) {
      components.followers.unhandle(handling as IEventHandling, this.scopedParent!)
    }
  }

  // Only a named handler's properties are read, so only it is told where an
  // event comes from.
  private receiveEvent(occurrence: IEventOccurrence): void {
    const isNamed = this.usage !== undefined && this.usage.name !== undefined

    void this.enqueue(() =>
      this.pulse({
        property: isNamed ? VALUE_PROPERTIES.event : undefined,
        value: occurrence.payload,
        source: occurrence.source,
        origin: isNamed ? occurrence.origin : undefined,
        held: occurrence.held,
      }),
    )
  }

  private readonly hear = (_fqPropertyName: FQPropertyName, value: unknown): void => {
    this.receive(undefined, value)
  }

  // Only a named handler's properties are read, so only it keeps occurrences.
  private receive(reach: Reach | undefined, value: unknown): void {
    const kind = this.kind!
    const occurrence =
      this.usage.name === undefined
        ? undefined
        : {
            property: VALUE_PROPERTIES[kind],
            value,
            source: reach ? (this.listening as PatternFollower).describe(reach) : this.describePath(),
          }

    if (kind === "event") {
      void this.enqueue(() => this.pulse(occurrence))
    } else {
      this.queueLatest(reach ?? SINGLE, occurrence)
    }
  }

  // Where the one path a path of names reaches is: the template itself, or the
  // control its names reach through the templates defining them.
  private describePath(): IHandledSource {
    const scope = this.scopedParent!
    const pattern = this.pattern!
    const separator = pattern.indexOf(COMPONENT_PROPERTY_SEPARATOR)

    if (separator < 0) {
      return { path: "", name: scope.usage.name, tag: scope.usage.tag }
    }

    const path = pattern.slice(0, separator)
    const components = this.context.components
    const resolved =
      components instanceof ComponentManager
        ? components.resolveNamedPath(scope, path.split(COMPONENT_NAME_SEGMENT_SEPARATOR))
        : undefined
    const named = isThenable(resolved) ? undefined : resolved

    return {
      path,
      name: named?.name ?? path.slice(path.lastIndexOf(COMPONENT_NAME_SEGMENT_SEPARATOR) + 1),
      tag: named?.tag ?? "",
    }
  }

  private queueLatest(key: unknown, occurrence: IOccurrence | undefined): void {
    const latest = (this.latest ??= new Map())
    const isQueued = latest.has(key)

    latest.set(key, occurrence)

    if (!isQueued) {
      void this.enqueue(() => this.pulseLatest(key))
    }
  }

  private enqueue(work: () => Promise<void>): Promise<void> {
    const previous = this.handling
    const queued = previous ? previous.catch(() => undefined).then(work) : Promise.resolve().then(work)

    this.handling = queued

    return queued
  }

  private pulseLatest(key: unknown): Promise<void> {
    const occurrence = this.latest!.get(key)

    this.latest!.delete(key)

    return this.pulse(occurrence)
  }

  private async pulse(occurrence: IOccurrence | undefined): Promise<void> {
    try {
      if (this.isDestroyed) {
        return
      }

      if (occurrence?.property !== undefined) {
        this.writeOutput(occurrence.property, occurrence.value)
        this.writeOutput(SOURCE_PROPERTY, occurrence.source)

        if (this.kind === "event") {
          this.aliasSourceState(occurrence.origin)
        }
      }

      await this.buildChildren()
    } finally {
      if (occurrence?.held !== undefined) {
        StateAccess.release(this.context.state, occurrence.held)
      }
    }
  }

  private async buildChildren(): Promise<void> {
    const { usage, parent, scopedParent, platformParent } = this

    try {
      for (const child of usage.children ?? []) {
        if (this.isDestroyed) {
          break
        }

        await this.attachChild(child, parent, scopedParent, platformParent)
      }
    } catch (e) {
      // A stop while the children build abandons the pulse.
      if (!(e instanceof HeleonixError) || e.code !== Errors.staleComponent.code) {
        throw e
      }
    } finally {
      await this.reconcileChildren(undefined, parent, scopedParent, platformParent)
    }
  }

  // `source.state` stands for the state of the template the event comes from,
  // held until the next one comes.
  private aliasSourceState(origin: Component | undefined): void {
    const state = this.context.state
    const written = outputs.get(this)!
    const previous = written.get(SOURCE_STATE)
    const root = origin && StateAccess.canAlias(this.context) ? StateAccess.findRoot(state, origin) : undefined

    if (root === previous) {
      return
    }

    if (previous !== undefined) {
      StateAccess.release(state, previous)
      written.delete(SOURCE_STATE)
    }

    if (root !== undefined) {
      StateAccess.retain(state, root)
      written.set(SOURCE_STATE, root)
    }

    StateAccess.setAliases(state, written.get(SOURCE_PROPERTY)!, root && new Map([[SOURCE_STATE, root]]))
  }

  private writeOutput(name: string, value: unknown): void {
    const state = this.context.state
    let written = outputs.get(this)

    if (!written) {
      written = new Map()
      outputs.set(this, written)
    }

    let handle = written.get(name)

    if (handle === undefined) {
      handle = StateAccess.open(state, this, name)
      written.set(name, handle)

      StateAccess.retain(state, handle)
    }

    StateAccess.write(state, handle, value)
  }

  // An unnamed handler's literal is its own, never addressed or watched from
  // outside, so it is read from its usage, kept nowhere else.
  private applyBindings(properties: readonly IComponentProperty[]): MaybePromise<void> {
    let chain: MaybePromise<void> = undefined

    for (const property of properties) {
      chain = isThenable(chain) ? chain.then(() => this.applyBinding(property)) : this.applyBinding(property)
    }

    return chain
  }

  private applyBinding(property: IComponentProperty): MaybePromise<void> {
    if (this.isDestroyed) {
      return
    }

    return StateAccess.bindAt(this.context, this, property.name, property, this.scopedParent)
  }

  private removeBinding(property: IComponentProperty): void {
    StateAccess.unbindAt(this.context, this, property.name, this.scopedParent)
  }

  private refreshBinding(property: IComponentProperty): MaybePromise<void> {
    if (this.isDestroyed) {
      return
    }

    return StateAccess.rebindAt(this.context, this, property.name, property, this.scopedParent)
  }

  /**
   * Starts listening for what it handles once its properties are bound, and follows them after each update; its build
   * or update is done once what it returns is.
   */
  protected abstract listen(): MaybePromise<void>

  /** Stops listening, as it is destroyed. */
  protected abstract stopListening(): void
}
