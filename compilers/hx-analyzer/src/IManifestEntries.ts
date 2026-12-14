import type {
  IComponentMetaEntry,
  IConverterActionMetaEntry,
  IDocsEntry,
  IQualifierDefinition,
  IThemeMetaEntry,
} from "@heleonix/hx-language"

/** What a package's own sources and classes declare, as its manifest (`hx.meta.json`) lists it. */
export interface IManifestEntries {
  docs: IDocsEntry[]

  components: IComponentMetaEntry[]

  converters: IConverterActionMetaEntry[]

  actions: IConverterActionMetaEntry[]

  themes: IThemeMetaEntry[]

  qualifiers: IQualifierDefinition[]
}
