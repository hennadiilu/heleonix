import type { IStyleDeclarations } from "./IStyleDeclarations"
import type { IStyleRules } from "./IStyleRules"
import { mergeStyleDeclarations } from "./mergeStyleDeclarations"

// The extension's rules laid over a copy of the base's: a rule of a key the base
// has merges into it in its place, any other follows.
export function mergeStyleRules(
  base: Readonly<IStyleRules> | undefined,
  extension: Readonly<IStyleRules>,
): IStyleRules {
  const merged: IStyleRules = []
  const places = new Map<string, number>()

  for (let i = 0; base && i < base.length; i += 2) {
    places.set(base[i] as string, merged.length)
    merged.push(base[i], [...(base[i + 1] as IStyleDeclarations)])
  }

  for (let i = 0; i < extension.length; i += 2) {
    const key = extension[i] as string
    const declarations = extension[i + 1] as IStyleDeclarations
    const place = places.get(key)

    if (place === undefined) {
      places.set(key, merged.length)
      merged.push(key, [...declarations])
    } else {
      merged[place + 1] = mergeStyleDeclarations(merged[place + 1] as IStyleDeclarations, declarations)
    }
  }

  return merged
}
