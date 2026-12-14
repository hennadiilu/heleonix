import { Analyzer } from "@heleonix/hx-analyzer"
import type { IMemberType } from "@heleonix/hx-language"
import { EXT_TEMPLATE } from "@heleonix/hx-language"
import { BUILTIN_META } from "./builtinMeta"

const click: IMemberType = {
  name: "click",
  optional: true,
  kind: "object",
  members: [{ name: "clientX", optional: false, kind: "number" }],
}

const template = (name: string, body: string) => ({
  path: `/src/${name}.hxm`,
  ext: EXT_TEMPLATE,
  name,
  dimension: {},
  source: `<Component>${body}</Component>`,
})

function createAnalyzer(page: string): Analyzer {
  const analyzer = new Analyzer()

  analyzer.addMeta(BUILTIN_META)
  analyzer.addMeta({
    schemaVersion: 1,
    components: [
      { name: "button", dimension: {}, open: true, events: [click] },
      { name: "input", dimension: {}, props: [{ name: "value", optional: true, kind: "string" }], open: true },
      { name: "span", dimension: {}, open: true },
    ],
  })
  analyzer.setFile(template("Field", `<input name="box" />`))
  analyzer.setFile(template("Form", `<Field name="first" /><Field /><button name="save" />`))
  analyzer.setFile(template("Page", `<Form name="form" /><input name="search" />${page}`))

  return analyzer
}

async function analyze(page: string): Promise<{ code: string; message: string }[]> {
  return (await createAnalyzer(page).analyze()).map(({ code, message }) => ({ code, message }))
}

describe("Handled patterns", () => {
  for (const [kind, handler] of [
    ["any button at any level", `<OnRaising event="**.button:click" />`],
    ["a tag among names", `<OnRaising event="form.Field.box:input" />`],
    ["a wildcard among names", `<OnUpdating property="form.*.box:value" />`],
    ["every control a level below", `<OnRaising event="form.*:click" />`],
    ["a control and everything below it", `<OnUpdating property="form.**:value" />`],
    ["the template's own state and every control's", `<OnUpdating property="**:value" />`],
  ]) {
    describe(`given a handler of ${kind}`, () => {
      it("then reports nothing", async () => {
        expect(await analyze(handler)).toEqual([])
      })
    })
  }

  describe("given '**' beside another '**'", () => {
    it("then reports a path that is not one", async () => {
      const result = await analyze(`<OnRaising event="**.**:click" /><OnUpdating property="form.**.**:value" />`)

      expect(result.map((entry) => entry.code)).toEqual(["HX_ANALYZER_0108", "HX_ANALYZER_0109"])
    })
  })

  describe("given a segment nothing matches", () => {
    it("then warns that the path reaches nothing, naming the segment", async () => {
      const result = await analyze(`<OnRaising event="form.Nope.box:input" />`)

      expect(result).toEqual([
        {
          code: "HX_ANALYZER_0026",
          message: jasmine.stringContaining("no control 'Nope'") as unknown as string,
        },
      ])
    })
  })

  describe("given a statement writing a path the handler's pattern reaches", () => {
    for (const [kind, handled, written] of [
      ["the template's own, with '**'", "**:value", "value"],
      ["a control's, with '*'", "*:value", "search:value"],
      ["a control's, through '**'", "**.box:value", "form.first.box:value"],
    ]) {
      it(`then warns that each update would be handled again: ${kind}`, async () => {
        const result = await analyze(
          `<OnUpdating property="${handled}"><Update property="${written}" value="x" /></OnUpdating>`,
        )

        expect(result.map((entry) => entry.code)).toEqual(["HX_ANALYZER_0110"])
      })
    }

    it("then warns of nothing for a path it does not reach", async () => {
      expect(
        await analyze(`<OnUpdating property="form.*:value"><Update property="search:value" value="x" /></OnUpdating>`),
      ).toEqual([])
    })
  })

  describe("given a named handler", () => {
    it("then types the payload it writes as that of the events its pattern reaches", async () => {
      const analyzer = createAnalyzer(`<OnRaising name="log" event="**.button:click" />`)

      await analyzer.analyze()

      expect(analyzer.typeStatePath("Page", "log:payload.clientX")?.type.kind).toBe("number")
    })

    it("then types the value it writes as that of the paths its pattern reaches", async () => {
      const analyzer = createAnalyzer(`<OnUpdating name="edits" property="form.*.box:value" />`)

      await analyzer.analyze()

      expect(analyzer.typeStatePath("Page", "edits:value")?.type.kind).toBe("string")
    })

    it("then types where an occurrence comes from", async () => {
      const analyzer = createAnalyzer(`<OnRaising name="log" event="**.button:click" />`)

      await analyzer.analyze()

      expect(analyzer.typeStatePath("Page", "log:source.path")?.type.kind).toBe("string")
    })

    it("then types the state an event comes from as that of the template the raising control stands in", async () => {
      const analyzer = createAnalyzer(`<OnRaising name="log" event="*.remove:click" />`)

      analyzer.setFile(template("Row", `<button name="remove" />`))
      analyzer.setFile(
        template(
          "Page",
          `<Row name="first" index={1} /><Row name="second" index={2} /><OnRaising name="log" event="*.remove:click" />`,
        ),
      )
      await analyzer.analyze()

      expect(analyzer.typeStatePath("Page", "log:source.state.index")?.type.kind).toBe("number")
    })

    it("then types the state of the template's own events as its own", async () => {
      const analyzer = createAnalyzer(`<OnRaising name="log" event="saved" />`)

      await analyzer.analyze()

      expect(analyzer.typeStatePath("Page", "log:source.state")?.type.kind).toBe("object")
    })

    it("then warns of a read of a member the payload has not", async () => {
      const result = await analyze(
        `<OnRaising name="log" event="**.button:click"><Update property="x" value={log:payload.clientZ} /></OnRaising>`,
      )

      expect(result.map((entry) => entry.code)).toEqual(["HX_ANALYZER_0111"])
    })
  })
})
