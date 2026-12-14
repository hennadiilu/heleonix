import type { IThemeFile } from "./IThemeFile"

/** A theme's files: dependencies lie below the workspace, as the sources they compile to do. */
export interface IThemeLayers {
  dependencies: IThemeFile[]

  workspace: IThemeFile[]
}
