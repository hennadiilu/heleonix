import type { IComponentUsage } from "@heleonix/hx-language"
import {
  COMPONENT_NAME_SEGMENT_SEPARATOR,
  CONTROL_WILDCARD,
  DEEP_CONTROL_WILDCARD,
  EVENT_ATTRIBUTE,
  splitHandledPath,
} from "@heleonix/hx-language"
import type { Component } from "./Component"
import { PlatformComponent } from "./PlatformComponent"
import type { IStaticNode } from "./IStaticNode"
import type { IStaticTemplate } from "./IStaticTemplate"
import type { PatternFollower } from "./PatternFollower"
import type { IEventHandling } from "./IEventHandling"
import type { IHandledSource } from "./IHandledSource"
import type { Handler } from "./Handler"
import { isHandledEvent } from "./isHandledEvent"
import { HeleonixError } from "../errors/HeleonixError"
import { Errors } from "../errors/Errors"

const HANDLER_TAG = "OnRaising"

const NO_HANDLINGS: readonly IEventHandling[] = Object.freeze([])

interface ILevel {
  readonly tag: string
  readonly name?: string
}

// What a handled path reaches from its scope, of either kind: at most `depth`
// levels below it, ending at a control named or tagged `end` - any, with none.
interface IHandledPattern {
  readonly controls: readonly string[]
  readonly depth: number
  readonly end: string | undefined
}

// What the paths of one kind reach, so a control none of them could reach is
// passed at once.
interface ITally {
  count: number
  depth: number
  // The depth planned paths reach, for as long as the application runs.
  floor: number
  readonly ends: Map<string, number>
  openEnds: number
}

// The children of a template to build, and the handlers of events it plans in
// their place.
interface ITemplatePlan {
  readonly built: readonly IComponentUsage[]
  readonly planned: readonly IEventHandling[]
}

interface IOnly {
  readonly pattern: IHandledPattern
  readonly scope: Component
}

type PatternVisitor<T extends IHandledPattern> = (pattern: T, scope: Component, count: number) => void

// The levels a control is reached through, the control first, then each
// component whose template the one before stands in; reused by every match.
const levels: ILevel[] = []

// Whether the controls of a path match the levels below a scope - `levels[count - 1]`
// standing in the scope's template, `levels[0]` the control - each segment a name
// or a tag of its level, `*` any one level, `**` any number of them.
function matchLevels(controls: readonly string[], segment: number, count: number, level: number): boolean {
  for (; segment < controls.length; segment++) {
    const expected = controls[segment]

    if (expected === DEEP_CONTROL_WILDCARD) {
      if (segment === controls.length - 1) {
        return true
      }

      for (let skipped = level; skipped <= count; skipped++) {
        if (matchLevels(controls, segment + 1, count, skipped)) {
          return true
        }
      }

      return false
    }

    if (level >= count) {
      return false
    }

    const actual = levels[count - 1 - level]

    if (expected !== CONTROL_WILDCARD && expected !== actual.name && expected !== actual.tag) {
      return false
    }

    level++
  }

  return level === count
}

function isReachedBy(pattern: IHandledPattern, count: number): boolean {
  return count <= pattern.depth && matchLevels(pattern.controls, 0, count, 0)
}

function isEventHandling(pattern: IHandledPattern): pattern is IEventHandling {
  return "event" in pattern
}

function createTally(): ITally {
  return { count: 0, depth: 0, floor: 0, ends: new Map(), openEnds: 0 }
}

function mayEnd(tally: ITally, level: ILevel): boolean {
  return tally.openEnds > 0 || tally.ends.has(level.tag) || (level.name !== undefined && tally.ends.has(level.name))
}

function addCount(counts: Map<string, number>, key: string, delta: number): void {
  const count = (counts.get(key) ?? 0) + delta

  if (count > 0) {
    counts.set(key, count)
  } else {
    counts.delete(key)
  }
}

// Where the control of the `count` levels matched last is, from the template
// they stand in; the template itself, `self`, with none.
function describeLevels(count: number, self: Component | undefined): IHandledSource {
  if (count === 0) {
    return { path: "", name: self?.usage.name, tag: self?.usage.tag ?? "" }
  }

  let path = ""

  for (let i = count - 1; i >= 0; i--) {
    const level = levels[i]
    const segment = level.name ?? level.tag

    path = path ? `${path}${COMPONENT_NAME_SEGMENT_SEPARATOR}${segment}` : segment
  }

  return { path, name: levels[0].name, tag: levels[0].tag }
}

