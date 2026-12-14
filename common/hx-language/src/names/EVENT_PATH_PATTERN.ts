import { IDENTIFIER_PATTERN } from "./IDENTIFIER_PATTERN"

// An event as a binding in a template reads it: the template's own (`saved`)
// or a control's (`add:click`, `table.add:click`).
export const EVENT_PATH_PATTERN = `(?:${IDENTIFIER_PATTERN}(?:[.]${IDENTIFIER_PATTERN})*:)?${IDENTIFIER_PATTERN}`
