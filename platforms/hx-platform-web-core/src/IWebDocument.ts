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

  setText(node: TNode, text: string): void

  hasEvent(node: TNode, name: string): boolean

  hasProperty(node: TNode, name: string): boolean

  setProperty(node: TNode, name: string, value: unknown): void

  setAttribute(node: TNode, name: string, value: string): void

  removeAttribute(node: TNode, name: string): void

  setStyleProperty(node: TNode, name: string, value: string): void

  removeStyleProperty(node: TNode, name: string): void

  addClass(node: TNode, name: string): void

  removeClass(node: TNode, name: string): void

  listen(node: TNode, event: string, handler: (event: unknown) => void): () => void
}
