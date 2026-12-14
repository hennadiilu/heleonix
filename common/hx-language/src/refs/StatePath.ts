declare const statePathBrand: unique symbol

/**
 * A property naming, as static text, a path its component reads or watches - as a binding in the template reads it:
 * `count`, `user.name`, `card:title`. Editors complete and check the text; a bound value names the path at runtime.
 */
export type StatePath = string & { readonly [statePathBrand]: "StatePath" }
