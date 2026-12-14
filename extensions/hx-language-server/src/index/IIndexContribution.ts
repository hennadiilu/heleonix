import { IDocs, ReferenceType } from "@heleonix/hx-language"
import { IFileOccurrences } from "./occurrences/IFileOccurrences"

export interface IIndexContribution {
  references: Record<ReferenceType, Record<string, string[]>>

  entryReferrers: Record<ReferenceType, Record<string, string[]>>

  namedControls: Record<string, string[]>

  entryDocs: Record<ReferenceType, Record<string, IDocs>>

  occurrences?: IFileOccurrences
}
