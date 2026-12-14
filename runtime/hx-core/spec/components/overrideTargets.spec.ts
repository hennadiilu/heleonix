import type { IComponentUsage } from "@heleonix/hx-language"
import {
  Step,
  TestApplication,
  literal,
  property,
  setTemplate,
  settle,
  state,
  step,
  templates,
  use,
} from "./statementFakes"

function label(text: string): IComponentUsage {
  return { tag: "Step", name: "label", properties: [property("label", literal(text)), property("value", literal(1))] }
}

describe("an override target", () => {
  let app: TestApplication

  beforeEach(() => {
    templates.clear()
    templates.set("Step", { tag: "Step", dimension: {}, type: "Step" })
    Step.log = []
    Step.gate = undefined
    setTemplate("Row", [label("plain")])
    setTemplate("Card", [use("Row", "first"), use("Row", "second")])
    setTemplate("Fancy", [step("fancy")])
    setTemplate("Named", [step("named")])
    app = new TestApplication()
  })

  afterEach(() => {
    app.stop()
  })

  describe("given a component tag before its last segment", () => {
    it("then reaches into every usage of that component at that level", async () => {
      setTemplate("TestApplication", [use("Card", "card", [], [{ target: "Row.label", binding: literal("Fancy") }])])

      await app.start()

      expect(Step.log).toEqual(['fancy="fancy"', 'fancy="fancy"'])
    })

    it("then gives way to a name reaching the same component, wherever either stands", async () => {
      setTemplate("TestApplication", [
        use(
          "Card",
          "card",
          [],
          [
            { target: "first.label", binding: literal("Named") },
            { target: "Row.label", binding: literal("Fancy") },
          ],
        ),
      ])

      await app.start()

      expect(Step.log).toEqual(['named="named"', 'fancy="fancy"'])
    })
  })

  describe("given a list's Item before its last segment", () => {
    it("then reaches into every item", async () => {
      setTemplate("TestApplication", [
        {
          tag: "List",
          name: "rows",
          properties: [property("items", state("rows"))],
          overrides: [
            { target: "Item", binding: literal("Row") },
            { target: "Item.label", binding: literal("Fancy") },
          ],
        },
      ])
      app.write("rows", ["a", "b"])

      await app.start()
      await settle()

      expect(Step.log).toEqual(['fancy="fancy"', 'fancy="fancy"'])
    })
  })
})
