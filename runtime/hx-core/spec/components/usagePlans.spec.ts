import { readUsagePlan } from "../../src/components/readUsagePlan"
import { readDirectValue } from "../../src/components/readDirectValue"
import type { IComponentProperty, IComponentUsage } from "@heleonix/hx-language"

const literal = (name: string, value: unknown): IComponentProperty => ({
  name,
  type: "literal",
  value: JSON.stringify(value),
})

describe("usage plans", () => {
  it("then an unnamed usage's literals go straight to the component, and the rest are bound", () => {
    const usage: IComponentUsage = {
      tag: "td",
      properties: [literal("class", "cell"), { name: "title", type: "state", value: "title" }],
    }
    const plan = readUsagePlan(usage)

    expect(plan.direct.map((property) => property.name)).toEqual(["class"])
    expect(plan.boundNames).toEqual(["title"])
    expect(readDirectValue(plan, 0)).toBe("cell")
  })

  it("then every property of a named usage is bound, as templates may reach it", () => {
    const plan = readUsagePlan({ tag: "td", name: "cell", properties: [literal("class", "cell")] })

    expect(plan.direct).toEqual([])
    expect(plan.boundNames).toEqual(["class"])
  })

  it("then the plan is worked out once per usage", () => {
    const usage: IComponentUsage = { tag: "td", properties: [literal("class", "cell")] }

    expect(readUsagePlan(usage)).toBe(readUsagePlan(usage))
  })

  it("then each read of an object literal is a copy of its own", () => {
    const plan = readUsagePlan({ tag: "td", properties: [literal("data", { a: [1] })] })
    const first = readDirectValue(plan, 0)
    const second = readDirectValue(plan, 0)

    expect(first).toEqual({ a: [1] })
    expect(first).not.toBe(second)
  })
})
