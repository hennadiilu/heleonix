import { collectComponentParts, createStringLiteralExpression } from "@heleonix/hx-language"

describe("collectComponentParts", () => {
  describe("given usages nested in one another", () => {
    it("then lists each once, content passed into a component included, Content left out", () => {
      const parts = collectComponentParts([
        { tag: "div", children: [{ tag: "Row", name: "first" }, { tag: "span" }, { tag: "Content" }] },
        { tag: "Panel", children: [{ tag: "span" }, { tag: "Row", name: "second" }] },
      ])

      expect(parts).toEqual([
        { tag: "div" },
        { tag: "Row", name: "first" },
        { tag: "span" },
        { tag: "Panel" },
        { tag: "Row", name: "second" },
      ])
    })
  })

  describe("given usages giving overrides", () => {
    it("then records what each override puts in place, an inline template's parts kept apart", () => {
      const [part] = collectComponentParts([
        {
          tag: "List",
          name: "rows",
          overrides: [
            { target: "Item", binding: createStringLiteralExpression("Row") },
            { target: "Item.label", binding: { type: "state", value: "Fancy" } },
            { target: "Item.icon" },
            { target: "Item.badge", binding: { type: "dictionary", value: "Components.badge" } },
            { target: "Item.tail", children: [{ tag: "span", name: "end" }] },
          ],
        },
      ])

      expect(part).toEqual({
        tag: "List",
        name: "rows",
        overrides: {
          Item: "Row",
          "Item.label": "Fancy",
          "Item.icon": "",
          "Item.badge": null,
          "Item.tail": [{ tag: "span", name: "end" }],
        },
      })
    })
  })
})
