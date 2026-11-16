import { Errors, HeleonixError } from "@heleonix/hx-core"
import type { IWebDocument } from "../IWebDocument"
import { DocumentStyleElement } from "./DocumentStyleElement"
import { LazyStyleElement } from "./LazyStyleElement"
import type { StyleSheetElement } from "./StyleSheetElement"

export class RootElement<TNode> {
  private element: TNode | undefined

  private readonly styleElements: TNode[] = []

  private readonly publishedVariables = new Set<string>()

  private readonly document: IWebDocument<TNode>

  public constructor(document: IWebDocument<TNode>) {
    this.document = document
  }

  public attach(element: TNode): void {
    this.element = element
  }

  public createSheet(): StyleSheetElement {
    return new LazyStyleElement(() => this.appendStyleElement())
  }

  public publishVariable(property: string, value: string): void {
    this.document.setStyleProperty(this.requireElement(), property, value)

    this.publishedVariables.add(property)
  }

  public unpublishVariable(property: string): void {
    this.document.removeStyleProperty(this.requireElement(), property)

    this.publishedVariables.delete(property)
  }

  public clear(): void {
    const element = this.element

    if (element !== undefined) {
      for (const styleElement of this.styleElements) {
        this.document.removeChild(element, styleElement)
      }

      for (const property of this.publishedVariables) {
        this.document.removeStyleProperty(element, property)
      }
    }

    this.styleElements.length = 0

    this.publishedVariables.clear()

    this.element = undefined
  }

  private requireElement(): TNode {
    if (this.element === undefined) {
      throw new HeleonixError(Errors.noRootHost)
    }

    return this.element
  }

  private appendStyleElement(): StyleSheetElement {
    const element = this.requireElement()
    const styleElement = this.document.createElement("style")

    this.document.insertChild(element, styleElement, undefined)

    this.styleElements.push(styleElement)

    return new DocumentStyleElement(this.document, styleElement)
  }
}
