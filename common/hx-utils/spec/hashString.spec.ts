import { hashString } from "@heleonix/hx-utils"

describe("hashString", () => {
  it("then is deterministic and content-sensitive, in identifier characters", () => {
    expect(hashString("Hover|{color:red}")).toBe(hashString("Hover|{color:red}"))
    expect(hashString("Hover|{color:red}")).not.toBe(hashString("Hover|{color:blue}"))
    expect(hashString("Hover|{color:red}")).toMatch(/^[0-9a-z]+$/)
  })

  it("then is wider than 32 bits, so distinct inputs of one application keep distinct hashes", () => {
    const seen = new Set<string>()

    for (let i = 0; i < 20000; i++) {
      seen.add(hashString(`[] {"width":"${i}px"}`))
    }

    expect(seen.size).toBe(20000)
    expect([...seen].some((hash) => parseInt(hash, 36) > 2 ** 32)).toBeTrue()
  })
})
