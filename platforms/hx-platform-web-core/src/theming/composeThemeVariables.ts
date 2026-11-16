import type { ITheme } from "@heleonix/hx-core"
import { formatCssVariableProperty } from "../styling/formatCssVariableProperty"
import { interpolateValue } from "../styling/interpolateValue"

// An alias publishes as a `var()` chain to the token it names, so DevTools
// shows the chain and an overlay swaps one link.
export function composeThemeVariables(variables: ITheme["variables"]): ReadonlyMap<string, string> {
  return new Map(
    Object.entries(variables).map(([id, value]) => [formatCssVariableProperty(id), interpolateValue(value)]),
  )
}
