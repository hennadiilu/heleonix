declare const eventPatternBrand: unique symbol

/**
 * A property naming, as static text, the events its component handles - as a binding in the template reads an event,
 * each segment before `:` a control's name, a component's tag, `*` for any one control or `**` for any number of levels:
 * `saved`, `add:click`, `form.*:submit`, `**.button:click`. Editors complete and check the text; a bound value names
 * the events at runtime.
 */
export type EventPattern = string & { readonly [eventPatternBrand]: "EventPattern" }
