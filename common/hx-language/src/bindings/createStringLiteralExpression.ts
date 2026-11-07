import type { IBindingExpression } from "./IBindingExpression"

export function createStringLiteralExpression(text: string): IBindingExpression {
  return { type: "literal", value: JSON.stringify(text) }
}
