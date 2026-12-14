declare const eventNameBrand: unique symbol

/**
 * A property naming, as static text, an event its component raises on the component whose template it stands in:
 * `saved`. The component's undeclared properties are the fields of the payload. Editors offer the event and its
 * fields where the template reads them; a bound value names the event at runtime.
 */
export type EventName = string & { readonly [eventNameBrand]: "EventName" }
