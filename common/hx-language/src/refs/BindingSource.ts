declare const bindingSourceBrand: unique symbol

/**
 * A style qualifier's argument naming what it reads: a binding source in braces - `{prop}`, `{ctrl.path:prop}`,
 * `{@Dict.key}`, `{#Config.path}`, `{$Theme.token}` - or bare literal text, a number or boolean as typed, anything else
 * the text itself (`12px`). Editors complete and check the braced source as every binding of the style.
 */
export type BindingSource = string & { readonly [bindingSourceBrand]: "BindingSource" }
