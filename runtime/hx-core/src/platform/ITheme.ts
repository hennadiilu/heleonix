import type { IStyleDeclarations } from "@heleonix/hx-language"

// Variables and counter styles are keyed by id, a value refers to a variable as
// `{id}`, as declarations handed to the style driver do, and to a counter style
// by its id.
export interface ITheme {
  readonly variables: Readonly<Record<string, string>>

  readonly fontFaces: Readonly<Record<string, IStyleDeclarations>>

  readonly counterStyles: Readonly<Record<string, IStyleDeclarations>>
}
