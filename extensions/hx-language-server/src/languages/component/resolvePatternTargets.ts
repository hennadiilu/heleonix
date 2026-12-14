import { CONTROL_WILDCARD, DEEP_CONTROL_WILDCARD } from "@heleonix/hx-language"
import type { IAnalyzerSnapshot } from "../../analysis/IAnalyzerSnapshot"

/**
 * The components the controls of a handled path reach from the scopes it starts in, by name: each segment a control's
 * name or the tag of a component built there, `*` everything built there, `**` everything at any number of levels
 * below, none included.
 */
export function resolvePatternTargets(
  snapshot: Pick<IAnalyzerSnapshot, "controls" | "tags">,
  starts: Iterable<string>,
  segments: readonly string[],
): Set<string> {
  let current = new Set(starts)

  for (const segment of segments) {
    const next = new Set<string>()

    if (segment === DEEP_CONTROL_WILDCARD) {
      collectBelow(snapshot, current, next)
    } else {
      for (const key of current) {
        const tags = snapshot.tags.get(key) ?? []

        if (segment === CONTROL_WILDCARD) {
          tags.forEach((tag) => next.add(tag))

          continue
        }

        for (const tag of snapshot.controls.get(key)?.get(segment) ?? []) {
          next.add(tag)
        }

        if (tags.includes(segment)) {
          next.add(segment)
        }
      }
    }

    current = next
  }

  return current
}

function collectBelow(snapshot: Pick<IAnalyzerSnapshot, "tags">, keys: Iterable<string>, found: Set<string>): void {
  const pending = [...keys]

  for (let key = pending.pop(); key !== undefined; key = pending.pop()) {
    if (!found.has(key)) {
      found.add(key)
      pending.push(...(snapshot.tags.get(key) ?? []))
    }
  }
}
