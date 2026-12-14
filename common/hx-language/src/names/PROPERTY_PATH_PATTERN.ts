import { IDENTIFIER_PATTERN } from "./IDENTIFIER_PATTERN"

// A property as a binding in a template reads it: the template's own (`count`,
// `user.name`) or a control's (`card:title`, `form.card:title`).
export const PROPERTY_PATH_PATTERN = `(?:${IDENTIFIER_PATTERN}(?:[.]${IDENTIFIER_PATTERN})*:)?${IDENTIFIER_PATTERN}(?:[.]${IDENTIFIER_PATTERN})*`
