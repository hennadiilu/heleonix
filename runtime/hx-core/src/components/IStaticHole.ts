import type { IBindingExpression } from "@heleonix/hx-language"

export interface IStaticHole {
  readonly binding: IBindingExpression

  // A text is written as content, the way `Content` renders a value.
  readonly isText: boolean

  // A named node's property is bound at that node's own path, as a named
  // control's is: the name of its node, and its name.
  readonly owner: string | undefined

  readonly property: string | undefined
}
