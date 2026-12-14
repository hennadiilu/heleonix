import type { ServerNode } from "../ServerNode"
import { serializeAttributes } from "./serializeAttributes"

const VOID_ELEMENTS: ReadonlySet<string> = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "source",
  "track",
  "wbr",
])

// Their text is not markup, so it is not escaped - only kept from closing the
// element early.
const RAW_TEXT_ELEMENTS: ReadonlySet<string> = new Set(["script", "style"])

export function serializeContent(node: ServerNode): string {
  let html = ""

  for (const child of node.children) {
    if (typeof child !== "string") {
      html += serializeElement(child)
    } else if (RAW_TEXT_ELEMENTS.has(node.tag)) {
      html += child.replace(/<\//g, "<\\/")
    } else {
      html += child.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    }
  }

  if (node.rules !== undefined) {
    html += node.rules.join("\n").replace(/<\//g, "<\\/")
  }

  return html
}

function serializeElement(node: ServerNode): string {
  const attributes = serializeAttributes(node)
  const open = `<${node.tag}${attributes ? ` ${attributes}` : ""}>`

  return VOID_ELEMENTS.has(node.tag) ? open : `${open}${serializeContent(node)}</${node.tag}>`
}
