import type { DimensionUsage } from "../dimensions/DimensionUsage"
import type { IDimension } from "../dimensions/IDimension"

export interface IThemeMetaEntry {
  name: string

  dimension: IDimension

  usage?: DimensionUsage

  base?: string

  tokens: Record<string, string>
}
