import type { DimensionUsage, IDimension } from "@heleonix/hx-language"

/** A theme file: its usage, base and flattened tokens (dot-path -> value), and where it is. */
export interface IThemeFile {
  usage?: DimensionUsage

  base?: string

  tokens: Record<string, string>

  // Unset for a file a dependency's meta delivers, which is never diagnosed.
  path?: string

  dimension: IDimension
}
