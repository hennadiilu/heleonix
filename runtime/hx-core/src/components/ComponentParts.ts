/**
 * What a programmatic component builds in its own scope, by tag, and what each part is given - what an override on a
 * usage of the component can target, and what a component put in a part's place receives. Its type parameters are
 * the component's own, so a part can be given what the component's props hold: `{ Item: { item: T } }`.
 */
export type ComponentParts<T> = { readonly [K in keyof T]: object }
