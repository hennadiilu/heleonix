import { mergeStyleKeyframes, mergeStyleRules } from "@heleonix/hx-language"
import type { DimensionUsage, IStyleDefinition } from "@heleonix/hx-language"
import { Merger } from "@heleonix/hx-utils"
import { DefinitionLoader } from "../definitions/DefinitionLoader"

export class StyleDefinitionLoader extends DefinitionLoader<IStyleDefinition> {
  protected readonly defaultUsage: DimensionUsage = "extend"

  protected mergeDeeply(base: IStyleDefinition | undefined, extension: IStyleDefinition): IStyleDefinition {
    const result: IStyleDefinition = base ?? {
      name: extension.name,
      usage: extension.usage,
      dimension: { ...extension.dimension },
      rules: [],
    }

    result.rules = mergeStyleRules(result.rules, extension.rules)

    if (extension.keyframes) {
      result.keyframes = mergeStyleKeyframes(result.keyframes, extension.keyframes)
    }

    if (extension.applies) {
      result.applies = Merger.mergeDeeply(result.applies ?? {}, extension.applies)
    }

    return result
  }
}
