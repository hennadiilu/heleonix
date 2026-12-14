import type { IComponentDefinition, IComponentOverride, IComponentUsage } from "@heleonix/hx-language"
import type { ComponentData } from "./ComponentData"
import type { PlatformComponent } from "./PlatformComponent"
import type { IComponentContext } from "./IComponentContext"
import type { ComponentParts } from "./ComponentParts"
import type { MaybePromise } from "../common/MaybePromise"
import type { InterestNode } from "../state/InterestNode"
import { isThenable } from "../common/isThenable"
import { thenMaybe } from "../common/thenMaybe"
import { StateAccess } from "../state/StateAccess"

const EMPTY_COMPONENTS: readonly Component[] = Object.freeze([])

const EMPTY_USAGES: readonly IComponentUsage[] = Object.freeze([])

const EMPTY_OVERRIDES: readonly IComponentOverride[] = Object.freeze([])

const ANONYMOUS_KEY_MARKER = "#"

function generateChildKey(usage: IComponentUsage, counters: Map<string, number>): string {
  if (usage.name !== undefined) {
    return `${usage.tag}_${usage.name}`
  }

  const index = counters.get(usage.tag) ?? 0

  counters.set(usage.tag, index + 1)

  return `${usage.tag}_${ANONYMOUS_KEY_MARKER}${index}`
}

function collectSources(children: readonly Component[], oldIndexes: ReadonlyMap<Component, number>): number[] {
  const sources = new Array<number>(children.length)

  for (let i = 0; i < children.length; i++) {
    sources[i] = oldIndexes.get(children[i]) ?? -1
  }

  return sources
}

// The children that stay where they are, given the old position of each - or
// -1, for one new: those whose old positions form the longest increasing run.
// Every other one, and each new one, is placed anew.
function collectStaying(sources: readonly number[]): boolean[] {
  const count = sources.length
  const previous = new Array<number>(count)
  const tails: number[] = []

  for (let i = 0; i < count; i++) {
    const source = sources[i]

    if (source < 0) {
      continue
    }

    let low = 0
    let high = tails.length

    if (high > 0 && sources[tails[high - 1]] < source) {
      low = high
    } else {
      while (low < high) {
        const middle = (low + high) >>> 1

        if (sources[tails[middle]] < source) {
          low = middle + 1
        } else {
          high = middle
        }
      }
    }

    previous[i] = low > 0 ? tails[low - 1] : -1
    tails[low] = i
  }

  const staying = new Array<boolean>(count).fill(false)

  for (let i = tails.length > 0 ? tails[tails.length - 1] : -1; i >= 0; i = previous[i]) {
    staying[i] = true
  }

  return staying
}

/**
 * A component: `TProps` and `TEvents` are the properties it is given and the events it raises, `TParts` what it builds
 * in its own scope and what each part is given (see `ComponentParts`) - left out, overrides on its usages go unchecked.
 */
// Whether the children were built from the usages, one each, in their order.
function isEachUsage(children: readonly Component[], usages: readonly IComponentUsage[]): boolean {
  if (children.length !== usages.length) {
    return false
  }

  for (let i = 0; i < children.length; i++) {
    if (children[i].usage !== usages[i]) {
      return false
    }
  }

  return true
}

export abstract class Component<
  TProps extends ComponentData<TProps> = object,
  TEvents extends ComponentData<TEvents> = object,
  TParts extends ComponentParts<TParts> | undefined = undefined,
