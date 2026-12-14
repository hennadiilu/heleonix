declare const stateTargetBrand: unique symbol

/**
 * A property naming, as static text, a path its component writes - as a binding in the template reads it: `count`,
 * `user.name`, `card:title`. Editors complete and check the text and count the path as written state; a bound value
 * names the path at runtime.
 */
export type StateTarget = string & { readonly [stateTargetBrand]: "StateTarget" }
