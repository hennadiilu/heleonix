declare const actionNameBrand: unique symbol

/**
 * A property naming, as static text, an action its component executes: `Submit` for `SubmitAction`. The component's
 * undeclared properties are the action's parameters. Editors complete and check the name and the parameters; a bound
 * value names the action at runtime.
 */
export type ActionName = string & { readonly [actionNameBrand]: "ActionName" }
