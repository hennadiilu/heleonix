import type { IComponentProperty, IComponentUsage } from "@heleonix/hx-language"
import { COMPONENT_PROPERTY_SEPARATOR, PROPERTY_NAME_SEGMENT_SEPARATOR } from "@heleonix/hx-language"

// A literal of a component's own property - not a field, not one addressed to a
// control - on a usage no template can reach, having no name: what it sets is
// never read, watched or overridden from anywhere else.
export function isDirectProperty(usage: IComponentUsage, property: IComponentProperty): boolean {
  return (
    usage.name === undefined &&
    property.type === "literal" &&
    !property.converters?.length &&
    !property.name.includes(PROPERTY_NAME_SEGMENT_SEPARATOR) &&
    !property.name.includes(COMPONENT_PROPERTY_SEPARATOR)
  )
}
