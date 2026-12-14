import { createCounterStyleIds } from "../../src/theming/createCounterStyleIds"

describe("createCounterStyleIds", () => {
  const thumbs = ["system", "cyclic", "symbols", '"+"']

  it("then names each counter style by an opaque id with its name as the development hint", () => {
    expect(createCounterStyleIds({ thumbs }).get("thumbs")).toMatch(/^hx-thumbs-[0-9a-z]+$/)
  })

  it("then keeps two applications' same-named styles apart when their sets differ, even through an extension", () => {
    const first = createCounterStyleIds({ base: ["system", "cyclic"], thumbs: ["system", "extends base"] })
    const second = createCounterStyleIds({ base: ["system", "fixed"], thumbs: ["system", "extends base"] })

    expect(first.get("thumbs")).not.toBe(second.get("thumbs"))
  })

  it("then gives identical sets identical ids, so a server and a client agree", () => {
    expect([...createCounterStyleIds({ thumbs })]).toEqual([...createCounterStyleIds({ thumbs })])
  })
})
