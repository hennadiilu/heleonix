import type { IMemberType } from "../members/IMemberType"
import type { ITypeFact } from "../members/ITypeFact"

export interface IConverterActionMetaEntry {
  name: string

  params: IMemberType[]

  /** A converter's value type: what the source it converts must be. */
  value?: ITypeFact

  /** A converter's result type: what the binding gives once converted. */
  result?: ITypeFact
}
