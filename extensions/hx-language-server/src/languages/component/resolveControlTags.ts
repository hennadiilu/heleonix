import type { IAnalyzerSnapshot } from "../../analysis/IAnalyzerSnapshot"

/**
 * The tags of the components a path of control names reaches: the first name among the controls of where it starts -
 * state scopes or components - each next one among those of the components reached.
 */
export function resolveControlTags(
  controls: IAnalyzerSnapshot["controls"],
  starts: Iterable<string>,
  segments: readonly string[],
): Set<string> {
  let current = new Set(starts)

  for (const segment of segments) {
    const next = new Set<string>()

    for (const key of current) {
      for (const tag of controls.get(key)?.get(segment) ?? []) {
        next.add(tag)
      }
    }

    current = next
  }

  return current
}
