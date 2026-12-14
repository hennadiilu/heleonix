declare const eventPathBrand: unique symbol

/**
 * A property naming, as static text, an event its component handles - as a binding in the template reads it: `saved`
 * for the template's own, `add:click` for a control's. Editors complete and check the text; a bound value names the
 * event at runtime.
 */
export type EventPath = string & { readonly [eventPathBrand]: "EventPath" }
