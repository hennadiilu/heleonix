import type { IStyleDeclarations } from "./IStyleDeclarations"
import { setStyleDeclaration } from "./setStyleDeclaration"

// The extension's declarations laid over a copy of the base's.
export function mergeStyleDeclarations(
  base: Readonly<IStyleDeclarations> | undefined,
  extension: Readonly<IStyleDeclarations>,
): IStyleDeclarations {
  const merged = base ? [...base] : []

  for (let i = 0; i < extension.length; i += 2) {
    setStyleDeclaration(merged, extension[i], extension[i + 1])
  }

  return merged
}
