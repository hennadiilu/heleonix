import { IDENTIFIER_PATTERN } from "./IDENTIFIER_PATTERN"
import { HANDLED_CONTROLS_PATTERN } from "./HANDLED_CONTROLS_PATTERN"

// The events a handler handles, as a binding in a template reads an event, with
// tags and wildcards among the controls: `saved`, `add:click`, `**.button:click`.
export const HANDLED_EVENT_PATTERN = `(?:${HANDLED_CONTROLS_PATTERN}:)?${IDENTIFIER_PATTERN}`
