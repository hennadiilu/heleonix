import { parseJsonc, splitFrontmatter } from "@heleonix/hx-compiler-core"
import { REFERENCE_PREFIXES, REFERENCE_SEPARATORS, ReferenceType } from "@heleonix/hx-language"
import { Hover, Position } from "vscode-languageserver"
import { TextDocument } from "vscode-languageserver-textdocument"
import { DefinitionIndex } from "../../index/DefinitionIndex"
import { createMarkdownHover } from "../../lsp/createMarkdownHover"
import { renderDocs } from "../../lsp/renderDocs"
import { extractDefinitionName } from "./extractDefinitionName"

export function hoverEntryKey(
  doc: TextDocument,
  position: Position,
  kind: ReferenceType,
  index: DefinitionIndex,
): Hover | null {
  const text = doc.getText()

  let body: string

  try {
    body = splitFrontmatter(text).body
  } catch {
    return null
  }

  const bodyStart = text.length - body.length
  const rel = doc.offsetAt(position) - bodyStart

  let entries

  try {
    entries = parseJsonc(body).entries
  } catch {
    return null
  }

  const entry = entries.find((candidate) => rel >= candidate.keyStart && rel <= candidate.keyEnd)

  if (!entry) {
    return null
  }

  const name = extractDefinitionName(doc.uri)
  const docs = index.getEntryDocs(kind, name, entry.key)

  if (!docs) {
    return null
  }

  const title = `${REFERENCE_PREFIXES[kind]}${name}${REFERENCE_SEPARATORS[kind]}${entry.key}`

  return createMarkdownHover(doc, bodyStart + entry.keyStart, bodyStart + entry.keyEnd, renderDocs(title, docs))
}
