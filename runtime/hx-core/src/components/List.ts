import { Component } from "./Component"
import type { IComponentDefinition, IComponentProperty, IComponentUsage } from "@heleonix/hx-language"
import {
  COMPONENT_PROPERTY_SEPARATOR,
  PROPERTY_NAME_SEGMENT_SEPARATOR,
  joinFQComponentName,
  joinPropertySegments,
} from "@heleonix/hx-language"
import type { PlatformComponent } from "./PlatformComponent"
import type { StateChangedHandler } from "../state/StateChangedHandler"
import type { MaybePromise } from "../common/MaybePromise"
import { thenMaybe } from "../common/thenMaybe"
import { HeleonixError } from "../errors/HeleonixError"
import { Errors } from "../errors/Errors"
import type { IViewport } from "../platform/IViewport"
import type { IViewportSpan } from "../platform/IViewportSpan"
import type { Orientation } from "../platform/Orientation"
import { reconcileBindings } from "./reconcileBindings"
import { ItemSizes } from "./ItemSizes"
import { StateAccess } from "../state/StateAccess"
import type { StateHandle } from "../state/StateHandle"
import type { InterestNode } from "../state/InterestNode"
import type { NodeWatcher } from "../state/NodeWatcher"

const ITEMS_PROPERTY = "items"

const KEY_PROPERTY = "key"

const ITEM_SIZE_PROPERTY = "itemSize"

const ESTIMATED_ITEM_SIZE_PROPERTY = "estimatedItemSize"

const OVERSCAN_PROPERTY = "overscan"

const ORIENTATION_PROPERTY = "orientation"

const TOTAL_PROPERTY = "total"

const THRESHOLD_PROPERTY = "threshold"

const LOADING_PROPERTY = "loading"

const SCROLL_TO_PROPERTY = "scrollTo"

const SCROLL_ALIGN_PROPERTY = "scrollAlign"

const STICK_TO_END_PROPERTY = "stickToEnd"

const INITIAL_COUNT_PROPERTY = "initialCount"

const ITEM_TAG = "Item"

const PLACEHOLDER_TAG = "Placeholder"

const EMPTY_TAG = "Empty"

const LOADING_TAG = "Loading"

const ITEM_PROPERTY = "item"

// Starts the name of each item, so no key names one the same as anything else
// built in the list: a part unnamed, given a number, nor one an override targets.
const ITEM_NAME_MARKER = "$"

const INDEX_PROPERTY = "index"

const SELECTED_PROPERTY = "selected"

const IS_SELECTED_PROPERTY = "isSelected"

const RANGE_CHANGED_EVENT = "rangeChanged"

const END_REACHED_EVENT = "endReached"

const START_REACHED_EVENT = "startReached"

const DEFAULT_OVERSCAN = 3

const DEFAULT_THRESHOLD = 5

const DEFAULT_INITIAL_COUNT = 10

// Below this, a distance along the axis is layout noise, not a move.
const SCROLL_TOLERANCE = 1

const WATCHED_PROPERTIES: ReadonlySet<string> = new Set([
  ITEMS_PROPERTY,
  KEY_PROPERTY,
  ITEM_SIZE_PROPERTY,
  ESTIMATED_ITEM_SIZE_PROPERTY,
  OVERSCAN_PROPERTY,
  ORIENTATION_PROPERTY,
  TOTAL_PROPERTY,
  THRESHOLD_PROPERTY,
  LOADING_PROPERTY,
  SCROLL_TO_PROPERTY,
  SCROLL_ALIGN_PROPERTY,
  STICK_TO_END_PROPERTY,
  INITIAL_COUNT_PROPERTY,
])

// The properties each part is given by the list itself, which its `Part:`
// properties of the same name do not override.
const OWN_PROPERTIES: Readonly<Record<string, readonly string[]>> = {
  [ITEM_TAG]: [ITEM_PROPERTY, INDEX_PROPERTY, IS_SELECTED_PROPERTY],
  [PLACEHOLDER_TAG]: [INDEX_PROPERTY],
  [EMPTY_TAG]: [],
  [LOADING_TAG]: [],
}

// Not yet written to an item: unlike any value an item can hold.
const UNWRITTEN: unique symbol = Symbol("unwritten")

// An item's usage names it; its `item` and `index` the list writes itself, the
// item at the position `bound` - so a move only writes them anew, leaving the
// usage and the item as they are - and hears the item write its `item`, which it
// writes to the items at that position, and its `isSelected`. `value` is what
// its `item` holds, `index` where it was rendered, `bound` `-1` once it is no
// longer bound.
class RenderedItem implements NodeWatcher {
  public bound = -1

  public value: unknown = UNWRITTEN

  public itemHandle: StateHandle | undefined = undefined

  public indexHandle: StateHandle | undefined = undefined

  public selectedHandle: StateHandle | undefined = undefined

  public isSelected: boolean | undefined = undefined

  public constructor(
    private readonly list: List,
    public name: string,
    public index: number,
    public usage: IComponentUsage,
    public readonly fqName: string,
  ) {}

  public applyNodeChange(node: InterestNode | string, newValue: unknown): void {
    if (node === this.itemHandle) {
      this.list["writeItem"](this, newValue)
    } else {
      this.list["selectItem"](this, newValue === true)
    }
  }
}

const NO_ITEMS: readonly unknown[] = Object.freeze([])

const NO_SPARE: readonly RenderedItem[] = Object.freeze([])

const NO_PROPERTIES: IComponentProperty[] = []

// What an item is selected by: the field `key` names, or the item itself.
function readIdentity(item: unknown, key: unknown): unknown {
  if (typeof key !== "string" || key === "") {
    return item
  }

  return item !== null && typeof item === "object" ? (item as Record<string, unknown>)[key] : undefined
}

function readSelection(value: unknown): ReadonlySet<unknown> {
  return new Set(Array.isArray(value) ? value : value === undefined || value === null ? [] : [value])
}

// What a render puts in place: the usages, and - rendering only the items in
// view - the room the spacers keep for those before and after them, and where
// to scroll once they do.
interface IComposition {
  usages: IComponentUsage[]
  layout?: { startSize: number; endSize: number }
  visible?: { first: number; last: number; count: number }
  scroll?: number
}

// The item first in view and where it stood, how far into it the view starts,
// and the items rendered around it, in order, each with where it stood.
interface IAnchor {
  identity: string
  index: number
  inset: number
  rendered: readonly (readonly [identity: string, index: number])[]
}

// How far around where an item stood it is looked for before through every item.
const NEAR = 32

