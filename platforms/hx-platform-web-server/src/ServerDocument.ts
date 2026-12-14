import type { IWebAnimation, IWebDocument } from "@heleonix/hx-platform-web-core"
import { ServerNode } from "./ServerNode"

// The events an HTML element has an `on*` handler property for, which a client
// tells by probing the element.
const EVENTS: ReadonlySet<string> = new Set([
  "abort",
  "animationcancel",
  "animationend",
  "animationiteration",
  "animationstart",
  "auxclick",
  "beforeinput",
  "beforematch",
  "beforetoggle",
  "blur",
  "cancel",
  "canplay",
  "canplaythrough",
  "change",
  "click",
  "close",
  "contextlost",
  "contextmenu",
  "contextrestored",
  "copy",
  "cuechange",
  "cut",
  "dblclick",
  "drag",
  "dragend",
  "dragenter",
  "dragleave",
  "dragover",
  "dragstart",
  "drop",
  "durationchange",
  "emptied",
  "ended",
  "error",
  "focus",
  "formdata",
  "fullscreenchange",
  "fullscreenerror",
  "gotpointercapture",
  "input",
  "invalid",
  "keydown",
  "keypress",
  "keyup",
  "load",
  "loadeddata",
  "loadedmetadata",
  "loadstart",
  "lostpointercapture",
  "mousedown",
  "mouseenter",
  "mouseleave",
  "mousemove",
  "mouseout",
  "mouseover",
  "mouseup",
  "paste",
  "pause",
  "play",
  "playing",
  "pointercancel",
  "pointerdown",
  "pointerenter",
  "pointerleave",
  "pointermove",
  "pointerout",
  "pointerover",
  "pointerup",
  "progress",
  "ratechange",
  "reset",
  "resize",
  "scroll",
  "scrollend",
  "securitypolicyviolation",
  "seeked",
  "seeking",
  "select",
  "selectionchange",
  "selectstart",
  "slotchange",
  "stalled",
  "submit",
  "suspend",
  "timeupdate",
  "toggle",
  "touchcancel",
  "touchend",
  "touchmove",
  "touchstart",
  "transitioncancel",
  "transitionend",
  "transitionrun",
  "transitionstart",
  "volumechange",
  "waiting",
  "wheel",
])

// Boolean properties reflect as present-or-absent attributes, named like the
// property in lower case.
const BOOLEAN_PROPERTIES: ReadonlySet<string> = new Set([
  "allowFullscreen",
  "async",
  "autofocus",
  "autoplay",
  "checked",
  "controls",
  "default",
  "defer",
  "disabled",
  "formNoValidate",
  "hidden",
  "inert",
  "isMap",
  "loop",
  "multiple",
  "muted",
  "noModule",
  "noValidate",
  "open",
  "playsInline",
  "readOnly",
  "required",
  "reversed",
  "selected",
])

const RENAMED_PROPERTIES: Readonly<Record<string, string>> = {
  className: "class",
  htmlFor: "for",
  httpEquiv: "http-equiv",
  acceptCharset: "accept-charset",
}

const TEXT_PROPERTIES: ReadonlySet<string> = new Set(["textContent", "innerText"])

// Any other name a client would set as a property is a reflected attribute of
// the same name (HTML attribute names are case-insensitive), so it takes the
// attribute path and lands in the markup unchanged.
export class ServerDocument implements IWebDocument<ServerNode> {
  // The element the application's root selector names in the page the markup
  // is served in.
  public readonly root = new ServerNode("#root")

  public findElement(): ServerNode {
    return this.root
  }

  public createElement(tag: string): ServerNode {
    return new ServerNode(tag.toLowerCase())
  }

  public insertChild(parent: ServerNode, node: ServerNode, anchor: ServerNode | undefined): void {
    const before = anchor?.parent === parent ? anchor : undefined

    if (node.parent === parent && parent.children[parent.children.indexOf(node) + 1] === before) {
      return
    }

    this.detach(node)

    parent.children.splice(before ? parent.children.indexOf(before) : parent.children.length, 0, node)
    node.parent = parent
  }

  public removeChild(parent: ServerNode, node: ServerNode): void {
    if (node.parent === parent) {
      this.detach(node)
    }
  }

  public removeChildren(parent: ServerNode, nodes: readonly ServerNode[]): void {
    for (const node of nodes) {
      if (node.parent === parent) {
        node.parent = undefined
      }
    }

    const children = parent.children
    let kept = 0

    for (const child of children) {
      if (typeof child === "string" || child.parent === parent) {
        children[kept++] = child
      }
    }

    children.length = kept
  }

  public cloneNode(node: ServerNode): ServerNode {
    return node.clone()
  }

  public findFirstChild(node: ServerNode): ServerNode | undefined {
    return this.findElementFrom(node.children, 0)
  }

