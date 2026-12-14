import type { IStyleDeclarations } from "./IStyleDeclarations"
import { TIMELINE_PROPERTIES } from "./TIMELINE_PROPERTIES"

const WORD = /[^\s,]+/g

// Every word of a property naming timelines goes through `map`: the names, and
// the shorthand's durations and keywords, which a map of names leaves as they are.
export function mapTimelineNames(
  declarations: Readonly<IStyleDeclarations>,
  map: (word: string) => string,
): IStyleDeclarations {
  const mapped: IStyleDeclarations = new Array<string>(declarations.length)

  for (let i = 0; i < declarations.length; i += 2) {
    const property = declarations[i]
    const value = declarations[i + 1]

    mapped[i] = property
    mapped[i + 1] = TIMELINE_PROPERTIES.has(property) ? value.replace(WORD, (word) => map(word)) : value
  }

  return mapped
}
