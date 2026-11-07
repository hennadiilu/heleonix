import type { IComponentMetaEntry } from "./IComponentMetaEntry"
import type { IConverterActionMetaEntry } from "./IConverterActionMetaEntry"
import type { IDocsEntry } from "../docs/IDocsEntry"
import type { IQualifierDefinition } from "../qualifiers/IQualifierDefinition"
import type { IThemeMetaEntry } from "./IThemeMetaEntry"

export interface IMetaDocument {
  schemaVersion: number

  package?: string

  version?: string

  docs?: IDocsEntry[]

  components?: IComponentMetaEntry[]

  converters?: IConverterActionMetaEntry[]

  actions?: IConverterActionMetaEntry[]

  themes?: IThemeMetaEntry[]

  qualifiers?: IQualifierDefinition[]
}
