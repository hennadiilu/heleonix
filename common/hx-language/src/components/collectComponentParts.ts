import type { IComponentPartMetaEntry } from "../meta/IComponentPartMetaEntry"
import { CONTENT_TAG } from "./CONTENT_TAG"
import type { IComponentOverride } from "./IComponentOverride"
import type { IComponentUsage } from "./IComponentUsage"

/**
 * The parts a template's usages build in its own scope - every usage written in it, content passed into another
 * component included, an inline override's template excluded, since that is a scope of its own - without what each
 * is given, which only the analyzer types.
 */
export function collectComponentParts(usages: readonly IComponentUsage[]): IComponentPartMetaEntry[] {
  const parts = new Map<string, IComponentPartMetaEntry>()

  collect(usages, parts)

  return [...parts.values()]
}

function collect(usages: readonly IComponentUsage[], parts: Map<string, IComponentPartMetaEntry>): void {
  for (const usage of usages) {
    if (usage.tag !== CONTENT_TAG) {
      const part = createPart(usage)

      parts.set(JSON.stringify(part), part)
    }

    if (usage.children) {
      collect(usage.children, parts)
    }
  }
}

function createPart(usage: IComponentUsage): IComponentPartMetaEntry {
  const part: IComponentPartMetaEntry = { tag: usage.tag }

  if (usage.name) {
    part.name = usage.name
  }

  if (usage.overrides && usage.overrides.length > 0) {
    part.overrides = {}

    for (const override of usage.overrides) {
      part.overrides[override.target] = readReplacement(override)
    }
  }

  return part
}

function readReplacement(override: IComponentOverride): string | IComponentPartMetaEntry[] | null {
  if (override.children) {
    return collectComponentParts(override.children)
  }

  const binding = override.binding

  if (!binding) {
    return ""
  }

  if (binding.type === "state") {
    return binding.value
  }

  if (binding.type === "literal") {
    const value: unknown = JSON.parse(binding.value)

    return typeof value === "string" ? value : null
  }

  return null
}
