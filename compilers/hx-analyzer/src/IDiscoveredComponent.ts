import type { IComponentPartMetaEntry } from "@heleonix/hx-language"
import type { IMemberType } from "./IMemberType"

export interface IDiscoveredComponent {
  className: string

  name: string

  hasHxName: boolean

  file: string

  line: number

  character: number

  docs?: string

  props: IMemberType[]

  // A string index signature on the props type admits props it does not name.
  open: boolean

  events: IMemberType[]

  // It extends `Handler`: it builds its children each time it handles something.
  handler: boolean

  // It extends `Statement`: it acts once, when it is built.
  statement: boolean

  // The members of its props that are functions, however deep, each where
  // TypeScript declares it - the props type's own file, which may be another.
  functionProps: { path: string; name: string; file: string; line: number; character: number }[]

  // The type parameters its contracts leave open, inferred at each usage.
  typeParameters?: string[]

  // What it builds in its own scope and what each part is given, from its part
  // contracts (`TParts`); absent when it declares none, leaving its overrides unchecked.
  parts?: IComponentPartMetaEntry[]
}
