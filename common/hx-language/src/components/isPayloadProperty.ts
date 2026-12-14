import { COMPONENT_PROPERTY_SEPARATOR } from "../names/COMPONENT_PROPERTY_SEPARATOR"
import { PROPERTY_NAME_SEGMENT_SEPARATOR } from "../names/PROPERTY_NAME_SEGMENT_SEPARATOR"
import { EVENT_ATTRIBUTE } from "./EVENT_ATTRIBUTE"

// A `<Raise>` property other than `event` is a field of the payload it raises,
// unless it is dotted or control-addressed - a capture, as on any component.
export function isPayloadProperty(name: string): boolean {
  return (
    name !== EVENT_ATTRIBUTE &&
    !name.includes(PROPERTY_NAME_SEGMENT_SEPARATOR) &&
    !name.includes(COMPONENT_PROPERTY_SEPARATOR)
  )
}
