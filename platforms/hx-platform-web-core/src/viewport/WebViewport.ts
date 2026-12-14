import type { Component, IScheduler, IViewport, IViewportSpan, Orientation } from "@heleonix/hx-core"
import type { IWebBox } from "../IWebBox"
import type { IWebDocument } from "../IWebDocument"
import type { IWebEventLoop } from "../IWebEventLoop"
import { appendRootNodes } from "../components/appendRootNodes"
import { findFirstRootNode } from "../components/findFirstRootNode"
import { selectSpacerTag } from "./selectSpacerTag"

// Below this, a measured change is layout noise - subpixel rounding - not a change.
const TOLERANCE = 0.5

// A row keeps no height of its own without a cell holding it.
const CELL_HOLDING_TAGS: ReadonlySet<string> = new Set(["tr"])

// Where a list stands in what scrolls it - the elements scrolling around it, and
// the page - measured once per frame after the frame's writes, and the spacers it
// lays out. What is in view is the list's part of every such element's box and of
// the page's view, so an element growing with its content instead of scrolling
// still leaves only the items in the page's view to render, and scrolling any of
// them - the page included - moves what is in view.
export class WebViewport<TNode> implements IViewport {
  public readonly spacerTag: string

  private readonly document: IWebDocument<TNode>

  private readonly eventLoop: IWebEventLoop

  private readonly scheduler: IScheduler

  private readonly orientation: Orientation

  private readonly onChange: () => void

  private span: IViewportSpan | undefined

  // Each measure fills the sizes it does not report, and reports them.
  private sizes = new Map<Component, number>()

  private spareSizes = new Map<Component, number>()

  private start: Component | undefined

  private items: readonly Component[] = []

  // Each item node watched, kept out of the browser's anchoring once it is, and
  // the layout that last laid it out.
  private readonly watched = new Map<TNode, { readonly stop: () => void; layout: number }>()

  private layouts = 0

  // Collects an item's nodes, for whatever is working through them.
  private readonly scratch: TNode[] = []

  private readonly cells = new Map<TNode, TNode>()

  // The size last given each spacer: what a layout writes only once.
  private readonly spacerSizes = new Map<TNode, number>()

  private scrollers: { readonly nodes: readonly TNode[]; readonly stop: () => void } | undefined

  private scroll: { readonly offset: number; readonly job: () => void; isApplied: boolean } | undefined

  private isMeasuring = false

  private isDisposed = false

  public constructor(
    document: IWebDocument<TNode>,
    eventLoop: IWebEventLoop,
    scheduler: IScheduler,
    component: Component,
    orientation: Orientation,
    onChange: () => void,
  ) {
    this.document = document
    this.eventLoop = eventLoop
    this.scheduler = scheduler
    this.orientation = orientation
    this.onChange = onChange
    this.spacerTag = selectSpacerTag((component.platformParent as Component | undefined)?.definition?.tag)
  }

  public readSpan(): IViewportSpan | undefined {
    const span = this.span
    const scroll = this.scroll

    return span && scroll ? { start: scroll.offset, end: scroll.offset + span.end - span.start } : span
  }

  public readSize(item: Component): number | undefined {
    return this.sizes.get(item)
  }

  public layOut(
    start: Component,
    startSize: number,
    end: Component,
    endSize: number,
    items: readonly Component[],
  ): void {
    this.start = start
    this.items = items

    const startNode = findFirstRootNode<TNode>(start)
    const endNode = findFirstRootNode<TNode>(end)
    const fresh = this.watchItems(items)

    this.scheduler.scheduleCommit(() => {
      this.resizeSpacer(startNode, startSize)
      this.resizeSpacer(endNode, endSize)

      for (const node of fresh) {
        this.document.setStyleProperty(node, "overflow-anchor", "none")
      }
    })

    this.requestMeasure()
  }

  // Applied after the frame's writes, the layout last given among them, so the
  // position is where that layout puts it - before the frame paints. Until
  // measured again, the view is taken to be there.
  public scrollTo(offset: number): void {
    const job = (): void => {
      if (this.scroll?.job === job) {
        this.applyScroll(this.scroll)
      }
    }

    this.scroll = { offset, job, isApplied: false }
    this.scheduler.scheduleCommit(job)
  }

  public dispose(): void {
    this.isDisposed = true
    this.scrollers?.stop()
    this.scrollers = undefined

    for (const entry of this.watched.values()) {
      entry.stop()
    }

    this.watched.clear()
  }

  private resizeSpacer(node: TNode | undefined, size: number): void {
    if (node === undefined) {
      return
    }

    const known = this.spacerSizes.get(node)

    if (known === size) {
      return
    }

    const holder = this.findSizeHolder(node)
    const property = this.orientation === "vertical" ? "height" : "width"

    this.spacerSizes.set(node, size)

    if (known !== undefined) {
      this.document.setStyleProperty(holder, property, `${size}px`)

      return
    }

    for (const target of holder === node ? [node] : [node, holder]) {
      this.document.setStyleProperty(target, "padding", "0")
      this.document.setStyleProperty(target, "margin", "0")
      this.document.setStyleProperty(target, "border", "0")
      this.document.setStyleProperty(target, "overflow-anchor", "none")
    }

    this.document.setStyleProperty(node, "list-style-type", "none")
    this.document.setStyleProperty(node, "flex-shrink", "0")
    this.document.setStyleProperty(holder, property, `${size}px`)
  }

  private findSizeHolder(node: TNode): TNode {
    if (!CELL_HOLDING_TAGS.has(this.spacerTag)) {
      return node
    }

    let cell = this.cells.get(node)

    if (cell === undefined) {
      cell = this.document.createElement("td")
      this.document.insertChild(node, cell, undefined)
      this.cells.set(node, cell)
    }

    return cell
  }

