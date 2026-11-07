import type { ITheme } from "@heleonix/hx-core"
import { composeThemeVariables } from "@heleonix/hx-platform-web"

export function renderThemeVariables(variables: ITheme["variables"]): string {
  return [...composeThemeVariables(variables)].map(([property, value]) => `${property}: ${value}`).join("; ")
}
