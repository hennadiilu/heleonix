import {
  COMPONENT_NAME_SEGMENT_SEPARATOR,
  NAME_ATTRIBUTE,
  getOverrideTarget,
  isBindingExpression,
  parseBindingExpression,
  parseSoleExpression,
} from "@heleonix/hx-language"
import { IXmlAttribute, IXmlScan } from "@heleonix/hx-compiler-core"
import type { IComponentInfo } from "@heleonix/hx-analyzer"
import { Hover, Position } from "vscode-languageserver"
import { TextDocument } from "vscode-languageserver-textdocument"
import type { ILanguageContext } from "../ILanguageContext"
import { createMarkdownHover } from "../../lsp/createMarkdownHover"
import { renderDocs } from "../../lsp/renderDocs"
import { indexByName, getComponentDocs, findMember, getMemberSummary, formatMemberType } from "./componentInfoLookup"
import { extractHeadSegment } from "../../references/extractHeadSegment"
import { splitComponentPrefix } from "../../references/splitComponentPrefix"
import { hoverEntryReference } from "../../references/hoverEntryReference"
import { findStateScopeKey } from "./findStateScopeKey"
import { hoverStatePath } from "./hoverStatePath"
import { resolveControlTags } from "./resolveControlTags"

export function hoverComponent(
  doc: TextDocument,
  position: Position,
  scan: IXmlScan,
  context: ILanguageContext,
): Hover | null {
  const offset = doc.offsetAt(position)
  const index = context.index
  const registry = indexByName(context.components)
  const typePath = (statePath: string): ReturnType<ILanguageContext["typeStatePath"]> =>
    context.typeStatePath(findStateScopeKey(doc, scan, offset), statePath)

  for (const tag of scan.tags) {
    if (offset >= tag.nameStart && offset <= tag.nameEnd) {
      const docs = getComponentDocs(registry.get(tag.name))
      return docs ? createMarkdownHover(doc, tag.nameStart, tag.nameEnd, renderDocs(`<${tag.name}>`, docs)) : null
    }

    if (tag.closing) {
      continue
    }

    for (const attr of tag.attrs) {
      const isOverride =
        Boolean(attr.name) && attr.name !== NAME_ATTRIBUTE && getOverrideTarget(attr.name) !== undefined

      if (attr.name && attr.name !== NAME_ATTRIBUTE && offset >= attr.nameStart && offset <= attr.nameEnd) {
        // The `Component` keyword itself carries no docs; only its value does.
        return isOverride ? null : hoverAttribute(doc, tag.name, attr, context, registry)
      }

      if (
        attr.name !== NAME_ATTRIBUTE &&
        attr.value !== undefined &&
        attr.valueStart !== undefined &&
        offset >= attr.valueStart &&
        offset <= (attr.valueEnd ?? attr.valueStart)
      ) {
        const end = attr.valueEnd ?? attr.valueStart

        if (isOverride) {
          return hoverOverrideValue(doc, attr.kind === "expression", attr.value, attr.valueStart, end, index, registry)
        }

        if (attr.kind === "expression") {
          return (
            hoverEntryReference(doc, attr.value, attr.valueStart, end, index) ??
            hoverStatePath(doc, offset, attr.value, attr.valueStart, true, typePath)
          )
        }

        // Quoted text is a static string, unless its contract declares it a path of the template's state.
        const role = findMember(registry, tag.name, attr.name)?.role

        return role === "statePath" || role === "stateTarget" || role === "statePattern"
          ? hoverStatePath(doc, offset, attr.value, attr.valueStart, false, typePath)
          : null
      }
    }
  }

  for (const text of scan.texts) {
    if (offset >= text.start && offset <= text.end) {
      const expression = parseSoleExpression(text.value)

      return expression
        ? (hoverEntryReference(
            doc,
            expression.text.trim(),
            text.start + expression.start,
            text.start + expression.end,
            index,
          ) ?? hoverStatePath(doc, offset, expression.text, text.start + expression.start, true, typePath))
        : null
    }
  }

  return null
}

function hoverAttribute(
  doc: TextDocument,
  tagName: string,
  attr: IXmlAttribute,
  context: ILanguageContext,
  registry: ReadonlyMap<string, IComponentInfo>,
): Hover | null {
  const { prefix, path } = splitComponentPrefix(attr.name)
  const head = extractHeadSegment(path)

  if (!head) {
    return null
  }

  const segments = prefix ? prefix.split(COMPONENT_NAME_SEGMENT_SEPARATOR).filter(Boolean) : []

  for (const target of resolveControlTags(context.controls, [tagName], segments)) {
    const member = findMember(registry, target, path) ?? findMember(registry, target, head)

    if (member) {
      const summary = getMemberSummary(member)
      const signature = `**\`${member.name}${member.optional ? "?" : ""}: ${formatMemberType(member)}\`**`

      return createMarkdownHover(doc, attr.nameStart, attr.nameEnd, summary ? `${signature}\n\n${summary}` : signature)
    }
  }

  return null
}

function hoverOverrideValue(
  doc: TextDocument,
  isExpression: boolean,
  raw: string,
  start: number,
  end: number,
  index: ILanguageContext["index"],
  registry: ReadonlyMap<string, IComponentInfo>,
): Hover | null {
  const value = raw.trim()

  if (!value) {
    return null
  }

  // Quoted text names the replacement component directly.
  if (!isExpression) {
    return hoverComponentName(doc, value, start, end, registry)
  }

  if (!isBindingExpression(value)) {
    return null
  }

  const expression = parseBindingExpression(value)

  if (expression.type === "dictionary" || expression.type === "config") {
    return hoverEntryReference(doc, raw, start, end, index)
  }

  return hoverComponentName(doc, expression.value, start, end, registry)
}

function hoverComponentName(
  doc: TextDocument,
  name: string,
  start: number,
  end: number,
  registry: ReadonlyMap<string, IComponentInfo>,
): Hover | null {
  const docs = getComponentDocs(registry.get(name))

  return docs ? createMarkdownHover(doc, start, end, renderDocs(`<${name}>`, docs)) : null
}
