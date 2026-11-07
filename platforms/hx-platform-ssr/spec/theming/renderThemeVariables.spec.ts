import { renderThemeVariables } from "@heleonix/hx-platform-ssr"

describe("renderThemeVariables", () => {
  it("then renders each variable under the custom property its id names, which the classes reference", () => {
    expect(renderThemeVariables({ "hx-blue": "#0f62fe" })).toBe("--hx-blue: #0f62fe")
  })

  it("then renders an alias as a var() chain, like the web", () => {
    expect(renderThemeVariables({ "hx-primary": "{hx-blue}" })).toBe("--hx-primary: var(--hx-blue)")
  })
})
