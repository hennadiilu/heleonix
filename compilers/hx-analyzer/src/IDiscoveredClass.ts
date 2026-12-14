import type { ITypeFact } from "@heleonix/hx-language"
import type { IMemberType } from "./IMemberType"

export interface IDiscoveredClass {
  className: string

  base: "Converter" | "Action"

  name: string

  hasHxName: boolean

  file: string

  line: number

  character: number

  docs?: string

  params: IMemberType[]

  // A converter's value and result types, when its `TValue`/`TReturn` say more than `unknown`.
  value?: ITypeFact

  result?: ITypeFact
}
