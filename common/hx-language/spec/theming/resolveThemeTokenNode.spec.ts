import { resolveThemeTokenNode } from "@heleonix/hx-language"

const tokens = {
  Palette: { Blue: { t60: "#0f62fe" } },
  Typography: { Heading: { "font-size": "2rem" } },
}

describe("resolveThemeTokenNode", () => {
  it("then resolves a dot-path to a leaf value", () => {
    expect(resolveThemeTokenNode(tokens, "Palette.Blue.t60")).toBe("#0f62fe")
  })

  it("then resolves a dot-path to a nested group", () => {
    expect(resolveThemeTokenNode(tokens, "Typography.Heading")).toEqual({ "font-size": "2rem" })
  })

  it("then returns undefined for a missing segment", () => {
    expect(resolveThemeTokenNode(tokens, "Palette.Red.t60")).toBeUndefined()
  })

  it("then returns undefined when descending through a leaf", () => {
    expect(resolveThemeTokenNode(tokens, "Palette.Blue.t60.deeper")).toBeUndefined()
  })
})
