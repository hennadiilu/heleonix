import { Analyzer } from "@heleonix/hx-analyzer"
import { EXT_STYLE, EXT_TEMPLATE } from "@heleonix/hx-language"

const card = {
  path: "/src/Card.hxm",
  ext: EXT_TEMPLATE,
  name: "Card",
  dimension: {},
  source: `<Component>
  <div name="head">
    <Menu name="menu" />
  </div>
</Component>`,
}

const menu = {
  path: "/src/Menu.hxm",
  ext: EXT_TEMPLATE,
  name: "Menu",
  dimension: {},
  source: `<Component><span name="item">x</span></Component>`,
}

function createAnalyzer(
  ...files: { path: string; ext: string; name: string; dimension: {}; source: string }[]
): Analyzer {
  const analyzer = new Analyzer()

  analyzer.addMeta({
    schemaVersion: 1,
    components: ["div", "span"].map((name) => ({ name, dimension: {}, open: true })),
  })

  for (const file of files) {
    analyzer.setFile(file)
  }

  return analyzer
}

function createStyleFile(source: string): { path: string; ext: string; name: string; dimension: {}; source: string } {
  return { path: "/src/Card.hxs", ext: EXT_STYLE, name: "Card", dimension: {}, source }
}

describe("Analyzer @hx-style(for:) scope validation (0006)", () => {
  describe("given paths stepping a template level a segment, by name, tag or `*`", () => {
    it("then resolves them with no diagnostics", async () => {
      const result = await createAnalyzer(
        card,
        menu,
        createStyleFile(
          [
            "@hx-style(for: head) { color: red; }",
            "@hx-style(for: menu.item) { color: red; }",
            "@hx-style(for: Menu.item) { color: red; }",
            "@hx-style(for: *) { color: blue; }",
            "@hx-style(for: *.item) { color: blue; }",
          ].join("\n"),
        ),
      ).analyze()

      expect(result).toEqual([])
    })
  })

  describe("given a name standing in a deeper template", () => {
    it("then reports it, as a template reaches it through the control before it", async () => {
      const result = await createAnalyzer(card, menu, createStyleFile(`@hx-style(for: item) { color: red; }`)).analyze()

      expect(result).toEqual([jasmine.objectContaining({ code: "HX_ANALYZER_0006", subject: "item" })])
    })
  })

  describe("given a name after an element", () => {
    it("then reports it, an element adding no level", async () => {
      const result = await createAnalyzer(
        card,
        menu,
        createStyleFile(`@hx-style(for: head.menu) { color: red; }`),
      ).analyze()

      expect(result).toEqual([jasmine.objectContaining({ code: "HX_ANALYZER_0006", subject: "menu" })])
    })
  })

  describe("given Component, which is no wildcard", () => {
    it("then reports the unknown scope segment", async () => {
      const result = await createAnalyzer(
        card,
        menu,
        createStyleFile(`@hx-style(for: Component) { color: red; }`),
      ).analyze()

      expect(result).toEqual([jasmine.objectContaining({ code: "HX_ANALYZER_0006", subject: "Component" })])
    })
  })

  describe("given a bogus single segment", () => {
    it("then reports the unknown scope segment", async () => {
      const result = await createAnalyzer(
        card,
        menu,
        createStyleFile(`@hx-style(for: bogus) { color: red; }`),
      ).analyze()

      expect(result).toEqual([
        jasmine.objectContaining({ code: "HX_ANALYZER_0006", subject: "bogus", file: "/src/Card.hxs" }),
      ])
    })
  })

  describe("given a valid prefix then a bogus segment", () => {
    it("then reports only the bogus segment", async () => {
      const result = await createAnalyzer(
        card,
        menu,
        createStyleFile(`@hx-style(for: head.nope) { color: red; }`),
      ).analyze()

      expect(result.filter((d) => d.code === "HX_ANALYZER_0006").map((d) => d.subject)).toEqual(["nope"])
    })
  })

  describe("given a known component type segment", () => {
    it("then accepts it (is-a safe) even without a matching child", async () => {
      const analyzer = createAnalyzer(card, menu, createStyleFile(`@hx-style(for: Widget) { color: red; }`))
      analyzer.addMeta({ schemaVersion: 1, components: [{ name: "Widget", dimension: {} }] })

      expect(await analyzer.analyze()).toEqual([])
    })
  })

  describe("getControlNames() accessor", () => {
    it("then exposes a component's workspace control tree", async () => {
      const analyzer = createAnalyzer(card, menu)
      await analyzer.analyze()

      const controls = [...(analyzer.getControlNames().get("Card") ?? [])]

      expect(controls).toContain("head")
      expect(controls).toContain("menu")
      expect(analyzer.getControlNames().get("Menu")).toContain("item")
    })

    it("then includes controls delivered by dependency meta", async () => {
      const analyzer = createAnalyzer()
      analyzer.addMeta({ schemaVersion: 1, components: [{ name: "Panel", dimension: {}, controls: ["body"] }] })
      await analyzer.analyze()

      expect(analyzer.getControlNames().get("Panel")).toEqual(["body"])
    })
  })

  describe("given a style whose component has no workspace definition", () => {
    const orphan = {
      path: "/src/Orphan.hxs",
      ext: EXT_STYLE,
      name: "Orphan",
      dimension: {},
      source: `@hx-style(for: whatever) { color: red; }`,
    }

    it("then validates once its controls arrive via a dependency's meta", async () => {
      const analyzer = createAnalyzer(orphan)
      analyzer.addMeta({ schemaVersion: 1, components: [{ name: "Orphan", dimension: {}, controls: ["whatever"] }] })

      expect(await analyzer.analyze()).toEqual([])

      const bogus = { ...orphan, source: `@hx-style(for: nope) { color: red; }` }
      const analyzer2 = createAnalyzer(bogus)
      analyzer2.addMeta({ schemaVersion: 1, components: [{ name: "Orphan", dimension: {}, controls: ["whatever"] }] })

      expect((await analyzer2.analyze()).map((d) => d.subject)).toEqual(["nope"])
    })

    it("then skips scope validation without any control data (no false positive)", async () => {
      expect(await createAnalyzer(orphan).analyze()).toEqual([])
    })
  })
})