function isNameable(name: string): boolean {
  return name !== "" && !name.includes(PROPERTY_NAME_SEGMENT_SEPARATOR) && !name.includes(COMPONENT_PROPERTY_SEPARATOR)
}

// What tells an item apart as the list arranges its positions: its key, or - a
// position without an item, or with a key no name can be - the position itself.
function identify(items: readonly unknown[], key: string, index: number): string {
  const item = items[index]
  const name = item === undefined ? "" : readKeyName(item, key)

  return isNameable(name) ? name : `${COMPONENT_PROPERTY_SEPARATOR}${index}`
}

function readKeyName(item: unknown, key: string): string {
  const value = item !== null && typeof item === "object" ? (item as Record<string, unknown>)[key] : undefined

  return typeof value === "string" || typeof value === "number" ? String(value) : ""
}

// Where the value an item held stands now, when it moved as far as the item
// before it did, or one position either way.
function findMoved(items: readonly unknown[], value: unknown, bound: number, shift: number): number {
  const shifted = bound + shift

  if (shift !== 0 && shifted >= 0 && shifted < items.length && items[shifted] === value) {
    return shifted
  }

  if (bound > 0 && items[bound - 1] === value) {
    return bound - 1
  }

  return items[bound + 1] === value && bound + 1 < items.length ? bound + 1 : -1
}

function moveSpan(span: IViewportSpan, start: number): IViewportSpan {
  return { start, end: start + Math.max(span.end - span.start, 0) }
}

function readCount(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.floor(value) : fallback
}

function readSize(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined
}

/**
 * Renders each of its items with its `Item`, in order, and follows the items as they change. Give `Item` a component
 * with `Item:Component="UserRow"`, `Item:Component={@Components.row}` or an inline `<Item:Component>` template; it
 * reads the item as `{item}` - `{item.fullname}` - and its position as `{index}`, and every other `Item:` property is
 * given to each item: `Item:selected={selectedId}` is `{selected}` there. The item is bound both ways, so a write
 * inside it - `item.fullname` - reaches the items. Without `Item:Component` an item is a bare `<Item>`, rendering nothing.
 * With `key`, an item keeps its component while it moves; without it, an item is its position. It adds no element of
 * its own: the items stand in its place.
 *
 * Given its items' size - `itemSize` when all are as big, `estimatedItemSize` when each is measured as laid out - it
 * renders only those in view, and as many more on each side as `overscan` says, in whatever scrolls it: an element or
 * the page. With `itemSize`, an item scrolled out of view lends its component to one scrolled in, rebound to show that
 * one, so scrolling builds none: what a component keeps of its own, beyond its `item`, `index` and `Item:` properties,
 * goes with it. `total` says how many positions there are when not all are loaded yet: one whose item is missing shows the
 * `Placeholder` part. Near the end of the positions it raises `endReached`, near the start `startReached`, so an action
 * loads more; `loading` says one does. `Empty` renders while there are no items, `Loading` after them while loading.
 * With `key`, a measured size stays with its item as the item moves, and items added or removed before those in view
 * leave them where they are - older messages loading above those of a chat. `stickToEnd` keeps the list's end in view,
 * as a chat or a log does, and `scrollTo` scrolls to a position, placed in view as `scrollAlign` says.
 * @example <List name="users" items={users} key="id" Item:Component="UserRow" Item:selected={selectedId} />
 * @example <List name="feed" items={posts} key="id" estimatedItemSize={120} loading={isLoading} Item:Component="Post"
 * Loading:Component="Spinner" />
 */
export class List<T = unknown> extends Component<
  {
    /** The items, each rendered by `Item`: any binding source holding an array - `{users}`, `{form:rows}`. */
    items: readonly T[]

    /** The field telling items apart as they change, so each keeps its component while it moves: `id`. */
    key?: string

    /**
     * The item selected - its `key` field, or the item itself without a `key` - or an array of them, for several:
     * each item's `isSelected` tells whether it is among them, and an item writing its `isSelected` adds itself or
     * takes itself out. Bound both ways, as `selected={selectedId}`; only the items whose `isSelected` changes hear of it.
     */
    selected?: unknown

    /** The size every item takes along the list's axis - in pixels on the web - so only those in view render. */
    itemSize?: number

    /** The size an item is taken to have until it is measured, so only those in view render, each measured as laid out. */
    estimatedItemSize?: number

    /** How many items render beyond those in view, on each side. @default 3 */
    overscan?: number

    /** The axis the items are laid along. @default 'vertical' */
    orientation?: "vertical" | "horizontal"

    /** How many positions there are, the items not loaded yet included: each missing one shows the `Placeholder` part. */
    total?: number

    /** How many positions from the end `endReached` is raised, and from the start `startReached`. @default 5 */
    threshold?: number

    /** Whether more items are loading: `endReached` and `startReached` wait, and the `Loading` part renders. */
    loading?: boolean

    /** The position to scroll to, each time it changes, placed in view as `scrollAlign` says. */
    scrollTo?: number

    /**
     * Where the position `scrollTo` scrolls to stands in the view: at its start, center or end, or - `nearest` - wherever
     * scrolling as little as possible puts it in view, not scrolling when it is. @default 'start'
     */
    scrollAlign?: "start" | "center" | "end" | "nearest"

    /**
     * Whether the list keeps its end in view, as a chat or a log does: it starts at its end, and while its end is in view,
     * items added or growing keep it there. Scrolled away from the end, it stays where it was scrolled to until scrolled
     * back.
     */
    stickToEnd?: boolean

    /** How many items render before the list knows what is in view - a server rendering the page, the first frame. @default 10 */
    initialCount?: number
  },
  {
    /** The positions in view changed: the first and the last, overscan aside. */
    rangeChanged: {
      first: number
      last: number
    }

    /** The positions in view came within `threshold` of the end, while not `loading`: `count` positions so far. */
    endReached: {
      count: number
    }

    /** The positions in view came within `threshold` of the start, while not `loading`: `count` positions so far. */
    startReached: {
      count: number
    }
  },
  {
    /** One for each item, rendered by `Item:Component`, given the list's other `Item:` properties as well. */
    Item: {
      /** The item, bound both ways to its place in the list's items: a write to `item.fullname` reaches them. */
      item: T

      /** The item's position in the list's items, from 0. */
      index: number

      /** Whether the item is among the list's `selected`; writing it selects the item or takes it out. */
      isSelected: boolean
    }

    /** One for each position in view whose item is not loaded yet, rendered by `Placeholder:Component`. */
    Placeholder: {
      /** The position whose item is not loaded yet. */
      index: number
    }

    /** Rendered by `Empty:Component` while there are no items and none are loading. */
    Empty: Record<never, never>

    /** Rendered by `Loading:Component`, after the items, while more are loading. */
    Loading: Record<never, never>
  }
