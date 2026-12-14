import type { ITypeFact } from "@heleonix/hx-language"

const MAX_LISTED = 5

/** A type fact as TypeScript would spell it, shortened: `{ id: number; name: string }[]`, `'a' | 'b'`, `T`. */
export function formatTypeFact(fact: ITypeFact, depth = 0): string {
  if (fact.parameter !== undefined) {
    return fact.parameter
  }

  switch (fact.kind) {
    case "enum":
      return formatList(
        (fact.enumValues ?? []).map((value) => `'${value}'`),
        " | ",
      )
    case "array": {
      const element = fact.element ? formatTypeFact(fact.element, depth + 1) : "unknown"

      return element.includes(" | ") ? `(${element})[]` : `${element}[]`
    }
    case "object": {
      if (!fact.members || depth > 1) {
        return "object"
      }

      const members = fact.members.map(
        (member) => `${member.name}${member.optional ? "?" : ""}: ${formatTypeFact(member, depth + 1)}`,
      )

      return members.length === 0 ? "{}" : `{ ${formatList(members, "; ")} }`
    }
    default:
      return fact.kind
  }
}

function formatList(items: readonly string[], separator: string): string {
  return items.length > MAX_LISTED
    ? `${items.slice(0, MAX_LISTED).join(separator)}${separator}…`
    : items.join(separator)
}
