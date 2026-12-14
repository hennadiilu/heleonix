import type { IBindingExpression } from "../bindings/IBindingExpression"
import type { IComponentUsage } from "./IComponentUsage"
import { CONTENT_VALUE_PROPERTY } from "./CONTENT_VALUE_PROPERTY"

// The binding of a \`Content\`'s value: the usage itself for a text, its \`value\`
// property otherwise.
export function findContentBinding(usage: IComponentUsage): IBindingExpression | undefined {
  if (usage.type !== undefined) {
    return usage as IBindingExpression
  }

  return usage.properties?.find((property) => property.name === CONTENT_VALUE_PROPERTY)
}
