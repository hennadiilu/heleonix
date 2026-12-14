import type { IStyleDeclarations } from "@heleonix/hx-language"
import { interpolateValue } from "./interpolateValue"
import { getVendorPrefixes } from "./getVendorPrefixes"

export function declarationsToCss(declarations: Readonly<IStyleDeclarations>): string {
  const parts: string[] = []

  for (let i = 0; i < declarations.length; i += 2) {
    const property = declarations[i]
    const interpolated = interpolateValue(declarations[i + 1])

    for (const prefixed of getVendorPrefixes(property)) {
      parts.push(`${prefixed}: ${interpolated};`)
    }

    parts.push(`${property}: ${interpolated};`)
  }

  return parts.join(" ")
}
