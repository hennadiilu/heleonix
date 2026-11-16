import type { ITheme } from "@heleonix/hx-core"
import { composeFontFace } from "./composeFontFace"
import { composeCounterStyle } from "./composeCounterStyle"

// Theme timelines are not among them: the style manager inserts each one a
// component plays, under the id it rewrites the component's references to.
export function composeThemeArtifacts(theme: Pick<ITheme, "fontFaces" | "counterStyles">): string {
  const artifacts: string[] = []

  for (const descriptors of Object.values(theme.fontFaces)) {
    artifacts.push(composeFontFace(descriptors))
  }

  for (const [name, descriptors] of Object.entries(theme.counterStyles)) {
    artifacts.push(composeCounterStyle(name, descriptors))
  }

  return artifacts.join("\n")
}
