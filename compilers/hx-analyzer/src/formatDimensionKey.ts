import type { IDimension } from "@heleonix/hx-language"

/** A dimension as one stable text: its names sorted, each with its value. */
export function formatDimensionKey(dimension: IDimension): string {
  return Object.keys(dimension)
    .sort()
    .map((name) => `${name}=${dimension[name]}`)
    .join(", ")
}
