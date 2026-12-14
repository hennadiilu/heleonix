import type { IStyleDeclarations } from "./IStyleDeclarations"
import { mergeStyleDeclarations } from "./mergeStyleDeclarations"

// Declarations by name - font faces, counter styles, a timeline's frames - with
// the extension's laid over a copy of the base's, name by name.
export function mergeStyleDeclarationRecords(
  base: Readonly<Record<string, IStyleDeclarations>> | undefined,
  extension: Readonly<Record<string, IStyleDeclarations>>,
): Record<string, IStyleDeclarations> {
  const merged: Record<string, IStyleDeclarations> = {}

  if (base) {
    for (const name of Object.keys(base)) {
      merged[name] = [...base[name]]
    }
  }

  for (const name of Object.keys(extension)) {
    merged[name] = mergeStyleDeclarations(merged[name], extension[name])
  }

  return merged
}
