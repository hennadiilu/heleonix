import { CONTROL_WILDCARD } from "./CONTROL_WILDCARD"
import { DEEP_CONTROL_WILDCARD } from "./DEEP_CONTROL_WILDCARD"

/**
 * Whether the controls of a handled path reach a chain of controls, the outermost first: each segment a control's name
 * or tag, `*` any one control, `**` any number of them, none included.
 */
export function matchHandledControls(
  controls: readonly string[],
  chain: readonly { readonly tag?: string; readonly name?: string }[],
  segment = 0,
  level = 0,
): boolean {
  if (segment === controls.length) {
    return level === chain.length
  }

  const expected = controls[segment]

  if (expected === DEEP_CONTROL_WILDCARD) {
    for (let skipped = level; skipped <= chain.length; skipped++) {
      if (matchHandledControls(controls, chain, segment + 1, skipped)) {
        return true
      }
    }

    return false
  }

  if (level === chain.length) {
    return false
  }

  const actual = chain[level]

  return (
    (expected === CONTROL_WILDCARD || expected === actual.name || expected === actual.tag) &&
    matchHandledControls(controls, chain, segment + 1, level + 1)
  )
}
