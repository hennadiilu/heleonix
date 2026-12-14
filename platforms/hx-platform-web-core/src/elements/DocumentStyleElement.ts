import type { IWebDocument } from "../IWebDocument"
import type { StyleSheetElement } from "./StyleSheetElement"

export class DocumentStyleElement<TNode> implements StyleSheetElement {
  private text: string | null = null

  private readonly document: IWebDocument<TNode>

  private readonly node: TNode

  public constructor(document: IWebDocument<TNode>, node: TNode) {
    this.document = document
    this.node = node
  }

  public get textContent(): string | null {
    return this.text
  }

  public set textContent(value: string | null) {
    this.text = value

    this.document.setText(this.node, value ?? "")
  }

  public insertRules(rules: readonly string[], index: number): void {
    this.document.insertRules(this.node, rules, index)
  }

  public deleteRule(index: number): void {
    this.document.deleteRule(this.node, index)
  }
}
