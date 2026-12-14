import type { ITypeFact } from "@heleonix/hx-language"
import type { IMemberType } from "./IMemberType"

/** What a converter takes as arguments, and the values it takes and gives when its class says more than `unknown`. */
export interface IConverterContract {
  params: IMemberType[]

  value?: ITypeFact

  result?: ITypeFact
}
