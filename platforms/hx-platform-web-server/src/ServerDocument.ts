import type { IWebDocument } from "@heleonix/hx-platform-web-core"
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

  public setText(node: ServerNode, text: string): void {
    for (const child of node.children) {
      if (typeof child !== "string") {
        child.parent = undefined
      }
    }

    node.children.splice(0, node.children.length, ...(text ? [text] : []))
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

  public addClass(node: ServerNode, name: string): void {
    node.classes.add(name)
  }

  public removeClass(node: ServerNode, name: string): void {
    node.classes.delete(name)
  }

  public listen(): () => void {
    return () => {}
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

  private detach(node: ServerNode): void {
    const parent = node.parent

    if (parent) {
      parent.children.splice(parent.children.indexOf(node), 1)
      node.parent = undefined
    }
  }
}
