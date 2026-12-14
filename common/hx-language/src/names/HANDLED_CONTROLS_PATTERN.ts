import { IDENTIFIER_PATTERN } from "./IDENTIFIER_PATTERN"

const SEGMENT = `(?:${IDENTIFIER_PATTERN}|[*]{1,2})`

// The controls part of a handled path: names, tags, `*` and `**`, a `**` never
// beside another.
export const HANDLED_CONTROLS_PATTERN = `(?![^:]*[*]{2}[.][*]{2})${SEGMENT}(?:[.]${SEGMENT})*`
