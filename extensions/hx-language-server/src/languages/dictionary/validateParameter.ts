import { COMPONENT_PROPERTY_SEPARATOR } from "@heleonix/hx-language"
import { DefinitionIndex } from "../../index/DefinitionIndex"
import { extractHeadSegment } from "../../references/extractHeadSegment"
import { DICTIONARY_MESSAGES } from "./dictionaryMessages"

export function validateParameter(
  dictName: string,
  key: string,
  param: string,
  index: DefinitionIndex,
): string | undefined {
  const referrers = index.getEntryReferrers("dictionary", dictName, key)

  if (referrers.length === 0) {
    return undefined
  }

  const colon = param.indexOf(COMPONENT_PROPERTY_SEPARATOR)

  return colon >= 0
    ? validateQualifiedParameter(param.slice(0, colon).trim(), param.slice(colon + 1), referrers, index)
    : validatePlainParameter(param, referrers, index)
}

function validatePlainParameter(
  param: string,
  referrers: readonly string[],
  index: DefinitionIndex,
): string | undefined {
  const head = extractHeadSegment(param)

  if (!head) {
    return undefined
  }

  for (const component of referrers) {
    if (hasPropertyHead(index.getComponentProperties(component), head)) {
      return undefined
    }
  }

  return DICTIONARY_MESSAGES.unknownParameter(param)
}

function validateQualifiedParameter(
  control: string,
  statePath: string,
  referrers: readonly string[],
  index: DefinitionIndex,
): string | undefined {
  const tags = new Set<string>()

  for (const component of referrers) {
    for (const tag of index.getControlTags(component, control)) {
      tags.add(tag)
    }
  }

  if (tags.size === 0) {
    return DICTIONARY_MESSAGES.unknownControl(control)
  }

  const head = extractHeadSegment(statePath)

  if (!head) {
    return undefined
  }

  for (const tag of tags) {
    if (hasPropertyHead(index.getComponentProperties(tag), head)) {
      return undefined
    }
  }

  return DICTIONARY_MESSAGES.unknownControlProperty(control, head)
}

function hasPropertyHead(pool: readonly string[], head: string): boolean {
  return pool.some((property) => extractHeadSegment(property) === head)
}
