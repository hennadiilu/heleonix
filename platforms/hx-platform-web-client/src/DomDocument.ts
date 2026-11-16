import type { IWebDocument } from "@heleonix/hx-platform-web-core"

export class DomDocument implements IWebDocument<HTMLElement> {
  private readonly document: Document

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

  public setText(node: HTMLElement, text: string): void {
    node.textContent = text
  }

  public hasEvent(node: HTMLElement, name: string): boolean {
    return `on${name}` in node
  }

  public hasProperty(node: HTMLElement, name: string): boolean {
    return name in node
  }

  public setProperty(node: HTMLElement, name: string, value: unknown): void {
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

  public addClass(node: HTMLElement, name: string): void {
    node.classList.add(name)
  }

  public removeClass(node: HTMLElement, name: string): void {
    node.classList.remove(name)
  }

  public listen(node: HTMLElement, event: string, handler: (event: unknown) => void): () => void {
    node.addEventListener(event, handler)

    return () => node.removeEventListener(event, handler)
  }
}
