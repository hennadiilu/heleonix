import { Diagnostic, DiagnosticSeverity } from "vscode-languageserver"
import { TextDocument } from "vscode-languageserver-textdocument"
import { FlatObjectIssueKind, parseJsonc } from "@heleonix/hx-compiler-core"
import { DefinitionIndex } from "../../index/DefinitionIndex"
import { makeDiagnostic } from "../../lsp/makeDiagnostic"
import { diagnoseDataEnvelope } from "../jsonc/diagnoseDataEnvelope"
import { diagnoseUnusedEntries } from "../jsonc/diagnoseUnusedEntries"
import { DICTIONARY_MESSAGES } from "./dictionaryMessages"

/**
 * A dictionary's shape as the document stands, and the entries nothing reads - what its values reference and read is
 * the analyzer's to report.
 */
export function diagnoseDictionary(
  doc: TextDocument,
  index: DefinitionIndex,
  unusedSeverity: DiagnosticSeverity | undefined,
): Diagnostic[] {
  const envelope = diagnoseDataEnvelope(doc)
  const diagnostics = envelope.diagnostics

  if (envelope.parseOk && envelope.body !== undefined) {
    const { issues, entries } = parseJsonc(envelope.body)

    for (const issue of issues) {
      diagnostics.push(
        makeDiagnostic(
          doc,
          envelope.bodyStart + issue.start,
          envelope.bodyStart + issue.end,
          formatFlatMessage(issue.kind),
          DiagnosticSeverity.Error,
        ),
      )
    }

    diagnoseUnusedEntries(doc, "dictionary", entries, envelope.bodyStart, index, unusedSeverity, diagnostics)
  }

  return diagnostics
}

function formatFlatMessage(kind: FlatObjectIssueKind): string {
  if (kind === "notObject") {
    return DICTIONARY_MESSAGES.notObject
  }

  if (kind === "nested") {
    return DICTIONARY_MESSAGES.nested
  }

  return DICTIONARY_MESSAGES.nonString
}
