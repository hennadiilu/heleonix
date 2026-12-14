import type { IComponentMetaEntry } from "./IComponentMetaEntry"
import type { IConverterActionMetaEntry } from "./IConverterActionMetaEntry"
import type { IDocsEntry } from "../docs/IDocsEntry"
import type { IQualifierDefinition } from "../qualifiers/IQualifierDefinition"
import type { IThemeMetaEntry } from "./IThemeMetaEntry"
import type { IMemberType } from "../members/IMemberType"

export interface IMetaDocument {
  schemaVersion: number

  package?: string

  version?: string

  docs?: IDocsEntry[]

  components?: IComponentMetaEntry[]

  // Raised by every component of the document besides its own `events` - the
  // global event handlers every native element shares.
  events?: IMemberType[]

  converters?: IConverterActionMetaEntry[]

  actions?: IConverterActionMetaEntry[]

  themes?: IThemeMetaEntry[]

  qualifiers?: IQualifierDefinition[]
}