> {
  private _fqName = ""

  private _definition: IComponentDefinition | undefined

  private _usage: IComponentUsage | undefined

  private _parent: Component | undefined

  private _platformParent: PlatformComponent | undefined

  private _scopedParent: Component | undefined

  private _children: Component[] | undefined

  private _owner: Component | undefined

  private _isDestroyed = false

  // What the components manager keeps of a component it builds. The run it was
  // built in, which a child inherits from its parent, so work resumed after a
  // stop is recognized as stale even when it only reaches the manager once the
  // stop has already happened; -1 until the manager builds or destroys it.
  private _run = -1

  // Descent remainders (`sub.Button:Component`) pushed onto the instance that
  // starts the deeper scope; consulted when that instance renders its own definition.
  private _inherited: readonly IComponentOverride[] = EMPTY_OVERRIDES

  // The dimension the component was last resolved for, and its scope's revision
  // then: an update changing neither, nor its usage, has nothing to do.
  private _dimensionKey = ""

  private _scopeSeen = 0

  // Bumped whenever what the component gives those in its scope may change - its
  // overrides, what it addresses to named controls, the dimension - so they
  // update too, even with the usages they had.
  private _scopeRevision = 0

  // The root of its state, held once its paths are first reached through it.
  private _stateRoot: InterestNode | undefined = undefined

  public constructor(protected readonly context: IComponentContext) {}

  public get fqName(): string {
    return this._fqName
  }

  public get definition(): IComponentDefinition {
    return this._definition!
  }

  public get usage(): IComponentUsage {
    return this._usage!
  }

  public get parent(): Component | undefined {
    return this._parent
  }

  public get platformParent(): PlatformComponent | undefined {
    return this._platformParent
  }

  public get scopedParent(): Component | undefined {
    return this._scopedParent
  }

  public get children(): readonly Component[] {
    return this._children ?? EMPTY_COMPONENTS
  }

  // Async work a component resumes after it was destroyed - a stop landing in
  // the middle of an update - checks this, so it binds nothing into the next run.
  protected get isDestroyed(): boolean {
    return this._isDestroyed
  }

  protected get ownHost(): PlatformComponent | undefined {
    return undefined
  }

  protected get firstHost(): PlatformComponent | undefined {
    const own = this.ownHost

    if (own) {
      return own
    }

    for (const child of this.children) {
      const host = child.firstHost

      if (host) {
        return host
      }
    }

    return undefined
  }

  // Done once it returns, unless it returns a promise: a component builds as far
  // as it can right away, waiting only for what is not at hand yet.
  public build(
    fqName: string,
    definition: IComponentDefinition,
    usage: IComponentUsage,
    parent: Component | undefined,
    scopedParent: Component | undefined,
    platformParent: PlatformComponent | undefined,
  ): MaybePromise<void> {
    this._fqName = fqName
    this._definition = definition
    this._usage = usage
    this._parent = parent
    this._scopedParent = scopedParent
    this._platformParent = platformParent
  }

  public mount(anchor?: PlatformComponent): void {
    const children = this._children

    if (!children) {
      return
    }

    let next = anchor

    for (let i = children.length - 1; i >= 0; i--) {
      const child = children[i]

      child.mount(next)

      next = child.firstHost ?? next
    }
  }

  public update(newDefinition: IComponentDefinition, newUsage: IComponentUsage): MaybePromise<void> {
    this._definition = newDefinition
    this._usage = newUsage
  }

  public unmount(): void {}

  public destroy(): void {
    this._isDestroyed = true

    this.destroyChildren()

    StateAccess.close(this.context.state, this)

    this._owner = undefined
    this._platformParent = undefined
    this._scopedParent = undefined
    this._parent = undefined
    this._usage = undefined
    this._definition = undefined
    this._fqName = ""
  }

  protected attachChild(
    usage: IComponentUsage,
    parent: Component | undefined,
    scopedParent: Component | undefined,
    platformParent: PlatformComponent | undefined,
  ): MaybePromise<Component> {
    return thenMaybe(this.context.components.build(usage, parent, scopedParent, platformParent), (child) => {
      if (!this._children) {
        this._children = []
      }

      child._owner = this

      this._children.push(child)

      return child
    })
  }

  // One after another, in order: each child is built before the next starts.
  // The children first attached are kept in an array of their own number.
  protected attachChildren(
    usages: readonly IComponentUsage[] | undefined,
    parent: Component | undefined,
    scopedParent: Component | undefined,
    platformParent: PlatformComponent | undefined,
  ): MaybePromise<void> {
    if (!usages) {
      return undefined
    }

    const isFirst = this._children === undefined

    return thenMaybe(this.attachFrom(usages, 0, parent, scopedParent, platformParent), () => {
      if (isFirst && this._children !== undefined) {
        this._children = this._children.slice()
      }
    })
  }

  // A child given the usage it has is kept as it is once nothing around it
  // changed either; with `keepsSameUsage`, even then - for a caller that
  // recreates only the usages that changed, as a list does for its items.
  // Done once it returns, unless it returns a promise: one child after another,
  // each waited for only when it is not done at once.
  protected reconcileChildren(
    newUsages: readonly IComponentUsage[] | undefined,
    parent: Component | undefined,
    scopedParent: Component | undefined,
    platformParent: PlatformComponent | undefined,
    keepsSameUsage = false,
  ): MaybePromise<void> {
    const usages = newUsages ?? EMPTY_USAGES

    if (usages.length > 0 && isEachUsage(this.children, usages)) {
      return keepsSameUsage ? undefined : this.updateFrom(usages, 0, undefined)
    }

    if (keepsSameUsage) {
      return this.reconcileKept(usages, parent, scopedParent, platformParent)
    }

    const oldByKey = new Map<string, Component>()
    const oldCounters = new Map<string, number>()
    const oldIndexes = new Map<Component, number>()
    const previous = this.children

    for (let i = 0; i < previous.length; i++) {
      const child = previous[i]

      oldByKey.set(generateChildKey(child.usage, oldCounters), child)
      oldIndexes.set(child, i)
    }

    const newCounters = new Map<string, number>()
    const reconciled: Component[] = []
    const keep = (child: Component): void => {
      child._owner = this

      reconciled.push(child)
    }
    const reconcileFrom = (start: number): MaybePromise<void> => {
      for (let i = start; i < usages.length; i++) {
        const newUsage = usages[i]
        const key = generateChildKey(newUsage, newCounters)
        const existing = oldByKey.get(key)
        let next: MaybePromise<Component>

        if (existing) {
          oldByKey.delete(key)

          next = this.context.components.isSettled(existing, newUsage)
            ? existing
            : this.context.components.update(existing, newUsage)
        } else {
          next = this.context.components.build(newUsage, parent, scopedParent, platformParent)
        }

        if (isThenable(next)) {
          return next.then((child) => {
            keep(child)

            return reconcileFrom(i + 1)
          })
        }

        keep(next)
      }
    }

    return thenMaybe(reconcileFrom(0), () => {
      this._children = reconciled.length > 0 ? reconciled : undefined

      // Before placing: a departing child's host must be out of the way, or it
      // would still be a candidate anchor for the ones that stay.
      for (const removed of oldByKey.values()) {
        this.context.components.destroy(removed)
      }

      this.placeChildren(collectSources(reconciled, oldIndexes), 0)
    })
  }

  // A child keeps its component as long as it is given the same usage, wherever
  // it moved: the runs unchanged at both ends are left as they are, the children
  // between matched by their usages, and a usage none had is given the child of
  // its key among those left, or built.
  private reconcileKept(
    usages: readonly IComponentUsage[],
    parent: Component | undefined,
    scopedParent: Component | undefined,
    platformParent: PlatformComponent | undefined,
  ): MaybePromise<void> {
    const previous = this.children
    let start = 0
    let oldEnd = previous.length
    let newEnd = usages.length

    while (start < oldEnd && start < newEnd && previous[start].usage === usages[start]) {
      start++
    }

    while (oldEnd > start && newEnd > start && previous[oldEnd - 1].usage === usages[newEnd - 1]) {
      oldEnd--
      newEnd--
    }

    const oldIndexes = new Map<IComponentUsage, number>()

    for (let i = start; i < oldEnd; i++) {
      if (!oldIndexes.has(previous[i].usage)) {
        oldIndexes.set(previous[i].usage, i)
      }
    }

    const isTaken = new Array<boolean>(oldEnd - start).fill(false)
    const sources = new Array<number>(newEnd - start).fill(-1)
    let isEachKept = true

    for (let i = start; i < newEnd; i++) {
      const index = oldIndexes.get(usages[i])

      if (index !== undefined && !isTaken[index - start]) {
        isTaken[index - start] = true
        sources[i - start] = index
      } else {
        isEachKept = false
      }
    }

    const oldByKey = new Map<string, number>()

    if (!isEachKept) {
      const oldCounters = new Map<string, number>()

      for (let i = start; i < oldEnd; i++) {
        if (!isTaken[i - start]) {
          oldByKey.set(generateChildKey(previous[i].usage, oldCounters), i)
        }
      }
    }

    const reconciled = previous.slice(0, start)
    const newCounters = new Map<string, number>()
    const keep = (child: Component, i: number, source: number): void => {
      child._owner = this
      sources[i - start] = child === previous[source] ? source : -1

      reconciled.push(child)
    }
    const reconcileFrom = (index: number): MaybePromise<void> => {
      for (let i = index; i < newEnd; i++) {
        if (sources[i - start] >= 0) {
          reconciled.push(previous[sources[i - start]])

          continue
        }

        const newUsage = usages[i]
        const key = generateChildKey(newUsage, newCounters)
        const source = oldByKey.get(key) ?? -1
        let next: MaybePromise<Component>

        if (source >= 0) {
          const existing = previous[source]

          oldByKey.delete(key)
          isTaken[source - start] = true

          next = this.context.components.isSettled(existing, newUsage)
            ? existing
            : this.context.components.update(existing, newUsage)
        } else {
          next = this.context.components.build(newUsage, parent, scopedParent, platformParent)
        }

        if (isThenable(next)) {
          return next.then((child) => {
            keep(child, i, source)

            return reconcileFrom(i + 1)
          })
        }

        keep(next, i, source)
      }
    }

    return thenMaybe(reconcileFrom(start), () => {
      for (let i = oldEnd; i < previous.length; i++) {
        reconciled.push(previous[i])
      }

      this._children = reconciled.length > 0 ? reconciled : undefined

      for (let i = start; i < oldEnd; i++) {
        if (!isTaken[i - start]) {
          this.context.components.destroy(previous[i])
        }
      }

      this.placeChildren(sources, start)
    })
  }

  // Children given the usages they have, in their order, are each updated where
  // they stand; one an update replaced is placed as reconciling would place it.
  private updateFrom(
    usages: readonly IComponentUsage[],
    start: number,
    replaced: Map<number, Component> | undefined,
  ): MaybePromise<void> {
    const children = this.children

    for (let i = start; i < usages.length; i++) {
      const existing = children[i]

      if (this.context.components.isSettled(existing, usages[i])) {
        continue
      }

      const next = this.context.components.update(existing, usages[i])

      if (isThenable(next)) {
        return next.then((child) =>
          this.updateFrom(usages, i + 1, child === existing ? replaced : (replaced ?? new Map()).set(i, child)),
        )
      }

      if (next !== existing) {
        ;(replaced ??= new Map()).set(i, next)
      }
    }

    if (replaced) {
      this.placeReplaced(replaced)
    }
  }

  private placeReplaced(replaced: ReadonlyMap<number, Component>): void {
    const previous = this.children
    const oldIndexes = new Map<Component, number>()
    const reconciled = previous.slice()

    for (let i = 0; i < previous.length; i++) {
      oldIndexes.set(previous[i], i)
    }

    for (const [index, child] of replaced) {
      child._owner = this
      reconciled[index] = child
    }

    this._children = reconciled
    this.placeChildren(collectSources(reconciled, oldIndexes), 0)
  }

  private attachFrom(
    usages: readonly IComponentUsage[],
    start: number,
    parent: Component | undefined,
    scopedParent: Component | undefined,
    platformParent: PlatformComponent | undefined,
  ): MaybePromise<void> {
    for (let i = start; i < usages.length; i++) {
      const attached = this.attachChild(usages[i], parent, scopedParent, platformParent)

      if (isThenable(attached)) {
        return attached.then(() => this.attachFrom(usages, i + 1, parent, scopedParent, platformParent))
      }
    }
  }

  // The children from `from` on, one for each of `sources`: each placed anew is
  // mounted before the first host after it, looked for only up to where the
  // last one placed found its own.
  private placeChildren(sources: readonly number[], from: number): void {
    const children = this._children

    if (!children) {
      return
    }

    const staying = collectStaying(sources)
    const to = from + sources.length
    let scanned = to
    let anchor: PlatformComponent | undefined
    let isAnchorFound = false

    for (let i = to - 1; i >= from; i--) {
      if (staying[i - from]) {
        continue
      }

      for (let k = i + 1; k < scanned; k++) {
        const host = children[k].firstHost

        if (host) {
          anchor = host
          isAnchorFound = true

          break
        }
      }

      if (!isAnchorFound) {
        anchor = this.findAnchorAfter(to)
        isAnchorFound = true
      }

      scanned = i + 1
      children[i].mount(anchor)
    }
  }

  private findAnchorAfter(index: number): PlatformComponent | undefined {
    const children = this.children

    for (let i = index; i < children.length; i++) {
      const host = children[i].firstHost

      if (host) {
        return host
      }
    }

    if (this.ownHost) {
      return undefined
    }

    const owner = this._owner

    if (!owner) {
      return undefined
    }

    const ownIndex = owner._children?.indexOf(this) ?? -1

    return ownIndex < 0 ? undefined : owner.findAnchorAfter(ownIndex + 1)
  }

  private destroyChildren(): void {
    const children = this._children

    if (!children) {
      return
    }

    this._children = undefined

    for (const child of children) {
      this.context.components.destroy(child)
    }
  }
}
