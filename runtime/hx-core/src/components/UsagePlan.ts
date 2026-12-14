import type { IComponentProperty } from "@heleonix/hx-language"
import type { IStaticProperty } from "./IStaticProperty"

// What a usage's properties come to, worked out once per usage and shared by
// every instance built from it: those bound through the binder, and the direct
// literals going straight to the component - parsed once, unless an object or
// an array, which each instance is given a copy of.
export interface UsagePlan {
  bound: readonly IComponentProperty[]

  boundNames: readonly string[]

  direct: readonly IComponentProperty[]

  directValues: readonly unknown[]

  // The direct literals as an element's own static content carries them, unless
  // one is an object or an array.
  literals: readonly IStaticProperty[] | undefined
}
