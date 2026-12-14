import { formatTypeFact } from "@heleonix/hx-analyzer"
import type { ITypedStatePath } from "@heleonix/hx-analyzer"
import {
  COMPONENT_PROPERTY_SEPARATOR,
  CONVERTER_PIPE,
  PROPERTY_NAME_SEGMENT_SEPARATOR,
  PROPERTY_PATH_PATTERN,
  isBindingExpression,
  parseBindingExpression,
} from "@heleonix/hx-language"
import { Hover } from "vscode-languageserver"
import { TextDocument } from "vscode-languageserver-textdocument"
import { createMarkdownHover } from "../../lsp/createMarkdownHover"

const PROPERTY_PATH = new RegExp(`^${PROPERTY_PATH_PATTERN}$`)

/**
 * The type of the state a path reads, up to the segment under the cursor, with its docs and where its state's type
 * comes from: in a `{...}` expression, its source; in static text a contract declares as a path, the text itself. A
 * control's property (`card:title`) is typed from its property on; the names of controls before it are not.
 */
export function hoverStatePath(
  doc: TextDocument,
  offset: number,
  raw: string,
  start: number,
  isExpression: boolean,
  typePath: (statePath: string) => ITypedStatePath | undefined,
): Hover | null {
  const located = isExpression ? locateSource(raw) : { text: raw.trim(), at: raw.length - raw.trimStart().length }

  if (!located || !PROPERTY_PATH.test(located.text)) {
    return null
  }

  const colon = located.text.indexOf(COMPONENT_PROPERTY_SEPARATOR)
  const control = colon >= 0 ? located.text.slice(0, colon + 1) : ""
  const segments = located.text.slice(control.length).split(PROPERTY_NAME_SEGMENT_SEPARATOR)
  let segmentStart = start + located.at + control.length

  for (let i = 0; i < segments.length; i++) {
    const segmentEnd = segmentStart + segments[i].length

    if (offset >= segmentStart && offset <= segmentEnd) {
      const statePath = `${control}${segments.slice(0, i + 1).join(PROPERTY_NAME_SEGMENT_SEPARATOR)}`
      const typed = typePath(statePath)

      if (!typed) {
        return null
      }

      const parts = [`**\`${statePath}: ${formatTypeFact(typed.type)}\`**`]

      if (typed.docs) {
        parts.push(typed.docs)
      }

      if (typed.origins.length > 0) {
        parts.push(typed.origins.map((origin) => `- ${origin}`).join("\n"))
      }

      return createMarkdownHover(doc, segmentStart, segmentEnd, parts.join("\n\n"))
    }

    segmentStart = segmentEnd + 1
  }

  return null
}

function locateSource(raw: string): { text: string; at: number } | undefined {
  if (!isBindingExpression(raw.trim()) || parseBindingExpression(raw.trim()).type !== "state") {
    return undefined
  }

  const open = raw.indexOf("{")
  const inner = raw.slice(open + 1)
  const pipe = inner.indexOf(CONVERTER_PIPE)
  const close = inner.lastIndexOf("}")
  const source = inner.slice(0, pipe >= 0 ? pipe : close >= 0 ? close : inner.length)

  return { text: source.trim(), at: open + 1 + (source.length - source.trimStart().length) }
}
