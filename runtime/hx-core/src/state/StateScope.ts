import type { FQComponentName } from "@heleonix/hx-language"
import type { Component } from "../components/Component"

// What a path of state is read in: a component, reached below the root it holds,
// or a scope by its name - `undefined` for none, as a root component has.
export type StateScope = Component | FQComponentName | undefined
