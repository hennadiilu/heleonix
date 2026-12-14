import type { IStyleDeclarations } from "./IStyleDeclarations"
import { mergeStyleDeclarationRecords } from "./mergeStyleDeclarationRecords"

// Timelines by name, the extension's frames laid over a copy of the base's.
export function mergeStyleKeyframes(
  base: Readonly<Record<string, Record<string, IStyleDeclarations>>> | undefined,
  extension: Readonly<Record<string, Record<string, IStyleDeclarations>>>,
): Record<string, Record<string, IStyleDeclarations>> {
  const merged: Record<string, Record<string, IStyleDeclarations>> = {}

  if (base) {
    for (const name of Object.keys(base)) {
      merged[name] = mergeStyleDeclarationRecords(undefined, base[name])
    }
  }

  for (const name of Object.keys(extension)) {
    merged[name] = mergeStyleDeclarationRecords(merged[name], extension[name])
  }

  return merged
}
