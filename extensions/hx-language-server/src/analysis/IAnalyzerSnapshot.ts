import type { IComponentInfo, IConverterActionInfo, IStateSlot, ITypedStatePath } from "@heleonix/hx-analyzer"
import type { IQualifierDefinition } from "@heleonix/hx-language"

export interface IAnalyzerSnapshot {
  converters: readonly IConverterActionInfo[]

  actions: readonly IConverterActionInfo[]

  components: readonly IComponentInfo[]

  themeTokens: ReadonlyMap<string, string>

  qualifiers: readonly IQualifierDefinition[]

  controlNames: ReadonlyMap<string, readonly string[]>

  // The named controls each state scope builds, with the tags of the components standing there - a template's by its
  // name, an inline override template's by `joinStateScopeKey`, a component no template defines by its name.
  controls: ReadonlyMap<string, ReadonlyMap<string, readonly string[]>>

  // The tags of the components each state scope builds, named or not, keyed as `controls`.
  tags: ReadonlyMap<string, readonly string[]>

  // Every template's state, typed, by template name and by inline override template (`joinStateScopeKey`).
  scopes: ReadonlyMap<string, readonly IStateSlot[]>

  // A path's type as a state scope reads it - its own state's or a control's property.
  typeStatePath(key: string, statePath: string): ITypedStatePath | undefined
}
