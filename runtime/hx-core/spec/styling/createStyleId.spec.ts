import { createStyleId } from "../../src/styling/createStyleId"

describe("createStyleId", () => {
  it("then puts a readable hint before the hash in a development build, kept to lowercase words and dashes", () => {
    expect(createStyleId("raw someProp.Path", "someProp.Path")).toMatch(/^hx-some-prop-path-[0-9a-z]+$/)
    expect(createStyleId("text @Labels.title | upper", "@Labels.title | upper")).toMatch(
      /^hx-labels-title-upper-[0-9a-z]+$/,
    )
  })

  it("then leaves sharing to the hash alone, so one hint over two identities gives two ids", () => {
    expect(createStyleId("raw x", "x")).not.toBe(createStyleId("text x", "x"))
    expect(createStyleId("raw x", "x")).toBe(createStyleId("raw x", "x"))
  })

  it("then is the hash alone without a hint, and in a release build", () => {
    const globals = globalThis as { DEV?: boolean }
    const readable = createStyleId("raw someProp", "someProp")

    expect(createStyleId("raw someProp")).toMatch(/^hx-[0-9a-z]+$/)

    globals.DEV = false

    try {
      const opaque = createStyleId("raw someProp", "someProp")

      expect(opaque).toBe(createStyleId("raw someProp"))
      expect(readable).toBe(`hx-some-prop-${opaque.slice("hx-".length)}`)
    } finally {
      globals.DEV = true
    }
  })
})
