import type { IThemeDefinition } from "@heleonix/hx-language"
import { createStyleId } from "../styling/createStyleId"

// A counter style may extend or fall back to another, so each one is named by
// the theme's counter styles as a whole: two applications' same-named styles on
// one page stay apart whenever their sets differ.
export function createCounterStyleIds(
  counterStyles: IThemeDefinition["counterStyles"] = {},
): ReadonlyMap<string, string> {
  const set = JSON.stringify(counterStyles)

  return new Map(Object.keys(counterStyles).map((name) => [name, createStyleId(`counter-style ${name} ${set}`, name)]))
}
