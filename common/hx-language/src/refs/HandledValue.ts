declare const handledValueBrand: unique symbol

/**
 * A property a handler writes as it handles an occurrence: the payload of the event or the value of the path its
 * `EventPattern` or `StatePattern` named. Editors type it as what that pattern reaches.
 */
export type HandledValue = { readonly [handledValueBrand]?: "HandledValue" }
