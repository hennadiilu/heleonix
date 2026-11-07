import {
  COMPONENT_PROPERTY_SEPARATOR,
  CONFIG_REF_PREFIX,
  DICTIONARY_REF_PREFIX,
  EXT_CONFIG,
  Kind,
  PROPERTY_NAME_SEGMENT_SEPARATOR,
} from "@heleonix/hx-language"
import { parseJsonc } from "@heleonix/hx-compiler-core"
import { CompletionItem, Diagnostic, Hover, Position } from "vscode-languageserver"
import { TextDocument } from "vscode-languageserver-textdocument"
import { ILanguageContext } from "../ILanguageContext"
import { ILanguageService } from "../ILanguageService"
import { completeEntryReference } from "../../references/completeEntryReference"
import { diagnoseDataEnvelope } from "../jsonc/diagnoseDataEnvelope"
import { diagnoseUnusedEntries } from "../jsonc/diagnoseUnusedEntries"
import { completeEntryKey } from "../jsonc/completeEntryKey"
import { hoverEntryKey } from "../jsonc/hoverEntryKey"
import { completeFrontmatter } from "../jsonc/completeFrontmatter"

export class ConfigLanguageService implements ILanguageService {
  public readonly kind: Kind = "config"

  public readonly extension = EXT_CONFIG

  public readonly completionTriggerCharacters: readonly string[] = [
    DICTIONARY_REF_PREFIX,
    CONFIG_REF_PREFIX,
    PROPERTY_NAME_SEGMENT_SEPARATOR,
    COMPONENT_PROPERTY_SEPARATOR,
  ]

  public diagnose(doc: TextDocument, context: ILanguageContext): Diagnostic[] {
    const envelope = diagnoseDataEnvelope(doc)

    if (envelope.parseOk && envelope.body !== undefined) {
      const { entries } = parseJsonc(envelope.body)

      diagnoseUnusedEntries(
        doc,
        "config",
        entries,
        envelope.bodyStart,
        context.index,
        context.unusedEntrySeverity,
        envelope.diagnostics,
      )
    }

    return envelope.diagnostics
  }

  public complete(doc: TextDocument, position: Position, context: ILanguageContext): CompletionItem[] {
    const offset = doc.offsetAt(position)
    const text = doc.getText()
    const before = text.slice(0, offset)
    const line = before.slice(before.lastIndexOf("\n") + 1)

    return (
      completeFrontmatter(doc, offset, text, line) ??
      completeEntryReference(doc, offset, line, context.index) ??
      completeEntryKey(doc, position, "config", context.index) ??
      []
    )
  }

  public hover(doc: TextDocument, position: Position, context: ILanguageContext): Hover | null {
    return hoverEntryKey(doc, position, "config", context.index)
  }
}
