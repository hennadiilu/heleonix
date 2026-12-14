import type { IComponentProperty, IComponentUsage } from "@heleonix/hx-language"
import type { UsagePlan } from "./UsagePlan"
import type { IStaticProperty } from "./IStaticProperty"
import { isDirectProperty } from "./isDirectProperty"

const NO_PROPERTIES: readonly IComponentProperty[] = Object.freeze([])

const NO_NAMES: readonly string[] = Object.freeze([])

const NO_LITERALS: readonly IStaticProperty[] = Object.freeze([])

function collectLiterals(
  direct: readonly IComponentProperty[],
  values: readonly unknown[],
): IStaticProperty[] | undefined {
  const literals: IStaticProperty[] = []

  for (let i = 0; i < direct.length; i++) {
    const value = values[i]

    if (value !== null && typeof value === "object") {
      return undefined
    }

    literals.push({ name: direct[i].name, value, hole: undefined })
  }

  return literals
}

const plans = new WeakMap<IComponentUsage, UsagePlan>()

function createUsagePlan(usage: IComponentUsage): UsagePlan {
  const properties = usage.properties ?? NO_PROPERTIES

  if (usage.name !== undefined || !properties.some((property) => isDirectProperty(usage, property))) {
    return {
      bound: properties,
      boundNames: properties.length > 0 ? properties.map((property) => property.name) : NO_NAMES,
      direct: NO_PROPERTIES,
      directValues: NO_PROPERTIES,
      literals: NO_LITERALS,
    }
  }

  const bound: IComponentProperty[] = []
  const direct: IComponentProperty[] = []
  const directValues: unknown[] = []

  for (const property of properties) {
    if (isDirectProperty(usage, property)) {
      direct.push(property)
      directValues.push(JSON.parse(property.value))
    } else {
      bound.push(property)
    }
  }

  return {
    bound: bound.length === 0 ? NO_PROPERTIES : bound,
    boundNames: bound.length === 0 ? NO_NAMES : bound.map((property) => property.name),
    direct,
    directValues,
    literals: collectLiterals(direct, directValues),
  }
}

export function readUsagePlan(usage: IComponentUsage): UsagePlan {
  let plan = plans.get(usage)

  if (!plan) {
    plan = createUsagePlan(usage)
    plans.set(usage, plan)
  }

  return plan
}
