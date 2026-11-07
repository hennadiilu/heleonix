import {
  COMPONENT_PROPERTY_SEPARATOR,
  CONFIG_REF_PREFIX,
  DICTIONARY_REF_PREFIX,
  EXT_DICTIONARY,
  Kind,
  PROPERTY_NAME_SEGMENT_SEPARATOR,
} from "@heleonix/hx-language"
import { CompletionItem, Diagnostic, Hover, Position } from "vscode-languageserver"
import { TextDocument } from "vscode-languageserver-textdocument"
import { ILanguageContext } from "../ILanguageContext"
import { ILanguageService } from "../ILanguageService"
import { completeEntryReference } from "../../references/completeEntryReference"
import { completeEntryKey } from "../jsonc/completeEntryKey"
import { hoverEntryKey } from "../jsonc/hoverEntryKey"
import { completeFrontmatter } from "../jsonc/completeFrontmatter"
import { diagnoseDictionary } from "./dictionaryDiagnostics"
import { completeParameter } from "./completeParameter"

export class DictionaryLanguageService implements ILanguageService {
  public readonly kind: Kind = "dictionary"

  public readonly extension = EXT_DICTIONARY

  public readonly completionTriggerCharacters: readonly string[] = [
    DICTIONARY_REF_PREFIX,
    CONFIG_REF_PREFIX,
    PROPERTY_NAME_SEGMENT_SEPARATOR,
    COMPONENT_PROPERTY_SEPARATOR,
  ]

  public diagnose(doc: TextDocument, context: ILanguageContext): Diagnostic[] {
    return diagnoseDictionary(doc, context.index, context.unknownReferenceSeverity, context.unusedEntrySeverity)
  }

  public complete(doc: TextDocument, position: Position, context: ILanguageContext): CompletionItem[] {
    const offset = doc.offsetAt(position)
    const text = doc.getText()
    const before = text.slice(0, offset)
    const line = before.slice(before.lastIndexOf("\n") + 1)

    return (
      completeFrontmatter(doc, offset, text, line) ??
      completeEntryReference(doc, offset, line, context.index) ??
      completeParameter(doc, position, context.index) ??
      completeEntryKey(doc, position, "dictionary", context.index) ??
      []
    )
  }

  public hover(doc: TextDocument, position: Position, context: ILanguageContext): Hover | null {
    return hoverEntryKey(doc, position, "dictionary", context.index)
  }
}
