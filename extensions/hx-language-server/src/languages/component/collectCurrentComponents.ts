import { IDENTIFIER_PATTERN } from "@heleonix/hx-language"
import { TextDocument } from "vscode-languageserver-textdocument"
import { extractDefinitionName } from "../jsonc/extractDefinitionName"

// Inline component name declared by a leading comment, e.g. `<!--CustomAddButton-->`.
// Mirrors the pattern used while indexing in WorkspaceDefinitionSource.
const COMPONENT_COMMENT = new RegExp(`<!--\\s*(${IDENTIFIER_PATTERN}(?:\\.${IDENTIFIER_PATTERN})*)`, "g")

export function collectCurrentComponents(doc: TextDocument): string[] {
  const names = [extractDefinitionName(doc.uri)]
  const text = doc.getText()

  COMPONENT_COMMENT.lastIndex = 0
  let match: RegExpExecArray | null

  while ((match = COMPONENT_COMMENT.exec(text)) !== null) {
    if (!names.includes(match[1])) {
      names.push(match[1])
    }
  }

  return names
}
