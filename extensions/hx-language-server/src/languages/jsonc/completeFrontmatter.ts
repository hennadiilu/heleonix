import {
  FRONTMATTER_FENCE,
  FRONTMATTER_KEYS,
  FRONTMATTER_OPEN_PATTERN,
  USAGE_KEY,
  USAGE_VALUES,
} from "@heleonix/hx-language"
import { CompletionItem, CompletionItemKind } from "vscode-languageserver"
import { TextDocument } from "vscode-languageserver-textdocument"
import { createCompletionItem } from "../../lsp/createCompletionItem"
import { createReplaceRange } from "../../lsp/createReplaceRange"

const FRONTMATTER_OPEN = new RegExp(FRONTMATTER_OPEN_PATTERN)
const FRONTMATTER_CLOSE = new RegExp(`^[ \\t]*${FRONTMATTER_FENCE}[ \\t]*$`, "m")
const FRONTMATTER_KEY = /([A-Za-z_][\w-]*)?$/
const FRONTMATTER_ENTRY = /^[ \t]*([A-Za-z_][\w-]*)[ \t]*:[ \t]*(\S*)$/

export function completeFrontmatter(
  doc: TextDocument,
  offset: number,
  text: string,
  line: string,
): CompletionItem[] | undefined {
  if (!isInFrontmatter(text, offset)) {
    return undefined
  }

  const entry = FRONTMATTER_ENTRY.exec(line)

  if (entry) {
    if (entry[1] === USAGE_KEY) {
      const range = createReplaceRange(doc, offset, entry[2].length)
      return USAGE_VALUES.map((value) => createCompletionItem(value, CompletionItemKind.EnumMember, range))
    }

    return []
  }

  const typed = FRONTMATTER_KEY.exec(line)?.[1] ?? ""
  const range = createReplaceRange(doc, offset, typed.length)

  return FRONTMATTER_KEYS.map((key) => createCompletionItem(key, CompletionItemKind.Property, range))
}

function isInFrontmatter(text: string, offset: number): boolean {
  const open = FRONTMATTER_OPEN.exec(text)

  if (!open || offset < open[0].length) {
    return false
  }

  const rest = text.slice(open[0].length)
  const close = FRONTMATTER_CLOSE.exec(rest)

  return !close || offset < open[0].length + close.index
}
