import type { ITheme } from "@heleonix/hx-core"
import { declarationsToCss } from "../styling/declarationsToCss"

// Theme timelines are not among them: the style manager inserts each one a
// component plays, under the id it rewrites the component's references to.
export function composeThemeArtifacts(theme: Pick<ITheme, "fontFaces" | "counterStyles">): string {
  return [
    ...Object.values(theme.fontFaces).map((descriptors) => `@font-face { ${declarationsToCss(descriptors)} }`),
    ...Object.entries(theme.counterStyles).map(
      ([name, descriptors]) => `@counter-style ${name} { ${declarationsToCss(descriptors)} }`,
    ),
  ].join("\n")
}
