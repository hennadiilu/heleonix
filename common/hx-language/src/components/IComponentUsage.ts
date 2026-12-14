import type { BindingType } from "../bindings/BindingType"
import type { IComponentProperty } from "./IComponentProperty"
import type { IComponentOverride } from "./IComponentOverride"

export interface IComponentUsage {
  tag: string

  name?: string

  properties?: IComponentProperty[]

  children?: IComponentUsage[]

  overrides?: IComponentOverride[]

  // A text - a \`Content\` with only its \`value\` given - carries that value's
  // binding itself, in place of a property.
  type?: BindingType

  value?: string

  converters?: string[]
}
