import { composeThemeArtifacts } from "../../src/theming/composeThemeArtifacts"

describe("composeThemeArtifacts", () => {
  it("then emits font-faces and named counter-styles in that order", () => {
    expect(
      composeThemeArtifacts({
        fontFaces: { "font-family: inter": ["font-family", '"Inter"', "src", "url(/inter.woff2)"] },
        counterStyles: { thumbs: ["system", "cyclic", "symbols", '"\\1F44D"', "suffix", '" "'] },
      }),
    ).toBe(
      '@font-face { font-family: "Inter"; src: url(/inter.woff2); }\n' +
        '@counter-style thumbs { system: cyclic; symbols: "\\1F44D"; suffix: " "; }',
    )
  })

  it("then yields an empty string when the theme has no artifacts", () => {
    expect(composeThemeArtifacts({ fontFaces: {}, counterStyles: {} })).toBe("")
  })
})
