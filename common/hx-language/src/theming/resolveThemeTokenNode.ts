import type { IThemeTokenGroup } from "./IThemeTokenGroup"
import type { IThemeTokenNode } from "./IThemeTokenNode"
import { THEME_ENTRY_SEPARATOR } from "../names/THEME_ENTRY_SEPARATOR"

export function resolveThemeTokenNode(tokens: IThemeTokenGroup, path: string): IThemeTokenNode | undefined {
  let node: IThemeTokenNode | undefined = tokens

  for (const segment of path.split(THEME_ENTRY_SEPARATOR)) {
    if (typeof node !== "object") {
      return undefined
    }

    node = node[segment]
  }

  return node
}
