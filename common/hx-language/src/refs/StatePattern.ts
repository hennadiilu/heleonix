declare const statePatternBrand: unique symbol

/**
 * A property naming, as static text, the paths its component watches - as a binding in the template reads a path,
 * each segment before `:` a control's name, a component's tag, `*` for any one control or `**` for any number of levels:
 * `count`, `card:title`, `form.*:value`, `**.input:value`. Editors complete and check the text; a bound value names the
 * paths at runtime.
 */
export type StatePattern = string & { readonly [statePatternBrand]: "StatePattern" }
