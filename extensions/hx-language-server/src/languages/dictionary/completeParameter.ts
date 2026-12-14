import { splitFrontmatter, parseJsonc, IJsoncEntry } from "@heleonix/hx-compiler-core"
import {
  COMPONENT_PROPERTY_SEPARATOR,
  DICTIONARY_REF_PREFIX,
  CONFIG_REF_PREFIX,
  IDENTIFIER_PART,
  OPEN,
  CLOSE,
} from "@heleonix/hx-language"
import { CompletionItem, CompletionItemKind, Position } from "vscode-languageserver"
import { TextDocument } from "vscode-languageserver-textdocument"
import type { ILanguageContext } from "../ILanguageContext"
import { collectStateProperties } from "../component/collectStateProperties"
import { indexByName } from "../component/componentInfoLookup"
import { createCompletionItem } from "../../lsp/createCompletionItem"
import { createReplaceRange } from "../../lsp/createReplaceRange"
import { extractDefinitionName } from "../jsonc/extractDefinitionName"

const WORD_TAIL = new RegExp(`${IDENTIFIER_PART}*$`)

export function completeParameter(
  doc: TextDocument,
  position: Position,
  context: ILanguageContext,
): CompletionItem[] | undefined {
  const offset = doc.offsetAt(position)
  const text = doc.getText()

  let body: string

  try {
    body = splitFrontmatter(text).body
  } catch {
    return undefined
  }

  const bodyStart = text.length - body.length
  const entry = findEntryAt(parseJsoncEntries(body), offset - bodyStart)

  if (!entry) {
    return undefined
  }

  const before = text.slice(0, offset)
  const open = before.lastIndexOf(OPEN)

  // Inside an open `{...}` of the value, and not a `@`/`#` reference.
  if (open < bodyStart + entry.valueStart || before.indexOf(CLOSE, open) >= 0) {
    return undefined
  }

  const typed = before.slice(open + 1)
  const lead = typed.charAt(0)

  if (lead === DICTIONARY_REF_PREFIX || lead === CONFIG_REF_PREFIX) {
    return undefined
  }

  const referrers = context.index.getEntryReferrers("dictionary", extractDefinitionName(doc.uri), entry.key)
  const registry = indexByName(context.components)
  const tail = WORD_TAIL.exec(before)?.[0] ?? ""
  const range = createReplaceRange(doc, offset, tail.length)
  const colon = typed.indexOf(COMPONENT_PROPERTY_SEPARATOR)

  if (colon >= 0) {
    const control = typed.slice(0, colon).trim()
    const properties = new Set<string>()

    for (const component of referrers) {
      for (const tag of context.controls.get(component)?.get(control) ?? []) {
        for (const property of collectStateProperties(tag, context.scopes, registry)) {
          properties.add(property)
        }
      }
    }

    return [...properties].sort().map((name) => createCompletionItem(name, CompletionItemKind.Field, range))
  }

  const properties = new Set<string>()
  const controls = new Set<string>()

  for (const component of referrers) {
    for (const property of collectStateProperties(component, context.scopes, registry)) {
      properties.add(property)
    }

    for (const control of context.controls.get(component)?.keys() ?? []) {
      controls.add(control)
    }
  }

  return [
    ...[...properties].sort().map((name) => createCompletionItem(name, CompletionItemKind.Field, range)),
    ...[...controls].sort().map((name) => createCompletionItem(name, CompletionItemKind.Variable, range)),
  ]
}

function parseJsoncEntries(body: string): IJsoncEntry[] {
  try {
    return parseJsonc(body).entries
  } catch {
    return []
  }
}

function findEntryAt(entries: readonly IJsoncEntry[], offset: number): IJsoncEntry | undefined {
  return entries.find((entry) => offset >= entry.valueStart && offset <= entry.valueEnd)
}
