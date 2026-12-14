import type { IComponentProperty } from "./IComponentProperty"
import type { IComponentUsage } from "./IComponentUsage"
import { CONTENT_VALUE_PROPERTY } from "./CONTENT_VALUE_PROPERTY"

const NO_PROPERTIES: readonly IComponentProperty[] = Object.freeze([])

// A usage's properties as a list - a text's binding as its \`value\` property,
// made once per usage - and back from that property to the text it stands for.
export class TextProperties {
  private static readonly byUsage = new WeakMap<IComponentUsage, readonly IComponentProperty[]>()

  private static readonly usages = new WeakMap<object, IComponentUsage>()

  private constructor() {}

  public static read(usage: IComponentUsage): readonly IComponentProperty[] {
    if (usage.type === undefined) {
      return usage.properties ?? NO_PROPERTIES
    }

    let properties = TextProperties.byUsage.get(usage)

    if (!properties) {
      const property: IComponentProperty = {
        name: CONTENT_VALUE_PROPERTY,
        type: usage.type,
        value: usage.value ?? "",
        converters: usage.converters,
      }

      properties = [property]
      TextProperties.byUsage.set(usage, properties)
      TextProperties.usages.set(property, usage)
    }

    return properties
  }

  public static findUsage(property: object): IComponentUsage | undefined {
    return TextProperties.usages.get(property)
  }
}
