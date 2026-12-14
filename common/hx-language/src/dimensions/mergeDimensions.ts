import type { IDimension } from "./IDimension"
import type { IDimensionDefinition } from "./IDimensionDefinition"
import type { DimensionUsage } from "./DimensionUsage"
import { matchDimension } from "./matchDimension"

// The definitions matching the dimension, least specific first, each overlaying
// the result so far or replacing it. A definition that stands alone is handed
// back as it is, so callers treat the result as read-only; one is overlaid only
// on a copy `mergeFn` makes of the result (`mergeFn(undefined, result)`), never
// on a definition or a `base` as given.
export function mergeDimensions<T extends { dimension: IDimension; usage?: DimensionUsage }>(
  definitions: readonly T[],
  dimension: IDimension,
  dimensionDefinitions: readonly IDimensionDefinition[],
  mergeFn: (base: T | undefined, extension: T) => T,
  defaultUsage: DimensionUsage,
  base?: T,
): T | undefined {
  const matches: { definition: T; specificity: number }[] = []

  for (const definition of definitions) {
    const specificity = matchDimension(definition.dimension, dimension, dimensionDefinitions)

    if (specificity !== undefined) {
      matches.push({ definition, specificity })
    }
  }

  matches.sort((left, right) => left.specificity - right.specificity)

  let result: T | undefined = base
  let isOwned = false

  for (const { definition } of matches) {
    const usage = definition.usage ?? defaultUsage

    if (!result || usage === "override") {
      result = definition
      isOwned = false
    } else {
      result = mergeFn(isOwned ? result : mergeFn(undefined, result), definition)
      isOwned = true
    }
  }

  return result
}
