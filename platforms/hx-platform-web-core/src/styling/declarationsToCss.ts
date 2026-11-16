import { interpolateValue } from "./interpolateValue"
import { getVendorPrefixes } from "./getVendorPrefixes"

export function declarationsToCss(declarations: Readonly<Record<string, string>>): string {
  const parts: string[] = []

  for (const [property, value] of Object.entries(declarations)) {
    const interpolated = interpolateValue(value)

    for (const prefixed of getVendorPrefixes(property)) {
      parts.push(`${prefixed}: ${interpolated};`)
    }

    parts.push(`${property}: ${interpolated};`)
  }

  return parts.join(" ")
}