// The events an `<OnRaising>` of a template handles, when nothing but a literal
// path is given to it, so it need not be built before one comes.
function readPlannedPattern(usage: IComponentUsage): string | undefined {
  const properties = usage.properties

  if (
    usage.tag !== HANDLER_TAG ||
    usage.overrides?.length ||
    properties?.length !== 1 ||
    properties[0].name !== EVENT_ATTRIBUTE ||
    properties[0].type !== "literal" ||
    properties[0].converters?.length
  ) {
    return undefined
  }

  const pattern: unknown = JSON.parse(properties[0].value)

  return isHandledEvent(pattern) ? pattern : undefined
}

// A control a follower reaches keeps its properties in state, where it reads them.
function expose(control: Component): void {
  if (control instanceof PlatformComponent) {
    control["exposeProperties"]()
  }
}

function ignoreStale(e: unknown): void {
  if (!(e instanceof HeleonixError) || e.code !== Errors.staleComponent.code) {
    throw e
  }
}

// What handles the controls a handled path of names, tags and wildcards reaches,
// by the template it stands in. A handler of changes follows the controls it
// reaches, told of each as the control comes - once its own properties are set -
// and as it goes. A handler of events is matched as an event is raised, from the
// raising control's own template up through the enclosing ones; a template's own
// `<OnRaising>` with a literal path is planned with the template, and built only
// once an event it handles comes. Nothing is looked at while nothing handles.
export class ControlFollowers {
  private readonly byScope = new Map<Component, IHandledPattern[]>()

  private changes = createTally()

  private events = createTally()

  // What the handlers of events built and planned handle.
  private readonly eventNames = new Map<string, number>()

  private plans = new WeakMap<readonly IComponentUsage[], ITemplatePlan>()

  // The tags of the unnamed nodes static content renders, which only a path of
  // events ending in one of them, or in a wildcard, could reach.
  private readonly staticTags = new Set<string>()

  private isReached = false

  public constructor(
    // Whether a component's template is built from its plan.
    private readonly isPlanning: (scope: Component) => boolean,
  ) {}

  public static createHandling(pattern: string, usage: IComponentUsage, handler: Handler | undefined): IEventHandling {
    const { controls, member } = splitHandledPath(pattern)
    const last = controls.length > 0 ? controls[controls.length - 1] : CONTROL_WILDCARD

    return {
      controls,
      event: member,
      depth: controls.includes(DEEP_CONTROL_WILDCARD) ? Infinity : controls.length,
      end: last === CONTROL_WILDCARD || last === DEEP_CONTROL_WILDCARD ? undefined : last,
      usage,
      handler,
    }
  }

  public clear(): void {
    this.byScope.clear()
    this.changes = createTally()
    this.events = createTally()
    this.eventNames.clear()
    this.plans = new WeakMap()
  }

  // A follower is told of every control already built that it reaches, and
  // static content it reaches renders as components from then on.
  public follow(follower: PatternFollower, scope: Component): void {
    this.add(follower, scope)

    if (follower.controls.length === 1 && follower.controls[0] === DEEP_CONTROL_WILDCARD) {
      follower.reach(scope, scope.fqName)
    }

    this.reachBuilt({ pattern: follower, scope }, scope, follower)
  }

  public unfollow(follower: PatternFollower, scope: Component): void {
    this.remove(follower, scope)
  }

  // Once a control is built: the handlers of its changes, its initial values
  // being none.
  public attachBuilt(control: Component): void {
    if (this.changes.count > 0 && mayEnd(this.changes, control.usage)) {
      this.forEachReaching(
        this.changes,
        control.usage,
        undefined,
        control.scopedParent,
        undefined,
        (follower: PatternFollower) => {
          if (follower.owner !== control) {
            expose(control)
            follower.reach(control, control.fqName)
          }
        },
      )
    }
  }

  public detach(control: Component): void {
    if (this.changes.count > 0 && mayEnd(this.changes, control.usage)) {
      this.forEachReaching(
        this.changes,
        control.usage,
        undefined,
        control.scopedParent,
        undefined,
        (follower: PatternFollower) => follower.leave(control),
      )
    }
  }

  // Whether a handler of changes would follow a control of the usage, standing
  // in the template given.
  public isFollowed(usage: IComponentUsage, scopedParent: Component | undefined): boolean {
    if (this.changes.count === 0 || !mayEnd(this.changes, usage)) {
      return false
    }

    this.isReached = false
    this.forEachReaching(this.changes, usage, undefined, scopedParent, undefined, this.markReached)

    return this.isReached
  }

