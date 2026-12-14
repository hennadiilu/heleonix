import type { Orientation } from "@heleonix/hx-core"
import type { IWebAnimation, IWebBox, IWebDocument } from "@heleonix/hx-platform-web-core"

const TEXT_NODE = 3

// The text a primitive value reads as; anything else is left to the element to read.
function formatText(value: unknown): string | undefined {
  if (value === null || value === undefined) {
    return ""
  }

  return typeof value === "string" || typeof value === "number" || typeof value === "boolean"
    ? String(value)
    : undefined
}

// What stands in for a rule the browser cannot parse, applying to nothing, so the
// rules after it keep their positions.
const INERT_RULE = "@media not all {}"

// The overflow values of an element that scrolls its content.
const SCROLLING: ReadonlySet<string> = new Set(["auto", "scroll", "overlay"])

const NODE_DATA = Symbol("hx")

export class DomDocument implements IWebDocument<HTMLElement> {
  private readonly document: Document

  // One report per animation while it lasts, so a pulse tells apart the ones it already waits for.
  private readonly animations = new WeakMap<Animation, IWebAnimation>()

  // One observer watches every node's size, so each delivery tells each handler
  // once, however many of its nodes it reports.
  private sizeObserver: ResizeObserver | undefined

  private readonly sizeHandlers = new Map<Element, (() => void)[]>()

  public constructor(document: Document) {
    this.document = document
  }

  public findElement(selector: string): HTMLElement | undefined {
    return this.document.querySelector<HTMLElement>(selector) ?? undefined
  }

  public createElement(tag: string): HTMLElement {
    return this.document.createElement(tag)
  }

  public insertChild(parent: HTMLElement, node: HTMLElement, anchor: HTMLElement | undefined): void {
    const before = anchor && anchor.parentNode === parent ? anchor : null

    if (node.parentNode === parent && node.nextSibling === before) {
      return
    }

    parent.insertBefore(node, before)
  }

  public removeChild(parent: HTMLElement, node: HTMLElement): void {
    if (node.parentNode === parent) {
      parent.removeChild(node)
    }
  }

  public removeChildren(parent: HTMLElement, nodes: readonly HTMLElement[]): void {
    let held = 0

    for (const node of nodes) {
      if (node.parentNode === parent) {
        held++
      }
    }

    if (held > 0 && held === parent.childNodes.length) {
      parent.textContent = ""

      return
    }

    for (const node of nodes) {
      if (node.parentNode === parent) {
        parent.removeChild(node)
      }
    }
  }

  public cloneNode(node: HTMLElement): HTMLElement {
    return node.cloneNode(true) as HTMLElement
  }

  public findFirstChild(node: HTMLElement): HTMLElement | undefined {
    return (node.firstElementChild as HTMLElement | null) ?? undefined
  }

  public findNextSibling(node: HTMLElement): HTMLElement | undefined {
    return (node.nextElementSibling as HTMLElement | null) ?? undefined
  }

  public setText(node: HTMLElement, text: string): void {
    const first = node.firstChild

    if (first === null) {
      node.appendChild(this.document.createTextNode(text))
    } else if (first === node.lastChild && first.nodeType === TEXT_NODE) {
      if (first.nodeValue !== text) {
        first.nodeValue = text
      }
    } else {
      node.textContent = text
    }
  }

  public insertRules(node: HTMLElement, rules: readonly string[], index: number): void {
    const style = node as HTMLStyleElement

    if (style.sheet === null) {
      return
    }

    if (style.sheet.cssRules.length === 0 && rules.length > 1) {
      this.setText(node, rules.join("\n"))

      if (style.sheet === null || style.sheet.cssRules.length === rules.length) {
        return
      }

      this.setText(node, "")
    }

    const sheet = style.sheet

    if (sheet === null) {
      return
    }

    for (let i = 0; i < rules.length; i++) {
      try {
        sheet.insertRule(rules[i], index + i)
      } catch {
        sheet.insertRule(INERT_RULE, index + i)
      }
    }
  }

  public deleteRule(node: HTMLElement, index: number): void {
    ;(node as HTMLStyleElement).sheet?.deleteRule(index)
  }

  public hasEvent(node: HTMLElement, name: string): boolean {
    return `on${name}` in node
  }

  public hasProperty(node: HTMLElement, name: string): boolean {
    return name in node
  }

  public setProperty(node: HTMLElement, name: string, value: unknown): void {
    const text = name === "textContent" ? formatText(value) : undefined

    if (text !== undefined) {
      this.setText(node, text)

      return
    }

    const target = node as unknown as Record<string, unknown>

    if (!Object.is(target[name], value)) {
      target[name] = value
    }
  }

  public setAttribute(node: HTMLElement, name: string, value: string): void {
    node.setAttribute(name, value)
  }

  public removeAttribute(node: HTMLElement, name: string): void {
    node.removeAttribute(name)
  }

  public setStyleProperty(node: HTMLElement, name: string, value: string): void {
    node.style.setProperty(name, value)
  }

  public removeStyleProperty(node: HTMLElement, name: string): void {
    node.style.removeProperty(name)
  }

