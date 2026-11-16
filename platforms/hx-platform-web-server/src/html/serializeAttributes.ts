import type { ServerNode } from "../ServerNode"

// eslint-disable-next-line no-control-regex
const ATTRIBUTE_NAME = /^[^\s"'<>/=\u0000-\u001f\u007f-\u009f]+$/

// Values reach the markup from state, dictionaries and configs (and text
// variables always carry quotes), so every attribute value is escaped, and a
// name that could not stand in markup is left out rather than break the tag.
export function serializeAttributes(node: ServerNode): string {
  const parts: string[] = []

  if (node.classes.size > 0) {
    parts.push(`class="${escapeAttribute([...node.classes].join(" "))}"`)
  }

  if (node.styles.size > 0) {
    const declarations = [...node.styles].map(([property, value]) => `${property}: ${value}`).join("; ")

    parts.push(`style="${escapeAttribute(declarations)}"`)
  }

  for (const [name, value] of node.attributes) {
    if (ATTRIBUTE_NAME.test(name)) {
      parts.push(`${name}="${escapeAttribute(value)}"`)
    }
  }

  return parts.join(" ")
}

function escapeAttribute(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
}