  // Static content renders no control of its own, and an unnamed node of it
  // raises no event, so content a path would reach renders as components.
  public isStaticReached(template: IStaticTemplate, host: PlatformComponent): boolean {
    return (
      this.isReachedIn(this.changes, template.nodes, host.scopedParent, undefined) ||
      this.isReachedIn(this.events, template.nodes, host.scopedParent, undefined)
    )
  }

  public addStaticTag(tag: string): void {
    this.staticTags.add(tag)
  }

  // The children of a template to build: the handlers of events it plans are
  // left out.
  public plan(usages: readonly IComponentUsage[]): readonly IComponentUsage[] {
    let plan = this.plans.get(usages)

    if (!plan) {
      plan = this.createPlan(usages)
      this.plans.set(usages, plan)
    }

    return plan.built
  }

  // Whether a handler is one its template planned, matched by its plan.
  public isPlanned(handler: Component): boolean {
    const scope = handler.scopedParent

    if (!scope || handler.parent !== scope) {
      return false
    }

    for (const handling of this.findPlanned(scope)) {
      if (handling.usage === handler.usage) {
        return true
      }
    }

    return false
  }

  // A handler built handles the events of the controls its path reaches from
  // its template - static content it reaches renders as components from then on.
  public handle(handling: IEventHandling, scope: Component): void {
    this.add(handling, scope)

    if (handling.controls.length > 0 && (handling.end === undefined || this.staticTags.has(handling.end))) {
      this.reachBuilt({ pattern: handling, scope }, scope, undefined)
    }
  }

  public unhandle(handling: IEventHandling, scope: Component): void {
    this.remove(handling, scope)
  }

  // Whether a handler built or planned handles the event of some control.
  public isHandled(event: string): boolean {
    return this.eventNames.has(event)
  }

  // Each handler of the event whose path reaches the control raising it - a
  // component, `self`, or a node of static content - innermost template first:
  // the control's own, then the one it stands in, and each enclosing that one. A
  // named handler is told where it comes from.
  public matchEvent(
    level: ILevel,
    self: Component | undefined,
    scopedParent: Component | undefined,
    event: string,
    visit: (handling: IEventHandling, scope: Component, source: IHandledSource | undefined) => void,
  ): void {
    if (!this.eventNames.has(event)) {
      return
    }

    this.forEachReaching(
      this.events,
      level,
      self,
      scopedParent,
      undefined,
      (handling: IEventHandling, scope, count) => {
        if (handling.event === event) {
          visit(handling, scope, handling.usage.name === undefined ? undefined : describeLevels(count, self))
        }
      },
    )
  }

  private add(pattern: IHandledPattern, scope: Component): void {
    const patterns = this.byScope.get(scope)

    if (patterns) {
      patterns.push(pattern)
    } else {
      this.byScope.set(scope, [pattern])
    }

    this.count(pattern, 1)
  }

  private remove(pattern: IHandledPattern, scope: Component): void {
    const patterns = this.byScope.get(scope)
    const index = patterns ? patterns.indexOf(pattern) : -1

    if (index < 0) {
      return
    }

    if (patterns!.length === 1) {
      this.byScope.delete(scope)
    } else {
      patterns!.splice(index, 1)
    }

    this.count(pattern, -1)

    const tally = this.readTally(pattern)

    if (pattern.depth === tally.depth) {
      tally.depth = tally.floor

      for (const others of this.byScope.values()) {
        for (const other of others) {
          if (this.readTally(other) === tally) {
            tally.depth = Math.max(tally.depth, other.depth)
          }
        }
      }
    }
  }

  private readTally(pattern: IHandledPattern): ITally {
    return isEventHandling(pattern) ? this.events : this.changes
  }

  // A path of no controls reaches its own template alone.
  private count(pattern: IHandledPattern, delta: number): void {
    const tally = this.readTally(pattern)

    tally.count += delta

    if (delta > 0) {
      tally.depth = Math.max(tally.depth, pattern.depth)
    }

    if (isEventHandling(pattern)) {
      addCount(this.eventNames, pattern.event, delta)
    }

    if (pattern.controls.length === 0) {
      return
    }

    if (pattern.end === undefined) {
      tally.openEnds += delta
    } else {
      addCount(tally.ends, pattern.end, delta)
    }
  }

