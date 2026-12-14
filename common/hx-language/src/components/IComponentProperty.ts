import type { IBindingExpression } from "../bindings/IBindingExpression"

// A property is the binding it is given, under its name.
export interface IComponentProperty extends IBindingExpression {
  name: string
}
