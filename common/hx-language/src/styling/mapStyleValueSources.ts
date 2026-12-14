import { CLOSE } from "../interpolation/CLOSE"
import { OPEN } from "../interpolation/OPEN"
import { parseStyleValue } from "./parseStyleValue"
import type { StyleStringPart } from "./StyleStringPart"

// Each binding source becomes what `map` returns for it, told whether the source
// sits inside a quoted string; the rest of the value is kept as written.
export function mapStyleValueSources(value: string, map: (source: string, text: boolean) => string): string {
  if (!value.includes(OPEN)) {
    return value
  }

  const print = (part: StyleStringPart, text: boolean): string =>
    part.kind === "raw" ? part.text : `${OPEN}${map(part.source, text)}${CLOSE}`

  return parseStyleValue(value)
    .map((token) =>
      token.kind === "string"
        ? `${token.quote}${token.parts.map((part) => print(part, true)).join("")}${token.quote}`
        : print(token, false),
    )
    .join("")
}