  public addClasses(node: HTMLElement, names: readonly string[]): void {
    node.classList.add(...names)
  }

  public removeClass(node: HTMLElement, name: string): void {
    node.classList.remove(name)
  }

  public setNodeData(node: object, data: unknown): void {
    ;(node as unknown as Record<symbol, unknown>)[NODE_DATA] = data
  }

  public findNodeData(node: object): unknown {
    return (node as unknown as Record<symbol, unknown>)[NODE_DATA]
  }

  public listen(
    node: HTMLElement,
    event: string,
    handler: (event: unknown, path: readonly HTMLElement[]) => void,
  ): () => void {
    const listener = (dispatched: { readonly bubbles: boolean; composedPath(): unknown[] }): void => {
      const path = dispatched.composedPath()
      const reached = dispatched.bubbles ? path.slice(0, path.indexOf(node) + 1) : path.slice(0, 1)

      handler(dispatched, reached as HTMLElement[])
    }

    node.addEventListener(event, listener, { capture: true, passive: true })

    return () => node.removeEventListener(event, listener, { capture: true })
  }

  public readBox(node: HTMLElement): IWebBox {
    const { top, left, bottom, right } = node.getBoundingClientRect()

    return { top, left, bottom, right }
  }

  public readViewBox(): IWebBox | undefined {
    const view = this.document.defaultView

    return view ? { top: 0, left: 0, bottom: view.innerHeight, right: view.innerWidth } : undefined
  }

  public findScroller(node: HTMLElement, orientation: Orientation): HTMLElement | undefined {
    const view = this.document.defaultView

    for (let element = node.parentElement; element && view; element = element.parentElement) {
      if (element === this.document.body || element === this.document.documentElement) {
        return undefined
      }

      const style = view.getComputedStyle(element)

      if (SCROLLING.has(orientation === "vertical" ? style.overflowY : style.overflowX)) {
        return element
      }
    }

    return undefined
  }

  public watchScroll(scroller: HTMLElement | undefined, handler: () => void): () => void {
    const view = this.document.defaultView

    if (scroller) {
      scroller.addEventListener("scroll", handler, { passive: true })

      return () => scroller.removeEventListener("scroll", handler)
    }

    view?.addEventListener("scroll", handler, { passive: true })
    view?.addEventListener("resize", handler, { passive: true })

    return () => {
      view?.removeEventListener("scroll", handler)
      view?.removeEventListener("resize", handler)
    }
  }

  public watchSize(node: HTMLElement, handler: () => void): () => void {
    const observer = this.findSizeObserver()

    if (!observer) {
      return () => {}
    }

    let handlers = this.sizeHandlers.get(node)

    if (!handlers) {
      handlers = []
      this.sizeHandlers.set(node, handlers)
      observer.observe(node)
    }

    handlers.push(handler)

    return () => {
      const current = this.sizeHandlers.get(node)
      const index = current ? current.indexOf(handler) : -1

      if (index < 0) {
        return
      }

      current!.splice(index, 1)

      if (current!.length === 0) {
        this.sizeHandlers.delete(node)
        observer.unobserve(node)
      }
    }
  }

  public scrollBy(scroller: HTMLElement | undefined, orientation: Orientation, distance: number): void {
    const by = orientation === "vertical" ? { top: distance } : { left: distance }

    if (scroller) {
      scroller.scrollBy(by)
    } else {
      this.document.defaultView?.scrollBy(by)
    }
  }

  // Animations a script makes are neither CSS animations nor transitions, and are left out.
  public readAnimations(node: HTMLElement): readonly IWebAnimation[] {
    const reports: IWebAnimation[] = []

    for (const animation of node.getAnimations({ subtree: true })) {
      if ((animation.effect as KeyframeEffect | null)?.target !== node) {
        continue
      }

      const report = this.animations.get(animation) ?? this.createReport(animation)

      if (report) {
        reports.push(report)
      }
    }

    return reports
  }

  private findSizeObserver(): ResizeObserver | undefined {
    const Observer = this.document.defaultView?.ResizeObserver

    if (!this.sizeObserver && Observer) {
      this.sizeObserver = new Observer((entries) => {
        const told = new Set<() => void>()

        for (const entry of entries) {
          for (const handler of this.sizeHandlers.get(entry.target)?.slice() ?? []) {
            if (!told.has(handler)) {
              told.add(handler)
              handler()
            }
          }
        }
      })
    }

    return this.sizeObserver
  }

  private createReport(animation: Animation): IWebAnimation | undefined {
    const timeline = (animation as Partial<CSSAnimation>).animationName
    const property = (animation as Partial<CSSTransition>).transitionProperty

    if (timeline === undefined && property === undefined) {
      return undefined
    }

    const report: IWebAnimation = {
      timeline,
      property,
      restart: () => {
        if (animation.playState !== "idle") {
          animation.currentTime = 0
          animation.play()
        }
      },
      waitForEnd: () =>
        animation.finished.then(
          () => undefined,
          () => undefined,
        ),
    }

    this.animations.set(animation, report)

    return report
  }
}
