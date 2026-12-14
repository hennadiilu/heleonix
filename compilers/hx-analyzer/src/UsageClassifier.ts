import {
  COMPONENT_PROPERTY_SEPARATOR,
  OVERRIDE_PROPERTY,
  PROPERTY_NAME_SEGMENT_SEPARATOR,
  type IComponentProperty,
  type IComponentUsage,
  TextProperties,
} from "@heleonix/hx-language"
import type { IComponentContract } from "./IComponentContract"
import type { IUsageFacts } from "./IUsageFacts"

/** Sorts each usage's properties by what they are, by its component's contract, once per analysis. */
export class UsageClassifier {
  private readonly facts = new WeakMap<IComponentUsage, IUsageFacts>()

  public constructor(private readonly contracts: ReadonlyMap<string, IComponentContract>) {}

  public classify(usage: IComponentUsage): IUsageFacts {
    let facts = this.facts.get(usage)

    if (!facts) {
      facts = this.read(usage)
      this.facts.set(usage, facts)
    }

    return facts
  }

  // A dotted name captures an event; a `target:` name reaches what the component
  // builds; with a property naming an action, the names the contract does not
  // declare are the action's arguments.
  private read(usage: IComponentUsage): IUsageFacts {
    const members = this.contracts.get(usage.tag)?.members
    const actionName = members ? [...members.values()].find((member) => member.role === "actionName")?.name : undefined
    const given: IComponentProperty[] = []
    const captures: IComponentProperty[] = []
    const addresses: IUsageFacts["addresses"][number][] = []
    const roleTexts: IUsageFacts["roleTexts"][number][] = []
    const args: IComponentProperty[] = []
    let named: IComponentProperty | undefined

    for (const property of TextProperties.read(usage)) {
      const separator = property.name.lastIndexOf(COMPONENT_PROPERTY_SEPARATOR)
      const own = property.name.slice(separator + 1)

      if (own.includes(PROPERTY_NAME_SEGMENT_SEPARATOR)) {
        captures.push(property)

        continue
      }

      if (separator >= 0) {
        if (separator > 0 && own && own !== OVERRIDE_PROPERTY) {
          addresses.push({ property, target: property.name.slice(0, separator), name: own })
        }

        continue
      }

      const member = members?.get(property.name)

      if (member?.role && property.type === "literal") {
        roleTexts.push({ role: member.role, value: parseJson(property.value), property })
      }

      if (property.name === actionName) {
        named = property
      }

      if (actionName !== undefined && !member) {
        args.push(property)
      } else {
        given.push(property)
      }
    }

    const call =
      actionName === undefined ? undefined : { action: named ? readStaticName(named) : undefined, named, args }

    return { given, captures, addresses, call, roleTexts }
  }
}

function readStaticName(property: IComponentProperty): string | undefined {
  const value = property.type === "literal" ? parseJson(property.value) : undefined

  return typeof value === "string" ? value.trim() : undefined
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown
  } catch {
    return undefined
  }
}
