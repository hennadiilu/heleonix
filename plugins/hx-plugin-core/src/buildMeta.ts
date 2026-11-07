import { META_SCHEMA_VERSION } from "@heleonix/hx-language"
import type {
  IComponentMetaEntry,
  IDimension,
  IDocsEntry,
  IMetaDocument,
  IQualifierDefinition,
  IConverterActionMetaEntry,
  IThemeMetaEntry,
} from "@heleonix/hx-language"

export function buildMeta(
  input: {
    docs?: readonly IDocsEntry[]
    components?: readonly IComponentMetaEntry[]
    converters?: readonly IConverterActionMetaEntry[]
    actions?: readonly IConverterActionMetaEntry[]
    themes?: readonly IThemeMetaEntry[]
    qualifiers?: readonly IQualifierDefinition[]
  },
  info?: { package?: string; version?: string },
): IMetaDocument {
  const result: IMetaDocument = { schemaVersion: META_SCHEMA_VERSION }

  if (info?.package) {
    result.package = info.package
  }

  if (info?.version) {
    result.version = info.version
  }

  if (input.docs && input.docs.length > 0) {
    result.docs = [...input.docs].sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name))
  }

  if (input.components && input.components.length > 0) {
    result.components = [...input.components].sort((a, b) => a.name.localeCompare(b.name))
  }

  if (input.converters && input.converters.length > 0) {
    result.converters = [...input.converters].sort((a, b) => a.name.localeCompare(b.name))
  }

  if (input.actions && input.actions.length > 0) {
    result.actions = [...input.actions].sort((a, b) => a.name.localeCompare(b.name))
  }

  if (input.themes && input.themes.length > 0) {
    result.themes = [...input.themes]
      .sort((a, b) => a.name.localeCompare(b.name) || compareDimensions(a.dimension, b.dimension))
      .map((theme) => ({ ...theme, tokens: sortRecord(theme.tokens) }))
  }

  if (input.qualifiers && input.qualifiers.length > 0) {
    result.qualifiers = [...input.qualifiers].sort((a, b) => a.name.localeCompare(b.name))
  }

  return result
}

// Less specific first, so a theme reads in the order its files merge.
function compareDimensions(left: IDimension, right: IDimension): number {
  const a = JSON.stringify(left)
  const b = JSON.stringify(right)

  return Object.keys(left).length - Object.keys(right).length || (a < b ? -1 : a > b ? 1 : 0)
}

function sortRecord(record: Readonly<Record<string, string>>): Record<string, string> {
  const sorted: Record<string, string> = {}

  for (const key of Object.keys(record).sort()) {
    sorted[key] = record[key]
  }

  return sorted
}
