import type { StyleSheetElement } from "./StyleSheetElement"

export class LazyStyleElement implements StyleSheetElement {
  private element: StyleSheetElement | undefined

  private pending: string | null = null

  private readonly materialize: () => StyleSheetElement

  public constructor(materialize: () => StyleSheetElement) {
    this.materialize = materialize
  }

  public get textContent(): string | null {
    return this.element ? this.element.textContent : this.pending
  }

  public set textContent(value: string | null) {
    if (!this.element && !value) {
      this.pending = value

      return
    }

    this.element ??= this.materialize()

    this.element.textContent = value
  }

  public insertRules(rules: readonly string[], index: number): void {
    this.element ??= this.materialize()

    this.element.insertRules(rules, index)
  }

  public deleteRule(index: number): void {
    this.element?.deleteRule(index)
  }
}
