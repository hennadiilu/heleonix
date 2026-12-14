import {
  META_SCHEMA_VERSION,
  collectComponentParts,
  collectControlNames,
  type IComponentDefinition,
  type IMetaDocument,
} from "@heleonix/hx-language"

/**
 * The components compiled definitions deliver that no manifest of theirs describes, as a manifest describes them -
 * their controls and what they build - so the analyzer knows every component a definition source provides.
 */
export function describeCompiledComponents(
  components: readonly IComponentDefinition[],
  metas: readonly IMetaDocument[],
): IMetaDocument[] {
  const described = new Set(metas.flatMap((meta) => (meta.components ?? []).map((entry) => entry.name)))
  const entries = components
    .filter((component) => component.tag && !described.has(component.tag))
    .map((component) => {
      const children = component.children ?? []
      const controls = collectControlNames(children)

      return {
        name: component.tag,
        dimension: component.dimension,
        ...(controls.length > 0 ? { controls } : {}),
        parts: collectComponentParts(children),
      }
    })

  return entries.length > 0 ? [{ schemaVersion: META_SCHEMA_VERSION, components: entries }] : []
}