  // The item nodes it starts watching.
  private watchItems(items: readonly Component[]): TNode[] {
    const layout = ++this.layouts
    const nodes = this.scratch
    const fresh: TNode[] = []

    nodes.length = 0

    for (const item of items) {
      appendRootNodes(item, nodes)
    }

    for (const node of nodes) {
      const entry = this.watched.get(node)

      if (entry) {
        entry.layout = layout
      } else {
        this.watched.set(node, { stop: this.document.watchSize(node, this.handleResize), layout })
        fresh.push(node)
      }
    }

    nodes.length = 0

    this.watched.forEach((entry, node) => {
      if (entry.layout !== layout) {
        entry.stop()
        this.watched.delete(node)
      }
    })

    return fresh
  }

  private readonly requestMeasure = (): void => {
    if (!this.isMeasuring && !this.isDisposed) {
      this.isMeasuring = true
      this.eventLoop.requestAnimationFrame(this.measureFrame)
    }
  }

  private readonly measureFrame = (): void => {
    this.isMeasuring = false

    this.measure()
  }

  // A size is reported once the frame is laid out, so it is measured right
  // away, laying out nothing again: a report of what was already measured - a
  // node watched for the first time - asks for no frame of its own.
  private readonly handleResize = (): void => {
    this.measure()
  }

  private measure(): void {
    const startNode = this.start ? findFirstRootNode<TNode>(this.start) : undefined

    if (this.isDisposed || startNode === undefined) {
      return
    }

    this.watchScrollers(startNode)

    const listBox = this.document.readBox(startNode)
    const viewBox = this.readVisibleBox()

    if (!listBox || !viewBox) {
      return
    }

    const listStart = this.readStart(listBox)
    const span = { start: this.readStart(viewBox) - listStart, end: this.readEnd(viewBox) - listStart }
    const reported = this.readSpan()
    const isScrolling = this.scroll !== undefined && !this.scroll.isApplied
    const sizes = this.spareSizes

    sizes.clear()

    for (const item of this.items) {
      const size = this.measureItem(item)

      if (size !== undefined) {
        sizes.set(item, size)
      }
    }

    const changed = (!isScrolling && this.isSpanChanged(reported, span)) || this.isSizesChanged(sizes)

    this.span = span
    this.spareSizes = this.sizes
    this.sizes = sizes

    if (!isScrolling) {
      this.scroll = undefined
    }

    if (changed) {
      this.onChange()
    }
  }

  // From the start of its first box to the end of its last.
  private measureItem(item: Component): number | undefined {
    const nodes = this.scratch
    let first: IWebBox | undefined
    let last: IWebBox | undefined

    nodes.length = 0
    appendRootNodes(item, nodes)

    for (const node of nodes) {
      const box = this.document.readBox(node)

      if (box) {
        first ??= box
        last = box
      }
    }

    nodes.length = 0

    return first && last ? this.readEnd(last) - this.readStart(first) : undefined
  }

  private watchScrollers(startNode: TNode): void {
    if (this.scrollers) {
      return
    }

    const nodes: TNode[] = []

    for (
      let node = this.document.findScroller(startNode, this.orientation);
      node !== undefined;
      node = this.document.findScroller(node, this.orientation)
    ) {
      nodes.push(node)
    }

    const stops = [
      this.document.watchScroll(undefined, this.requestMeasure),
      ...nodes.flatMap((node) => [
        this.document.watchScroll(node, this.requestMeasure),
        this.document.watchSize(node, this.handleResize),
      ]),
    ]

    this.scrollers = { nodes, stop: () => stops.forEach((stop) => stop()) }
  }

  private applyScroll(scroll: { readonly offset: number; isApplied: boolean }): void {
    const startNode = this.start ? findFirstRootNode<TNode>(this.start) : undefined

    scroll.isApplied = true
    this.requestMeasure()

    if (this.isDisposed || startNode === undefined) {
      return
    }

    this.watchScrollers(startNode)

    const listBox = this.document.readBox(startNode)
    const viewBox = this.readVisibleBox()
    const distance = listBox && viewBox ? this.readStart(listBox) + scroll.offset - this.readStart(viewBox) : 0

    if (Math.abs(distance) >= TOLERANCE) {
      this.document.scrollBy(this.scrollers?.nodes[0], this.orientation, distance)
    }
  }

  // The page's view, within each scrolling element's box.
  private readVisibleBox(): IWebBox | undefined {
    let visible = this.document.readViewBox()

    for (const node of this.scrollers?.nodes ?? []) {
      const box = this.document.readBox(node)

      if (visible && box) {
        visible = {
          top: Math.max(visible.top, box.top),
          left: Math.max(visible.left, box.left),
          bottom: Math.min(visible.bottom, box.bottom),
          right: Math.min(visible.right, box.right),
        }
      }
    }

    return visible
  }

  private readStart(box: IWebBox): number {
    return this.orientation === "vertical" ? box.top : box.left
  }

  private readEnd(box: IWebBox): number {
    return this.orientation === "vertical" ? box.bottom : box.right
  }

  private isSpanChanged(reported: IViewportSpan | undefined, span: IViewportSpan): boolean {
    return (
      !reported || Math.abs(reported.start - span.start) >= TOLERANCE || Math.abs(reported.end - span.end) >= TOLERANCE
    )
  }

  private isSizesChanged(sizes: ReadonlyMap<Component, number>): boolean {
    for (const [item, size] of sizes) {
      const known = this.sizes.get(item)

      if (known === undefined || Math.abs(known - size) >= TOLERANCE) {
        return true
      }
    }

    return false
  }
}