  private findPlanned(scope: Component): readonly IEventHandling[] {
    const children = this.isPlanning(scope) ? scope.definition.children : undefined

    return (children && this.plans.get(children)?.planned) ?? NO_HANDLINGS
  }

  private createPlan(usages: readonly IComponentUsage[]): ITemplatePlan {
    let built: IComponentUsage[] | undefined
    let planned: IEventHandling[] | undefined

    for (let i = 0; i < usages.length; i++) {
      const usage = usages[i]
      const pattern = readPlannedPattern(usage)

      if (pattern === undefined) {
        built?.push(usage)

        continue
      }

      built ??= usages.slice(0, i)

      const handling = ControlFollowers.createHandling(pattern, usage, undefined)

      ;(planned ??= []).push(handling)

      this.count(handling, 1)
      this.events.floor = Math.max(this.events.floor, handling.depth)
    }

    return { built: built ?? usages, planned: planned ?? NO_HANDLINGS }
  }

  // Each path of a kind - or the one given - reaching the level from its scope:
  // `self`'s own first, with no level, then the template the level stands in and
  // each enclosing that one.
  private forEachReaching<T extends IHandledPattern>(
    tally: ITally,
    level: ILevel,
    self: Component | undefined,
    scopedParent: Component | undefined,
    only: IOnly | undefined,
    visit: PatternVisitor<T>,
  ): void {
    if (self !== undefined) {
      this.visitScope(tally, self, 0, only, visit)
    }

    const depth = only ? only.pattern.depth : tally.depth
    let count = 1

    levels.length = 0
    levels.push(level)

    for (let scope = scopedParent; scope !== undefined && count <= depth; scope = scope.scopedParent) {
      this.visitScope(tally, scope, count, only, visit)

      if (only && scope === only.scope) {
        break
      }

      levels.push(scope.usage)
      count++
    }
  }

  private visitScope<T extends IHandledPattern>(
    tally: ITally,
    scope: Component,
    count: number,
    only: IOnly | undefined,
    visit: PatternVisitor<T>,
  ): void {
    if (only) {
      if (scope === only.scope && isReachedBy(only.pattern, count)) {
        visit(only.pattern as T, scope, count)
      }

      return
    }

    const patterns = this.byScope.get(scope)

    if (patterns) {
      for (let i = 0; i < patterns.length; i++) {
        if (this.readTally(patterns[i]) === tally && isReachedBy(patterns[i], count)) {
          visit(patterns[i] as T, scope, count)
        }
      }
    }

    if (tally === this.events) {
      const planned = this.findPlanned(scope)

      for (let i = 0; i < planned.length; i++) {
        if (isReachedBy(planned[i], count)) {
          visit(planned[i] as IHandledPattern as T, scope, count)
        }
      }
    }
  }

  // A named node of static content raises its events itself.
  private isReachedIn(
    tally: ITally,
    nodes: readonly IStaticNode[],
    scopedParent: Component | undefined,
    only: IOnly | undefined,
  ): boolean {
    if (tally.openEnds === 0 && tally.ends.size === 0) {
      return false
    }

    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i]

      if ((tally === this.changes || node.name === undefined) && mayEnd(tally, node)) {
        this.isReached = false
        this.forEachReaching(tally, node, undefined, scopedParent, only, this.markReached)

        if (this.isReached) {
          return true
        }
      }

      if (this.isReachedIn(tally, node.children, scopedParent, only)) {
        return true
      }
    }

    return false
  }

  // Each control already built below `node` a follower now reaches, and static
  // content a path now reaches rendering as components from then on.
  private reachBuilt(only: IOnly, node: Component, follower: PatternFollower | undefined): void {
    const tally = follower ? this.changes : this.events

    for (const child of node.children) {
      if (child.usage === undefined) {
        continue
      }

      if (follower && child !== follower.owner && mayEnd(tally, child.usage)) {
        this.forEachReaching(tally, child.usage, undefined, child.scopedParent, only, () => {
          expose(child)
          follower.reach(child, child.fqName)
        })
      }

      const template = child instanceof PlatformComponent ? child["template"] : undefined

      if (template && this.isReachedIn(tally, template.nodes, child.scopedParent, only)) {
        void (child as PlatformComponent)["dissolveStatic"]().catch(ignoreStale)
      }

      this.reachBuilt(only, child, follower)
    }
  }

  private readonly markReached = (): void => {
    this.isReached = true
  }
}
