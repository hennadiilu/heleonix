export interface StyleSheetElement {
  textContent: string | null

  insertRules(rules: readonly string[], index: number): void

  deleteRule(index: number): void
}