> {
  public static readonly hxName = "List"

  // The build, each change of the items and each update, one after another,
  // as for `<If>`: a change arriving while items still build waits for them.
  private rendering: Promise<void> = Promise.resolve()

  private rendered = new Map<string, RenderedItem>()

  private placeholders = new Map<number, IComponentUsage>()

  // Each part by its tag, `null` for one no component is given for.
  private readonly parts = new Map<string, IComponentUsage | null>()

  // The position each usage rendered stands for, to measure it.
  private positions = new Map<IComponentUsage, number>()

  private viewport: IViewport | undefined

  private orientation: Orientation = "vertical"

  private readonly sizes = new ItemSizes(undefined, 1)

  // The items the positions stood for when last arranged, and the key telling
  // them apart, when there is one.
  private arranged: { items: readonly unknown[]; key: string | undefined; count: number } | undefined

  // Whether something besides the view changed since the last render - the
  // items or a property - and the view as measured for it: with one size for
  // every item, a view measured where it was leaves nothing to render.
  private isChanged = true

  private composedAt: IViewportSpan | undefined

  // What was found of the items - where each one wanted stands, or that it is
  // gone - so items looked for again among the same ones are not looked for twice.
  private located: { items: readonly unknown[]; key: string; found: Map<string, number>; gone: Set<string> } | undefined

  // Where the view was taken to be after the last render, and - with
  // `stickToEnd` - whether the list follows its end.
  private view: IViewportSpan | undefined

  private isFollowing = true

  // The item kept where it was as items were added or removed before it, until
  // scrolled: what the items rendered before it grew moves it, not what the item
  // the view starts in did.
  private kept: string | undefined

  private spacers: { start: IComponentUsage; end: IComponentUsage } | undefined

  private range: { first: number; last: number } | undefined

  private endReachedAt: number | undefined

  private startReachedAt: number | undefined

  private scrolledTo: unknown

  // A change heard while the build runs waits for it, and finds nothing to
  // render when the build failed.
  private isBuilt = false

  // Whether the items rendered lend their components as they leave the view,
  // and how many slots were named so far.
  private isLending = false

  private slots = 0

  // Whether the list is given `selected`, so each item is told whether it is selected.
  private isSelecting = false

  // The `Item:` properties of the list, standing for its own nodes in each item.
  private aliases: Map<string, StateHandle> | undefined

  private aliased: readonly string[] | undefined

  public override async build(
    fqName: string,
    definition: IComponentDefinition,
    usage: IComponentUsage,
    parent: Component | undefined,
    scopedParent: Component | undefined,
    platformParent: PlatformComponent | undefined,
  ): Promise<void> {
    await super.build(fqName, definition, usage, parent, scopedParent, platformParent)

    await this.enqueue(async () => {
      await this.applyBindings(usage.properties)

      this.isSelecting = this.hasProperty(SELECTED_PROPERTY)
      this.scrolledTo = this.readValue(SCROLL_TO_PROPERTY)

      const composition = this.compose(false)

      await this.attachChildren(composition.usages, this, this, platformParent)

      this.isBuilt = true

      this.settle(composition)
    })
  }

  public override update(newDefinition: IComponentDefinition, newUsage: IComponentUsage): Promise<void> {
    return this.enqueue(async () => {
      if (this.isDestroyed) {
        return
      }

      const oldProperties = this.usage.properties

      await super.update(newDefinition, newUsage)

      await reconcileBindings(
        oldProperties,
        newUsage.properties,
        (property) => this.applyBinding(property),
        (property) => this.removeBinding(property),
        (property) => this.refreshBinding(property),
      )

      this.parts.clear()
      this.placeholders.clear()
      this.isSelecting = this.hasProperty(SELECTED_PROPERTY)

      const composition = this.compose(false)

      await this.reconcileChildren(composition.usages, this, this, this.platformParent)

      this.settle(composition)
    })
  }

  public override destroy(): void {
    for (const property of this.usage.properties ?? []) {
      this.removeBinding(property)
    }

    for (const rendered of this.rendered.values()) {
      this.unbindItem(rendered)
    }

    this.rendered.clear()
    this.releaseAliases()

    this.viewport?.dispose()
    this.viewport = undefined

    super.destroy()
  }

  private enqueue(work: () => Promise<void>): Promise<void> {
    const queued = this.rendering.catch(() => undefined).then(work)

    this.rendering = queued

    return queued
  }

  private compose(isReused: boolean): IComposition {
    const value = this.readValue(ITEMS_PROPERTY)
    const items: readonly unknown[] = Array.isArray(value) ? value : []
    const loading = this.readValue(LOADING_PROPERTY) === true
    const count = Math.max(items.length, readCount(this.readValue(TOTAL_PROPERTY), 0))
    const viewport = this.syncViewport()

    if (!viewport) {
      const usages = this.createPositionUsages(items, 0, items.length, isReused, false)

      return { usages: this.appendStateParts(usages, count, loading) }
    }

    const measured = viewport.readSpan()

    this.composedAt = measured

    const span = this.positionView(viewport, measured, items, count)
    const overscan = readCount(this.readValue(OVERSCAN_PROPERTY), DEFAULT_OVERSCAN)
    const initial = Math.min(count, readCount(this.readValue(INITIAL_COUNT_PROPERTY), DEFAULT_INITIAL_COUNT))
    const startsAtEnd = this.readValue(STICK_TO_END_PROPERTY) === true
    const visible = span ? this.findVisible(span, count) : undefined
    const from = visible ? Math.max(0, visible.first - overscan) : startsAtEnd ? count - initial : 0
    const to = visible ? Math.min(count, visible.last + 1 + overscan) : startsAtEnd ? count : initial
    const positions = this.createPositionUsages(items, from, to, isReused, true)
    const end = from + positions.length
    const spacers = this.spacers!
    const usages = this.appendStateParts([spacers.start, ...positions, spacers.end], count, loading)
    const isMoved = span && measured && Math.abs(span.start - measured.start) >= SCROLL_TOLERANCE

    return {
      usages,
      layout: {
        startSize: this.sizes.findOffset(from),
        endSize: this.sizes.findOffset(count) - this.sizes.findOffset(end),
      },
      visible: visible && { ...visible, count },
      scroll: isMoved ? span.start : undefined,
    }
  }

  // Rendering only the items in view takes their size and a platform measuring
  // where the list stands; without either, every item renders.
  private syncViewport(): IViewport | undefined {
    const itemSize = readSize(this.readValue(ITEM_SIZE_PROPERTY))
    const estimate = readSize(this.readValue(ESTIMATED_ITEM_SIZE_PROPERTY)) ?? itemSize
    const orientation: Orientation = this.readValue(ORIENTATION_PROPERTY) === "horizontal" ? "horizontal" : "vertical"
    const viewports = this.context.viewports

    if (estimate === undefined || !viewports || orientation !== this.orientation) {
      this.viewport?.dispose()
      this.viewport = undefined
      this.orientation = orientation
    }

    if (estimate === undefined || !viewports) {
      return undefined
    }

    this.sizes.configure(itemSize, estimate)

    if (!this.viewport) {
      this.viewport = viewports.createViewport(this, orientation, this.handleViewportChanged)
      this.spacers = { start: { tag: this.viewport.spacerTag }, end: { tag: this.viewport.spacerTag } }
    }

    return this.viewport
  }

  // Where the view will be once this render is laid out: where the platform
  // measured it, moved by what the items above it grew, by the items added or
  // removed before it, to the end while following it, and to the position
  // scrolled to - the window following it there before the platform scrolls.
  private positionView(
    viewport: IViewport,
    measured: IViewportSpan | undefined,
    items: readonly unknown[],
    count: number,
  ): IViewportSpan | undefined {
    if (measured && this.view && Math.abs(measured.start - this.view.start) >= SCROLL_TOLERANCE) {
      this.kept = undefined
    }

    const shift = this.measure(viewport, measured)
    const key = this.readValue(KEY_PROPERTY)
    const isKeyed = typeof key === "string" && key !== ""
    const arranged = this.arranged
    const isArranged =
      arranged !== undefined &&
      arranged.key === key &&
      arranged.count === count &&
      (!isKeyed || arranged.items === items)

    if (!measured) {
      if (!isArranged) {
        this.arrange(items, isKeyed ? key : undefined, count)
      }

      return undefined
    }

    const stickToEnd = this.readValue(STICK_TO_END_PROPERTY) === true
    let span = moveSpan(measured, measured.start + shift)

    this.isFollowing = !stickToEnd || this.isAtEnd(measured) || (this.isFollowing && !this.isScrolledBack(measured))

    if (!isArranged) {
      const anchor = stickToEnd && this.isFollowing ? undefined : this.findAnchor(span)

      this.arrange(items, isKeyed ? key : undefined, count)

      const start = anchor && this.findAnchoredStart(anchor)

      this.kept = start === undefined ? undefined : anchor?.identity
      span = start === undefined ? span : moveSpan(span, start)
    }

    const end = this.sizes.findOffset(count)

    if (stickToEnd && this.isFollowing && span.end < end - SCROLL_TOLERANCE) {
      this.kept = undefined
      span = moveSpan(span, end - Math.max(span.end - span.start, 0))
    }

    span = this.alignView(span, count, stickToEnd)
    this.view = span

    return span
  }

  // The sizes of the items rendered, as laid out - those above the first in view,
  // or the item kept, moving it by what they grew.
  private measure(viewport: IViewport, span: IViewportSpan | undefined): number {
    const kept = this.kept === undefined ? undefined : this.rendered.get(this.kept)?.index
    const first = kept ?? (span ? this.sizes.findIndex(span.start) : 0)
    let shift = 0

    for (const child of this.children) {
      const index = this.positions.get(child.usage)
      const size = index === undefined ? undefined : viewport.readSize(child)

      if (index !== undefined && size !== undefined) {
        const before = this.sizes.readSize(index)

        if (this.sizes.setSize(index, size) && index < first) {
          shift += size - before
        }
      }
    }

    return shift
  }

  private arrange(items: readonly unknown[], key: string | undefined, count: number): void {
    this.sizes.arrange(count, key === undefined ? undefined : (index) => identify(items, key, index))
    this.arranged = { items, key, count }
  }

  private isAtEnd(span: IViewportSpan): boolean {
    return span.end >= this.sizes.findOffset(this.arranged?.count ?? 0) - SCROLL_TOLERANCE
  }

  // Scrolled toward the start since the last render - by whoever scrolls, as
  // the list itself never does while following its end.
  private isScrolledBack(measured: IViewportSpan): boolean {
    return (
      this.view !== undefined && measured.end > measured.start && measured.start < this.view.start - SCROLL_TOLERANCE
    )
  }

  // Items added or removed before those in view leave them where they are: the
  // first in view keeps its place - as long as those rendered keep their order,
  // as reordering the items is no adding or removing.
  private findAnchor(span: IViewportSpan): IAnchor | undefined {
    const arranged = this.arranged

    if (
      arranged?.key === undefined ||
      arranged.count === 0 ||
      span.end <= 0 ||
      span.start >= this.sizes.findOffset(arranged.count)
    ) {
      return undefined
    }

    const first = this.sizes.findIndex(Math.max(span.start, 0))
    const rendered: (readonly [string, number])[] = []

    for (const item of this.rendered.values()) {
      rendered.push([item.name, item.index])
    }

    return {
      identity: identify(arranged.items, arranged.key, first),
      index: first,
      inset: span.start - this.sizes.findOffset(first),
      rendered,
    }
  }

  private findAnchoredStart(anchor: IAnchor): number | undefined {
    const { items, key } = this.arranged!
    const indices = this.locate(items, key!, new Map([[anchor.identity, anchor.index], ...anchor.rendered]))
    const index = indices.get(anchor.identity)
    let last = -1

    for (const [identity] of anchor.rendered) {
      const moved = indices.get(identity)

      if (moved !== undefined && moved < last) {
        return undefined
      }

      last = moved ?? last
    }

    return index === undefined ? undefined : this.sizes.findOffset(index) + anchor.inset
  }

  // A change of `scrollTo` - once the view is known, so the position has a
  // place to go to.
  private alignView(span: IViewportSpan, count: number, stickToEnd: boolean): IViewportSpan {
    const target = this.readValue(SCROLL_TO_PROPERTY)

    if (target === this.scrolledTo) {
      return span
    }

    this.scrolledTo = target

    if (typeof target !== "number" || !Number.isFinite(target) || count === 0) {
      return span
    }

    const start = this.findAlignedStart(Math.min(Math.max(Math.floor(target), 0), count - 1), span)
    const aligned = start === undefined ? span : moveSpan(span, start)

    this.kept = start === undefined ? this.kept : undefined

    if (stickToEnd) {
      this.isFollowing = this.isAtEnd(aligned)
    }

    return aligned
  }

  // `nearest` leaves a position in view - or covering it - where it is, and
  // otherwise brings in the edge it is beyond, its start when bigger than the view.
  private findAlignedStart(index: number, span: IViewportSpan): number | undefined {
    const offset = this.sizes.findOffset(index)
    const size = this.sizes.readSize(index)
    const length = Math.max(span.end - span.start, 0)
    const isBefore = offset < span.start
    const isAfter = offset + size > span.end

    switch (this.readValue(SCROLL_ALIGN_PROPERTY)) {
      case "end":
        return offset + size - length
      case "center":
        return offset + (size - length) / 2
      case "nearest":
        if (isBefore === isAfter) {
          return undefined
        }

        return isBefore === size <= length ? offset : offset + size - length
      default:
        return offset
    }
  }

  // With no positions the list is all end: in view, it is its end that is.
  private findVisible(span: IViewportSpan, count: number): { first: number; last: number } {
    if (count === 0) {
      return { first: 0, last: -1 }
    }

    const first = this.sizes.findIndex(span.start)
    const last = this.sizes.findIndex(Math.max(span.start, span.end - 1))

    return { first, last }
  }

  // An item rendered before keeps the usage it was given, wherever it moved, so
  // the reconcile leaves it as it is; only its `item` and `index` follow it. A
  // missing item shows a placeholder - when given one; otherwise rendering stops
  // at it, the spacer after keeping its room. Rendering only the items in view,
  // all of one size, an item that left the view lends its component to one that
  // came into it, rebound to that one's position - so its components are named
  // by the slot they fill rather than by the item.
  private createPositionUsages(
    items: readonly unknown[],
    from: number,
    to: number,
    isReused: boolean,
    isWindowed: boolean,
  ): IComponentUsage[] {
    const key = this.readValue(KEY_PROPERTY)
    const extras = this.collectItemProperties()
    const selection = this.isSelecting ? readSelection(this.readValue(SELECTED_PROPERTY)) : undefined
    if (isReused && !isWindowed && !this.isLending) {
      const arranged = this.arrangeRendered(items, key, selection)

      if (arranged !== undefined) {
        return arranged
      }
    }

    const placeholder = isWindowed ? this.findPart(PLACEHOLDER_TAG) : undefined
    const isLending = isWindowed && this.sizes.isFixed
    const rendered = new Map<string, RenderedItem>()
    const placeholders = new Map<number, IComponentUsage>()
    const usages: IComponentUsage[] = []

    if (isLending !== this.isLending) {
      this.releaseRendered()

      this.isLending = isLending
    }

    const spare = isLending && isReused ? this.collectSpare(items, from, to, key) : NO_SPARE
    let lent = 0

    this.positions = new Map()

    for (let index = from; index < to; index++) {
      const item = items[index]

      if (item === undefined && isWindowed) {
        if (!placeholder) {
          break
        }

        const usage = this.placeholders.get(index) ?? this.createPlaceholderUsage(index, placeholder)

        placeholders.set(index, usage)
        this.positions.set(usage, index)
        usages.push(usage)

        continue
      }

      const name = this.readItemName(item, index, key)

      if (rendered.has(name)) {
        throw new HeleonixError(Errors.invalidListKey, this.fqName, name)
      }

      let last = this.rendered.get(name)
      const isLent = last === undefined && lent < spare.length

      if (isLent) {
        last = spare[lent++]
      }

      const usage =
        isReused && last
          ? last.usage
          : this.createItemUsage(last?.usage.name ?? this.createItemName(name, isLending), extras)
      const entry = last ?? new RenderedItem(this, name, index, usage, joinFQComponentName(this.fqName, usage.name))

      entry.name = name
      entry.index = index
      entry.usage = usage

      if (isLent || entry.bound !== index) {
        this.bindItem(entry, index, items)
      } else {
        this.writeValue(entry, item)
      }

      if (selection) {
        this.markItem(entry, selection.has(readIdentity(item, key)))
      }

      rendered.set(name, entry)
      this.positions.set(usage, index)
      usages.push(usage)
    }

    const lentOut = lent > 0 ? new Set(spare.slice(0, lent)) : undefined

    for (const last of this.rendered.values()) {
      if (rendered.get(last.name) !== last && !lentOut?.has(last)) {
        this.unbindItem(last)
      }
    }

    this.rendered = rendered
    this.placeholders = placeholders

    return usages
  }

  // When the items still rendered are all there are, each where it was followed
  // to, their usages in that order: none is built, and those that left - let go
  // of as they did - are forgotten.
  private arrangeRendered(
    items: readonly unknown[],
    key: unknown,
    selection: ReadonlySet<unknown> | undefined,
  ): IComponentUsage[] | undefined {
    const count = items.length

    if (this.rendered.size < count) {
      return undefined
    }

    const usages = new Array<IComponentUsage>(count)
    let placed = 0
    let left: string[] | undefined

    for (const entry of this.rendered.values()) {
      const bound = entry.bound

      if (bound < 0) {
        ;(left ??= []).push(entry.name)

        continue
      }

      if (bound >= count || usages[bound] !== undefined) {
        return undefined
      }

      usages[bound] = entry.usage
      entry.index = bound
      placed++

      this.writeValue(entry, items[bound])

      if (selection) {
        this.markItem(entry, selection.has(readIdentity(items[bound], key)))
      }
    }

    if (placed !== count) {
      return undefined
    }

    for (const name of left ?? []) {
      this.rendered.delete(name)
    }

    return usages
  }

  // The items rendered that leave the view: those whose positions are not among
  // the ones rendered now.
  private collectSpare(items: readonly unknown[], from: number, to: number, key: unknown): readonly RenderedItem[] {
    if (this.rendered.size === 0) {
      return NO_SPARE
    }

    const isKeyed = typeof key === "string" && key !== ""
    const kept = new Set<string>()
    const spare: RenderedItem[] = []

    for (let index = from; index < to; index++) {
      if (items[index] !== undefined) {
        kept.add(isKeyed ? readKeyName(items[index], key) : String(index))
      }
    }

    for (const rendered of this.rendered.values()) {
      if (!kept.has(rendered.name)) {
        spare.push(rendered)
      }
    }

    return spare
  }

  private releaseRendered(): void {
    for (const rendered of this.rendered.values()) {
      this.unbindItem(rendered)
    }

    this.rendered = new Map()
  }

  // An item is named by its key - its position, without one - or, lending its
  // component as it leaves the view, by the slot it fills.
  private createItemName(name: string, isLending: boolean): string {
    return ITEM_NAME_MARKER + (isLending ? String(this.slots++) : name)
  }

  // Each item rendered follows the items as soon as they change: one whose
  // position holds another value is given it - by its key, the value it holds
  // found where it moved, as far as those before it moved, or its key looked
  // for - and one that left lets go of its position, so no item is ever handed
  // another's value while the render catching up is pending.
  private followItems(value: unknown): void {
    if (this.rendered.size === 0) {
      return
    }

    const items: readonly unknown[] = Array.isArray(value) ? value : NO_ITEMS
    const key = this.readValue(KEY_PROPERTY)
    const isKeyed = typeof key === "string" && key !== ""
    let moved: Map<string, number> | undefined
    let shift = 0

    for (const rendered of this.rendered.values()) {
      const name = rendered.name
      const bound = rendered.bound
      const item = items[bound]

      if (bound < 0 || (item === rendered.value && bound < items.length)) {
        continue
      }

      if (!isKeyed) {
        this.writeValue(rendered, item)

        continue
      }

      const found = findMoved(items, rendered.value, bound, shift)

      if (found >= 0) {
        shift = found - bound

        this.bindItem(rendered, found, items)
      } else if (item !== undefined && readKeyName(item, key) === name) {
        this.writeValue(rendered, item)
      } else {
        ;(moved ??= new Map()).set(name, bound)
      }
    }

    if (moved === undefined) {
      return
    }

    const indexes = this.locate(items, key as string, moved)

    for (const name of moved.keys()) {
      const index = indexes.get(name)
      const rendered = this.rendered.get(name)!

      if (index === undefined) {
        this.unbindItem(rendered)
      } else {
        this.bindItem(rendered, index, items)
      }
    }
  }

  // Where each item wanted stands now: looked for around where it stood - most
  // items move by the few added or removed before them - and those not found
  // there through the items once, until each is, their keys read as they are.
  // A position standing for itself stays where it is.
  private locate(items: readonly unknown[], key: string, wanted: ReadonlyMap<string, number>): Map<string, number> {
    if (items.length === 0) {
      return new Map()
    }

    let located = this.located

    if (located?.items !== items || located.key !== key) {
      located = { items, key, found: new Map(), gone: new Set() }
      this.located = located
    }

    const found = new Map<string, number>()
    const missing = new Map<unknown, string>()

    for (const [identity, near] of wanted) {
      const known = located.found.get(identity)

      if (known !== undefined || located.gone.has(identity)) {
        if (known !== undefined) {
          found.set(identity, known)
        }

        continue
      }

      const index = identity.startsWith(COMPONENT_PROPERTY_SEPARATOR)
        ? this.findPosition(items, key, identity)
        : this.findNear(items, key, identity, near)

      if (index >= 0) {
        found.set(identity, index)
      } else if (!identity.startsWith(COMPONENT_PROPERTY_SEPARATOR)) {
        missing.set(identity, identity)

        if (String(Number(identity)) === identity) {
          missing.set(Number(identity), identity)
        }
      }
    }

    for (let index = 0; index < items.length && missing.size > 0; index++) {
      const item = items[index]
      const value = item !== null && typeof item === "object" ? (item as Record<string, unknown>)[key] : undefined
      const identity = typeof value === "string" || typeof value === "number" ? missing.get(value) : undefined

      if (identity !== undefined && !found.has(identity)) {
        found.set(identity, index)
        missing.delete(identity)
        missing.delete(Number(identity))
      }
    }

    for (const identity of missing.values()) {
      located.gone.add(identity)
    }

    for (const [identity, index] of found) {
      located.found.set(identity, index)
    }

    return found
  }

  private findNear(items: readonly unknown[], key: string, identity: string, near: number): number {
    for (let distance = 0; distance <= NEAR; distance++) {
      if (
        near - distance >= 0 &&
        near - distance < items.length &&
        readKeyName(items[near - distance], key) === identity
      ) {
        return near - distance
      }

      if (near + distance < items.length && readKeyName(items[near + distance], key) === identity) {
        return near + distance
      }
    }

    return -1
  }

  // A position standing for itself, as long as nothing at it is told apart by its key.
  private findPosition(items: readonly unknown[], key: string, identity: string): number {
    const index = Number(identity.slice(COMPONENT_PROPERTY_SEPARATOR.length))

    return identify(items, key, index) === identity ? index : -1
  }

  // At the item's fully-qualified name, as the components manager names a named
  // usage built in the list's scope - known before the item is built, so it
  // finds its `item` and `index` already there. The item holds the two until it
  // lets go of them, so moving it writes them anew - its `item` only when the
  // value there is another.
  private bindItem(rendered: RenderedItem, index: number, items: readonly unknown[]): void {
    const state = this.context.state

    if (rendered.itemHandle === undefined) {
      rendered.itemHandle = StateAccess.open(state, rendered.fqName, ITEM_PROPERTY)

      StateAccess.retain(state, rendered.itemHandle)
      StateAccess.watch(state, rendered.itemHandle, rendered)

      if (this.aliases !== undefined) {
        StateAccess.setAliases(state, rendered.itemHandle, this.aliases)
      }
    }

    rendered.bound = index

    this.writeValue(rendered, items[index])

    if (rendered.indexHandle === undefined) {
      rendered.indexHandle = StateAccess.openBeside(state, rendered.itemHandle, rendered.fqName, INDEX_PROPERTY)

      StateAccess.retain(state, rendered.indexHandle)
    }

    StateAccess.write(state, rendered.indexHandle, index)
  }

  private writeValue(rendered: RenderedItem, value: unknown): void {
    if (rendered.value === value || rendered.itemHandle === undefined) {
      return
    }

    rendered.value = value

    StateAccess.write(this.context.state, rendered.itemHandle, value)
  }

  // An item wrote its `item`, or a field of it: the items take it at the item's position.
  private writeItem(rendered: RenderedItem, value: unknown): void {
    if (rendered.value === value || rendered.bound < 0 || this.isDestroyed) {
      return
    }

    rendered.value = value

    const items = this.readValue(ITEMS_PROPERTY)

    if (Array.isArray(items) && items[rendered.bound] === value) {
      return
    }

    this.context.state.setValue(
      this.context.components.getTargetFQPropertyName(
        this,
        joinPropertySegments(ITEMS_PROPERTY, String(rendered.bound)),
      ),
      value,
    )
  }

  private unbindItem(rendered: RenderedItem): void {
    const state = this.context.state

    if (rendered.itemHandle !== undefined) {
      StateAccess.unwatch(state, rendered.itemHandle, rendered)
      StateAccess.release(state, rendered.itemHandle)
    }

    if (rendered.indexHandle !== undefined) {
      StateAccess.release(state, rendered.indexHandle)
    }

    if (rendered.selectedHandle !== undefined) {
      StateAccess.unwatch(state, rendered.selectedHandle, rendered)
    }

    rendered.itemHandle = undefined
    rendered.indexHandle = undefined
    rendered.selectedHandle = undefined
    rendered.isSelected = undefined
    rendered.value = UNWRITTEN
    rendered.bound = -1
  }

  // Tells an item whether it is selected, writing its `isSelected` only when that changes.
  private markItem(rendered: RenderedItem, isSelected: boolean): void {
    if (rendered.isSelected === isSelected) {
      return
    }

    const state = this.context.state

    if (rendered.selectedHandle === undefined) {
      rendered.selectedHandle = StateAccess.open(state, rendered.fqName, IS_SELECTED_PROPERTY)

      StateAccess.watch(state, rendered.selectedHandle, rendered)
    }

    rendered.isSelected = isSelected

    StateAccess.write(state, rendered.selectedHandle, isSelected)
  }

  // An item wrote its `isSelected`: the list adds it to what is selected or
  // takes it out - one selected in place of another, without an array.
  private selectItem(rendered: RenderedItem, isSelected: boolean): void {
    if (rendered.isSelected === isSelected || rendered.bound < 0 || this.isDestroyed) {
      return
    }

    rendered.isSelected = isSelected

    const items = this.readValue(ITEMS_PROPERTY)
    const identity = readIdentity(
      Array.isArray(items) ? items[rendered.bound] : undefined,
      this.readValue(KEY_PROPERTY),
    )
    const current = this.readValue(SELECTED_PROPERTY)
    let next: unknown

    if (Array.isArray(current)) {
      const selection = current as readonly unknown[]

      if (selection.includes(identity) === isSelected) {
        return
      }

      next = isSelected ? [...selection, identity] : selection.filter((selected) => selected !== identity)
    } else if (isSelected) {
      next = identity
    } else if (current === identity) {
      next = undefined
    } else {
      return
    }

    this.context.state.setValue(this.context.components.getTargetFQPropertyName(this, SELECTED_PROPERTY), next)
  }

  private hasProperty(name: string): boolean {
    return this.usage.properties?.some((property) => property.name === name) ?? false
  }

  // The `Item:` properties each item is given: none when the items reach them
  // at the list's own nodes, through the aliases each item's root is given.
  private collectItemProperties(): IComponentProperty[] {
    const extras = this.collectExtras(ITEM_TAG)

    if (!StateAccess.canAlias(this.context)) {
      return this.createExtraProperties(ITEM_TAG, extras)
    }

    const aliased = this.aliased

    if (aliased?.length !== extras.length || aliased.some((extra, i) => extra !== extras[i])) {
      this.releaseAliases()

      const state = this.context.state
      const aliases = new Map<string, StateHandle>()

      for (const extra of extras) {
        const handle = StateAccess.open(state, this, `${ITEM_TAG}${COMPONENT_PROPERTY_SEPARATOR}${extra}`)

        StateAccess.retain(state, handle)
        aliases.set(extra, handle)
      }

      this.aliases = aliases.size > 0 ? aliases : undefined
      this.aliased = extras

      for (const rendered of this.rendered.values()) {
        if (rendered.itemHandle !== undefined) {
          StateAccess.setAliases(state, rendered.itemHandle, this.aliases)
        }
      }
    }

    return NO_PROPERTIES
  }

  private releaseAliases(): void {
    for (const handle of this.aliases?.values() ?? []) {
      StateAccess.release(this.context.state, handle)
    }

    this.aliases = undefined
    this.aliased = undefined
  }

  // `Empty` while nothing is there or loading, `Loading` last while loading -
  // each only when a component is given for it.
  private appendStateParts(usages: IComponentUsage[], count: number, loading: boolean): IComponentUsage[] {
    const empty = count === 0 && !loading ? this.findPart(EMPTY_TAG) : undefined
    const loader = loading ? this.findPart(LOADING_TAG) : undefined

    return [...usages, ...(empty ? [empty] : []), ...(loader ? [loader] : [])]
  }

  // A part beyond the items renders only once a template gives it a component,
  // so its tag never claims the name of a component of the application.
  private findPart(tag: string): IComponentUsage | undefined {
    const cached = this.parts.get(tag)

    if (cached !== undefined) {
      return cached ?? undefined
    }

    const usage: IComponentUsage = { tag, properties: this.createExtraProperties(tag, this.collectExtras(tag)) }
    const part = this.context.components.findOverride(usage, this) ? usage : null

    this.parts.set(tag, part)

    return part ?? undefined
  }

  private readItemName(item: unknown, index: number, key: unknown): string {
    if (typeof key !== "string" || key === "") {
      return String(index)
    }

    const name = readKeyName(item, key)

    if (!isNameable(name)) {
      const value = item !== null && typeof item === "object" ? (item as Record<string, unknown>)[key] : undefined

      throw new HeleonixError(Errors.invalidListKey, this.fqName, String(value))
    }

    return name
  }

  private collectExtras(tag: string): string[] {
    const prefix = `${tag}${COMPONENT_PROPERTY_SEPARATOR}`
    const own = OWN_PROPERTIES[tag] ?? []
    const extras: string[] = []

    for (const property of this.usage.properties ?? []) {
      const extra = property.name.startsWith(prefix) ? property.name.slice(prefix.length) : ""

      if (isNameable(extra) && !own.includes(extra)) {
        extras.push(extra)
      }
    }

    return extras
  }

  private createExtraProperties(tag: string, extras: readonly string[]): IComponentProperty[] {
    return extras.map((extra) => ({
      name: extra,
      type: "state",
      value: `${tag}${COMPONENT_PROPERTY_SEPARATOR}${extra}`,
    }))
  }

  // Items rendered together share the properties they are given, the same for each.
  private createItemUsage(name: string, extras: IComponentProperty[]): IComponentUsage {
    return { tag: ITEM_TAG, name, properties: extras }
  }

  private createPlaceholderUsage(index: number, part: IComponentUsage): IComponentUsage {
    return {
      tag: PLACEHOLDER_TAG,
      properties: [{ name: INDEX_PROPERTY, type: "literal", value: String(index) }, ...(part.properties ?? [])],
    }
  }

  private layOut(composition: IComposition): void {
    const viewport = this.viewport
    const layout = composition.layout
    const spacers = this.spacers

    if (!viewport || !layout || !spacers) {
      return
    }

    const children = this.children
    const start = children.find((child) => child.usage === spacers.start)
    const end = children.find((child) => child.usage === spacers.end)

    if (start && end) {
      viewport.layOut(
        start,
        layout.startSize,
        end,
        layout.endSize,
        children.filter((child) => this.positions.has(child.usage)),
      )
    }
  }

  // The range in view, and the edges it nears, each raised once - again only
  // after the range left that edge or the count changed.
  private raiseEvents(composition: IComposition): void {
    const visible = composition.visible

    if (!visible) {
      return
    }

    const { first, last, count } = visible

    if (count > 0 && (this.range?.first !== first || this.range.last !== last)) {
      this.range = { first, last }
      this.raise(RANGE_CHANGED_EVENT, { first, last })
    }

    const threshold = readCount(this.readValue(THRESHOLD_PROPERTY), DEFAULT_THRESHOLD)
    const loading = this.readValue(LOADING_PROPERTY) === true
    const nearEnd = last >= count - 1 - threshold
    const nearStart = count > 0 && first <= threshold

    if (!nearEnd) {
      this.endReachedAt = undefined
    } else if (!loading && this.endReachedAt !== count) {
      this.endReachedAt = count
      this.raise(END_REACHED_EVENT, { count })
    }

    if (!nearStart) {
      this.startReachedAt = undefined
    } else if (!loading && this.startReachedAt !== count) {
      this.startReachedAt = count
      this.raise(START_REACHED_EVENT, { count })
    }
  }

  private raise(event: string, payload: object): void {
    this.context.components.raiseEvent(this, event, () => payload)
  }

  private readValue(propertyName: string): unknown {
    return StateAccess.read(this.context.state, this, propertyName)
  }

  private applyBindings(properties: IComponentProperty[] | undefined): MaybePromise<void> {
    let chain: MaybePromise<void> = undefined

    for (const property of properties ?? []) {
      chain = thenMaybe(chain, () => this.applyBinding(property))
    }

    return chain
  }

  private applyBinding(property: IComponentProperty): MaybePromise<void> {
    if (this.isDestroyed) {
      return
    }

    const targetFQPropertyName = this.context.components.getTargetFQPropertyName(this, property.name)
    const handler = this.findHandler(property.name)

    if (handler) {
      this.context.state.changed.on(targetFQPropertyName, handler)
    }

    return this.context.binder.bind(targetFQPropertyName, property, this.scopedParent?.fqName ?? "")
  }

  private removeBinding(property: IComponentProperty): void {
    const targetFQPropertyName = this.context.components.getTargetFQPropertyName(this, property.name)
    const handler = this.findHandler(property.name)

    if (handler) {
      this.context.state.changed.off(targetFQPropertyName, handler)
    }

    this.context.binder.unbind(targetFQPropertyName, this.scopedParent?.fqName ?? "")
  }

  private refreshBinding(property: IComponentProperty): MaybePromise<void> {
    if (this.isDestroyed) {
      return
    }

    return this.context.binder.rebind(
      this.context.components.getTargetFQPropertyName(this, property.name),
      property,
      this.scopedParent?.fqName ?? "",
    )
  }

  private findHandler(propertyName: string): StateChangedHandler | undefined {
    if (propertyName === ITEMS_PROPERTY) {
      return this.handleItemsChanged
    }

    if (propertyName === SELECTED_PROPERTY) {
      return this.handleSelectedChanged
    }

    return WATCHED_PROPERTIES.has(propertyName) ? this.handleStateChanged : undefined
  }

  private readonly handleItemsChanged: StateChangedHandler = (_fqPropertyName, newValue) => {
    this.followItems(newValue)

    this.isChanged = true
    this.context.scheduler.scheduleCompute(this.renderJob)
  }

  // Only the items whose `isSelected` changes are told: by their keys, or -
  // with none - among all those rendered.
  private readonly handleSelectedChanged: StateChangedHandler = (_fqPropertyName, newValue, oldValue) => {
    if (!this.isSelecting || this.rendered.size === 0) {
      return
    }

    const value = this.readValue(ITEMS_PROPERTY)
    const items: readonly unknown[] = Array.isArray(value) ? value : NO_ITEMS
    const key = this.readValue(KEY_PROPERTY)
    const selection = readSelection(newValue)

    if (typeof key === "string" && key !== "") {
      const previous = readSelection(oldValue)

      for (const changed of [selection, previous]) {
        for (const identity of changed) {
          const rendered =
            typeof identity === "string" || typeof identity === "number"
              ? this.rendered.get(String(identity))
              : undefined

          if (rendered && rendered.bound >= 0 && selection.has(identity) !== previous.has(identity)) {
            this.markItem(rendered, selection.has(readIdentity(items[rendered.bound], key)))
          }
        }
      }

      return
    }

    for (const rendered of this.rendered.values()) {
      if (rendered.bound >= 0) {
        this.markItem(rendered, selection.has(items[rendered.bound]))
      }
    }
  }

  private readonly handleStateChanged: StateChangedHandler = () => {
    this.isChanged = true
    this.context.scheduler.scheduleCompute(this.renderJob)
  }

  private readonly handleViewportChanged = (): void => {
    this.context.scheduler.scheduleCompute(this.renderJob)
  }

  private readonly renderJob = (): Promise<void> => this.enqueue(() => this.follow())

  private async follow(): Promise<void> {
    if (this.isDestroyed || !this.isBuilt || this.isSettled()) {
      return
    }

    this.isChanged = false

    const composition = this.compose(true)
    const usages = composition.usages
    const children = this.children

    if (usages.length !== children.length || usages.some((usage, i) => children[i].usage !== usage)) {
      try {
        await this.reconcileChildren(usages, this, this, this.platformParent, true)

        // Destroyed by its owner while the items built: they were attached after
        // it let go of its own, so no one else will release them.
        if (this.isDestroyed) {
          for (const child of this.children) {
            this.context.components.destroy(child)
          }

          return
        }

        await this.context.components.restyle(this)
      } catch (e) {
        // A stop while the items build abandons the change.
        if (!(e instanceof HeleonixError) || e.code !== Errors.staleComponent.code) {
          throw e
        }

        return
      }
    }

    this.settle(composition)
  }

  private isSettled(): boolean {
    const measured = this.viewport?.readSpan()
    const composed = this.composedAt

    return (
      !this.isChanged &&
      this.sizes.isFixed &&
      measured !== undefined &&
      composed !== undefined &&
      Math.abs(measured.start - composed.start) < SCROLL_TOLERANCE &&
      Math.abs(measured.end - composed.end) < SCROLL_TOLERANCE
    )
  }

  // The scroll after the layout, so the platform scrolls once that is in place.
  private settle(composition: IComposition): void {
    this.layOut(composition)

    if (composition.scroll !== undefined) {
      this.viewport?.scrollTo(composition.scroll)
    }

    this.raiseEvents(composition)
  }
}
