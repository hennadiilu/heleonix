import { COMPONENT_NAME_SEGMENT_SEPARATOR } from "./COMPONENT_NAME_SEGMENT_SEPARATOR"
import { COMPONENT_PROPERTY_SEPARATOR } from "./COMPONENT_PROPERTY_SEPARATOR"

const NO_CONTROLS: readonly string[] = Object.freeze([])

/**
 * The controls a handled path reaches and what of theirs it names: `form.*:submit` reaches `["form", "*"]` for
 * `submit`; the template's own `saved` reaches none.
 */
export function splitHandledPath(path: string): { readonly controls: readonly string[]; readonly member: string } {
  const separator = path.indexOf(COMPONENT_PROPERTY_SEPARATOR)

  if (separator < 0) {
    return { controls: NO_CONTROLS, member: path }
  }

  return {
    controls: path.slice(0, separator).split(COMPONENT_NAME_SEGMENT_SEPARATOR),
    member: path.slice(separator + 1),
  }
}
