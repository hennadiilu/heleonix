import { Errors, HeleonixError } from "@heleonix/hx-core"
import { LazyStyleElement } from "./LazyStyleElement"
import type { StyleSheetElement } from "./StyleSheetElement"

export class RootElement {
  private element: HTMLElement | undefined

  private readonly styleElements: HTMLStyleElement[] = []

  private readonly publishedVariables = new Set<string>()

  public attach(element: HTMLElement): void {
    this.element = element
  }

  public createSheet(): StyleSheetElement {
    return new LazyStyleElement(() => this.appendStyleElement())
  }

  public publishVariable(property: string, value: string): void {
    this.requireElement().style.setProperty(property, value)

    this.publishedVariables.add(property)
  }

  public unpublishVariable(property: string): void {
    this.requireElement().style.removeProperty(property)

    this.publishedVariables.delete(property)
  }

  public clear(): void {
    for (const styleElement of this.styleElements) {
      styleElement.remove()
    }

    for (const property of this.publishedVariables) {
      this.element?.style.removeProperty(property)
    }

    this.styleElements.length = 0

    this.publishedVariables.clear()

    this.element = undefined
  }

  private requireElement(): HTMLElement {
    if (!this.element) {
      throw new HeleonixError(Errors.noRootHost)
    }

    return this.element
  }

  private appendStyleElement(): HTMLStyleElement {
    const element = this.requireElement()
    const styleElement = document.createElement("style")

    element.appendChild(styleElement)

    this.styleElements.push(styleElement)

    return styleElement
  }
}