  public findNextSibling(node: ServerNode): ServerNode | undefined {
    const siblings = node.parent?.children

    return siblings ? this.findElementFrom(siblings, siblings.indexOf(node) + 1) : undefined
  }

  public setText(node: ServerNode, text: string): void {
    for (const child of node.children) {
      if (typeof child !== "string") {
        child.parent = undefined
      }
    }

    node.children.splice(0, node.children.length, ...(text ? [text] : []))
    node.rules = undefined
  }

  public insertRules(node: ServerNode, rules: readonly string[], index: number): void {
    ;(node.rules ??= []).splice(index, 0, ...rules)
  }

  public deleteRule(node: ServerNode, index: number): void {
    node.rules?.splice(index, 1)
  }

  public hasEvent(_node: ServerNode, name: string): boolean {
    return EVENTS.has(name)
  }

  public hasProperty(node: ServerNode, name: string): boolean {
    return (
      this.isTextProperty(node, name) ||
      BOOLEAN_PROPERTIES.has(name) ||
      name in RENAMED_PROPERTIES ||
      this.isHandlerProperty(name)
    )
  }

  // A handler property never reaches the markup: a client sets it on the
  // element, where anything but a function clears it.
  public setProperty(node: ServerNode, name: string, value: unknown): void {
    if (this.isTextProperty(node, name)) {
      this.setText(node, value === null || value === undefined ? "" : this.formatValue(value))
    } else if (BOOLEAN_PROPERTIES.has(name)) {
      if (value) {
        this.setAttribute(node, name, "")
      } else {
        this.removeAttribute(node, name)
      }
    } else if (name in RENAMED_PROPERTIES) {
      this.setAttribute(node, RENAMED_PROPERTIES[name], this.formatValue(value))
    }
  }

  public setAttribute(node: ServerNode, name: string, value: string): void {
    const attribute = name.toLowerCase()

    if (attribute === "class") {
      node.classes.clear()

      for (const token of value.split(/\s+/)) {
        if (token) {
          node.classes.add(token)
        }
      }
    } else if (attribute === "style") {
      node.styles.clear()

      for (const declaration of value.split(";")) {
        const colon = declaration.indexOf(":")
        const property = declaration.slice(0, colon).trim()
        const propertyValue = declaration.slice(colon + 1).trim()

        if (colon > 0 && property && propertyValue) {
          node.styles.set(property, propertyValue)
        }
      }
    } else {
      node.attributes.set(attribute, value)
    }
  }

  public removeAttribute(node: ServerNode, name: string): void {
    const attribute = name.toLowerCase()

    if (attribute === "class") {
      node.classes.clear()
    } else if (attribute === "style") {
      node.styles.clear()
    } else {
      node.attributes.delete(attribute)
    }
  }

  public setStyleProperty(node: ServerNode, name: string, value: string): void {
    node.styles.set(name, value)
  }

  public removeStyleProperty(node: ServerNode, name: string): void {
    node.styles.delete(name)
  }

  public addClasses(node: ServerNode, names: readonly string[]): void {
    for (const name of names) {
      node.classes.add(name)
    }
  }

  public removeClass(node: ServerNode, name: string): void {
    node.classes.delete(name)
  }

  public setNodeData(node: ServerNode, data: unknown): void {
    node.data = data
  }

  public findNodeData(node: ServerNode): unknown {
    return node.data
  }

  public listen(): () => void {
    return () => {}
  }

  // A server lays nothing out: no box, no scroller, nothing to hear or scroll -
  // so a list renders what it renders before it knows what is in view.
  public readBox(): undefined {
    return undefined
  }

  public readViewBox(): undefined {
    return undefined
  }

  public findScroller(): undefined {
    return undefined
  }

  public watchScroll(): () => void {
    return () => {}
  }

  public watchSize(): () => void {
    return () => {}
  }

  public scrollBy(): void {}

  public readAnimations(): readonly IWebAnimation[] {
    return []
  }

  private isTextProperty(node: ServerNode, name: string): boolean {
    return TEXT_PROPERTIES.has(name) || (name === "value" && node.tag === "textarea")
  }

  private isHandlerProperty(name: string): boolean {
    return name.startsWith("on") && EVENTS.has(name.slice(2))
  }

  private formatValue(value: unknown): string {
    return String(value)
  }

  private findElementFrom(children: readonly (ServerNode | string)[], start: number): ServerNode | undefined {
    for (let i = start; i < children.length; i++) {
      const child = children[i]

      if (typeof child !== "string") {
        return child
      }
    }

    return undefined
  }

  private detach(node: ServerNode): void {
    const parent = node.parent

    if (parent) {
      parent.children.splice(parent.children.indexOf(node), 1)
      node.parent = undefined
    }
  }
}
