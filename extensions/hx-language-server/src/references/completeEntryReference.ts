import { CompletionItem, CompletionItemKind } from "vscode-languageserver"
import { TextDocument } from "vscode-languageserver-textdocument"
import {
  IDENTIFIER_PATTERN,
  REFERENCE_PREFIXES,
  REFERENCE_SEPARATORS,
  REFERENCE_TYPES,
  ReferenceType,
} from "@heleonix/hx-language"
import { DefinitionIndex } from "../index/DefinitionIndex"
import { createCompletionItem } from "../lsp/createCompletionItem"
import { createReplaceRange } from "../lsp/createReplaceRange"
import { REFERENCE_ITEM_KINDS } from "./referenceItemKinds"

// A possibly-partial qualified name under the cursor: `Name`, `Name.`, or
// `Name.entry`. The trailing `\.?` tolerates the in-progress dot that switches
// completion from names to entries.
const REF_NAME = `${IDENTIFIER_PATTERN}(?:\\.${IDENTIFIER_PATTERN})*\\.?`
const REF_PATTERNS: ReadonlyMap<ReferenceType, RegExp> = new Map(
  REFERENCE_TYPES.map((kind) => [kind, new RegExp(`${REFERENCE_PREFIXES[kind]}(${REF_NAME})?$`)]),
)

export function completeEntryReference(
  doc: TextDocument,
  offset: number,
  line: string,
  index: DefinitionIndex,
): CompletionItem[] | undefined {
  for (const kind of REFERENCE_TYPES) {
    const match = REF_PATTERNS.get(kind)?.exec(line)

    if (match) {
      return buildReferenceItems(
        doc,
        offset,
        match[1] ?? "",
        REFERENCE_SEPARATORS[kind],
        REFERENCE_ITEM_KINDS[kind],
        index.getNames(kind),
        (name) => index.getEntries(kind, name),
        (name, entry) => index.getEntryDocs(kind, name, entry)?.summary,
      )
    }
  }

  return undefined
}

function buildReferenceItems(
  doc: TextDocument,
  offset: number,
  typed: string,
  separator: string,
  itemKind: CompletionItemKind,
  names: readonly string[],
  entriesOf: (name: string) => readonly string[],
  docsOf: (name: string, entry: string) => string | undefined,
): CompletionItem[] {
  const split = typed.lastIndexOf(separator)

  if (split >= 0) {
    const name = typed.slice(0, split)
    const range = createReplaceRange(doc, offset, typed.length - split - 1)
    return entriesOf(name).map((entry) => createCompletionItem(entry, itemKind, range, docsOf(name, entry)))
  }

  const range = createReplaceRange(doc, offset, typed.length)
  return names.map((name) => createCompletionItem(name, itemKind, range))
}
