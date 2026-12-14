import { findOnTopLevel } from "./findOnTopLevel"

export function splitOnTopLevel(input: string, separator: string): string[] {
  const parts: string[] = []
  let start = 0

  for (let at = findOnTopLevel(input, separator); at >= 0; at = findOnTopLevel(input, separator, start)) {
    parts.push(input.slice(start, at))
    start = at + separator.length
  }

  parts.push(input.slice(start))

  return parts
}
