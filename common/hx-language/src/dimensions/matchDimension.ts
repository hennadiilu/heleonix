import type { IDimension } from "./IDimension"
import type { IDimensionDefinition } from "./IDimensionDefinition"

export function matchDimension(
  constraint: IDimension,
  dimension: IDimension,
  dimensionDefinitions: readonly IDimensionDefinition[],
): number | undefined {
  let specificity = 0

  // A definition constrained on a dimension only applies when the current dimension
  // has that exact value; with the value unset, or the dimension not declared at all
  // (a package may ship variants an application does not support), it never applies.
  for (const name of Object.keys(constraint)) {
    if (constraint[name] !== dimension[name] || !dimensionDefinitions.some((definition) => definition.name === name)) {
      return undefined
    }

    specificity++
  }

  return specificity
}
