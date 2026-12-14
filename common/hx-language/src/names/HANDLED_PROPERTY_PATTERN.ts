import { IDENTIFIER_PATTERN } from "./IDENTIFIER_PATTERN"
import { HANDLED_CONTROLS_PATTERN } from "./HANDLED_CONTROLS_PATTERN"

// The paths a handler watches, as a binding in a template reads a path, with
// tags and wildcards among the controls: `count`, `card:title`, `form.*:value`.
export const HANDLED_PROPERTY_PATTERN = `(?:${HANDLED_CONTROLS_PATTERN}:)?${IDENTIFIER_PATTERN}(?:[.]${IDENTIFIER_PATTERN})*`
