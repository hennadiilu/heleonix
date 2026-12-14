import type { StyleSheetElement } from "../elements/StyleSheetElement"

// The rules of a sheet by id, in the order they were first inserted: a rule
// inserted again under an id it holds takes the place of the one it replaces.
// Rules appended and removed since the last `flush` are written then, removals
// first; one removed and inserted again before it stays as it is, since an id
// names one rule.
export class WebStyleSheet {
  private ids: string[] = []

  private readonly held = new Set<string>()

  private readonly removed = new Set<string>()

  private appended: string[] = []

  private readonly element: StyleSheetElement

  public constructor(element: StyleSheetElement) {
    this.element = element
  }

  public insert(id: string, rule: string): void {
    if (this.removed.delete(id)) {
      this.held.add(id)
    } else if (this.held.has(id)) {
      this.replace(id, rule)
    } else {
      this.held.add(id)
      this.ids.push(id)
      this.appended.push(rule)
    }
  }

  public remove(id: string): void {
    if (this.held.delete(id)) {
      this.removed.add(id)
    }
  }

  public flush(): void {
    if (this.removed.size > 0) {
      this.flushRemoved()
    }

    if (this.appended.length > 0) {
      const rules = this.appended

      this.appended = []
      this.element.insertRules(rules, this.ids.length - rules.length)
    }
  }

  private replace(id: string, rule: string): void {
    this.flush()

    const index = this.ids.lastIndexOf(id)

    this.element.deleteRule(index)
    this.element.insertRules([rule], index)
  }

  // In one pass over the ids, deleting from the last, so each index still holds.
  private flushRemoved(): void {
    const ids = this.ids
    const written = ids.length - this.appended.length
    const kept: string[] = []
    const appended: string[] = []
    const deleted: number[] = []

    for (let index = 0; index < ids.length; index++) {
      const id = ids[index]

      if (!this.removed.has(id)) {
        kept.push(id)

        if (index >= written) {
          appended.push(this.appended[index - written])
        }
      } else if (index < written) {
        deleted.push(index)
      }
    }

    for (let i = deleted.length - 1; i >= 0; i--) {
      this.element.deleteRule(deleted[i])
    }

    this.ids = kept
    this.appended = appended
    this.removed.clear()
  }
}
