import type { IStyleDeclarations } from "./IStyleDeclarations"
import { mapTimelineNames } from "./mapTimelineNames"

// The words of the properties naming timelines, which include their names.
export function collectTimelineNames(declarations: Readonly<IStyleDeclarations>): string[] {
  const words: string[] = []

  mapTimelineNames(declarations, (word) => {
    words.push(word)

    return word
  })

  return words
}
