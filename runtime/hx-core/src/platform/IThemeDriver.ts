import type { ITheme } from "./ITheme"

export interface IThemeDriver {
  apply(theme: ITheme): void
}
