import type { IThemeTokenGroup } from "./IThemeTokenGroup"
import type { IStyleDeclarations } from "../styling/IStyleDeclarations"
import type { IDimension } from "../dimensions/IDimension"
import type { DimensionUsage } from "../dimensions/DimensionUsage"

export interface IThemeDefinition {
  name: string

  dimension: IDimension

  usage?: DimensionUsage

  base?: string

  tokens: IThemeTokenGroup

  keyframes?: Record<string, Record<string, IStyleDeclarations>>

  fontFaces?: Record<string, IStyleDeclarations>

  counterStyles?: Record<string, IStyleDeclarations>
}
