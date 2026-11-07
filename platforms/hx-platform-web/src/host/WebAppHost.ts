import { Errors, HeleonixError } from "@heleonix/hx-core"
import { LazyStyleElement } from "./LazyStyleElement"
import type { StyleSheetElement } from "./StyleSheetElement"

export class WebAppHost {
  private root: HTMLElement | undefined

  private readonly elements: HTMLStyleElement[] = []

  private readonly publishedVariables = new Set<string>()

  public get rootElement(): HTMLElement | undefined {
    return this.root
  }

  public setRoot(element: HTMLElement): void {
    this.root = element
  }

  public createSheet(): StyleSheetElement {
    return new LazyStyleElement(() => this.appendStyleElement())
  }

  public publishVariable(property: string, value: string): void {
    this.requireRoot().style.setProperty(property, value)

    this.publishedVariables.add(property)
  }

  public unpublishVariable(property: string): void {
    this.requireRoot().style.removeProperty(property)

    this.publishedVariables.delete(property)
  }

  public clear(): void {
    for (const element of this.elements) {
      element.remove()
    }

    for (const property of this.publishedVariables) {
      this.root?.style.removeProperty(property)
    }

    this.elements.length = 0

    this.publishedVariables.clear()

    this.root = undefined
  }

  private requireRoot(): HTMLElement {
    if (!this.root) {
      throw new HeleonixError(Errors.noRootHost)
    }

    return this.root
  }

  private appendStyleElement(): HTMLStyleElement {
    const root = this.requireRoot()
    const element = document.createElement("style")

    root.appendChild(element)

    this.elements.push(element)

    return element
  }
}
