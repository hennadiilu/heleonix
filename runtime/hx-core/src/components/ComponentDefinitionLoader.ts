import type { DimensionUsage, IComponentDefinition, IDimension } from "@heleonix/hx-language"
import { DefinitionLoader } from "../definitions/DefinitionLoader"

export class ComponentDefinitionLoader extends DefinitionLoader<IComponentDefinition> {
  protected readonly defaultUsage: DimensionUsage = "override"

  protected override mergeMatches(
    definitions: readonly IComponentDefinition[],
    dimension: IDimension,
    base?: IComponentDefinition,
  ): IComponentDefinition | undefined {
    return super.mergeMatches([...definitions].reverse(), dimension, base)
  }

  protected mergeDeeply(
    _base: IComponentDefinition | undefined,
    extension: IComponentDefinition,
  ): IComponentDefinition {
    return extension
  }
}
