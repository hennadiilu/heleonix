import type { Orientation } from "@heleonix/hx-core"
import type { IWebAnimation } from "./IWebAnimation"
import type { IWebBox } from "./IWebBox"

// The node operations the web platform needs from the environment it renders
// into. Every policy - what a name means, when a write lands, how CSS is
// composed - stays in the platform, so a client and a server that implement
// this produce the same markup.
export interface IWebDocument<TNode> {
  findElement(selector: string): TNode | undefined

  createElement(tag: string): TNode

  // Places the node right before the anchor, or last when the anchor is absent
  // or not a child of the parent; a node already in that place stays put.
  insertChild(parent: TNode, node: TNode, anchor: TNode | undefined): void

  removeChild(parent: TNode, node: TNode): void

  // Removes those of the nodes the parent holds - every child at once when they
  // are all it holds.
  removeChildren(parent: TNode, nodes: readonly TNode[]): void

  // A copy of the node and everything inside it, as written: attributes,
  // classes, styles, texts and child elements - what was set only as a property
  // of a node is not carried.
  cloneNode(node: TNode): TNode

  // The node's first child element, and the element after it among its parent's
  // children; other children are not counted.
  findFirstChild(node: TNode): TNode | undefined

  findNextSibling(node: TNode): TNode | undefined

  // The node's text, in place of its children. A document keeping text nodes
  // writes into the one the node holds, and keeps one for an empty text too, so
  // a copy of the node has one to write into.
  setText(node: TNode, text: string): void

  // Rules of a style element, in order from their position among those the
  // element holds - never re-reading the others, though rules written to an
  // element holding none may be parsed together. A rule the document cannot parse
  // holds its position without effect; a document that does not parse style sheets
  // writes the rules as the element's text, one a line.
  insertRules(node: TNode, rules: readonly string[], index: number): void

  deleteRule(node: TNode, index: number): void

  hasEvent(node: TNode, name: string): boolean

  hasProperty(node: TNode, name: string): boolean

  setProperty(node: TNode, name: string, value: unknown): void

  setAttribute(node: TNode, name: string, value: string): void

  removeAttribute(node: TNode, name: string): void

  setStyleProperty(node: TNode, name: string, value: string): void

  removeStyleProperty(node: TNode, name: string): void

  addClasses(node: TNode, names: readonly string[]): void

  removeClass(node: TNode, name: string): void

  // Hears every `event` dispatched at the node or inside it, without being able to
  // cancel it. `path` runs from the event's target up to the node, or holds only
  // the target of an event that does not bubble.
  listen(node: TNode, event: string, handler: (event: unknown, path: readonly TNode[]) => void): () => void

  // What the platform keeps on a node for itself - the element raising its
  // events - set again, or cleared with `undefined`; a clone carries none.
  setNodeData(node: TNode, data: unknown): void

  findNodeData(node: TNode): unknown

  // Layout, which only an environment laying the page out has: a server reads
  // no box, finds no scroller and hears nothing.

  // Where the node is laid out; `undefined` without layout.
  readBox(node: TNode): IWebBox | undefined

  // The part of the page in view; `undefined` without layout.
  readViewBox(): IWebBox | undefined

  // The nearest element around the node scrolling along `orientation`; `undefined` for the page itself.
  findScroller(node: TNode, orientation: Orientation): TNode | undefined

  // Hears each scroll of the element - of the page, with `undefined`, and each resize of its view.
  watchScroll(scroller: TNode | undefined, handler: () => void): () => void

  // Hears each change of the size the node is laid out at.
  watchSize(node: TNode, handler: () => void): () => void

  // Scrolls the element - the page, with `undefined` - by `distance` along `orientation`.
  scrollBy(scroller: TNode | undefined, orientation: Orientation, distance: number): void

  // The CSS animations and transitions running on the node and its pseudo-elements,
  // each reported as the same object while it lasts; none without rendering.
  readAnimations(node: TNode): readonly IWebAnimation[]
}
