import { Analyzer } from "@heleonix/hx-analyzer"
import type { IAnalyzerFile, IDiagnostic } from "@heleonix/hx-analyzer"
import { EXT_DICTIONARY, EXT_TEMPLATE } from "@heleonix/hx-language"
import { BUILTIN_META } from "./builtinMeta"

const OVERRIDE_CODES = new Set(["HX_ANALYZER_0012", "HX_ANALYZER_0023", "HX_ANALYZER_0024"])

function template(name: string, body: string): IAnalyzerFile {
  return { path: `/src/${name}.hxm`, ext: EXT_TEMPLATE, name, dimension: {}, source: `<Component>${body}</Component>` }
}

const LIBRARY = [
  template("Row", `<span name="label" />`),
  template("Card", `<Row name="first" /><Row name="second" />`),
  template("Fancy", `<span name="glow" />`),
  template("Mixed", `<span name="Row" /><Row />`),
  template("TodoPage", `<List name="todos" items={todos} Item:Component="Row" />`),
]

const COMPONENTS = {
  path: "/src/Components.hxd",
  ext: EXT_DICTIONARY,
  name: "Components",
  dimension: {},
  source: `{ "fancy": "Fancy" }`,
}

async function diagnose(body: string): Promise<Pick<IDiagnostic, "code" | "subject" | "message">[]> {
  const analyzer = new Analyzer()

  analyzer.addMeta(BUILTIN_META)
  analyzer.addMeta({
    schemaVersion: 1,
    components: [
      ...["div", "span"].map((name) => ({ name, dimension: {}, open: true })),
      { name: "Shelf", dimension: {}, parts: [{ tag: "Row", name: "head" }] },
      { name: "Widget", dimension: {}, open: true },
    ],
  })

  for (const file of [...LIBRARY, COMPONENTS, template("Page", body)]) {
    analyzer.setFile(file)
  }

  return (await analyzer.analyze())
    .filter((diagnostic) => diagnostic.file === "/src/Page.hxm" && OVERRIDE_CODES.has(diagnostic.code))
    .map(({ code, subject, message }) => ({ code, subject, message }))
}

function unknown(subject: string, segment: string): Pick<IDiagnostic, "code" | "subject" | "message"> {
  return {
    code: "HX_ANALYZER_0023",
    subject,
    message: jasmine.stringContaining(`'${segment}' is neither`) as unknown as string,
  }
}

describe("an override target", () => {
  describe("given a target naming nothing its component builds", () => {
    it("then is an error anchored at the override", async () => {
      expect(await diagnose(`<Card missing:Component="Fancy" />`)).toEqual([unknown("missing:Component", "missing")])
    })

    it("then anchors an inline override at its opening tag", async () => {
      expect(await diagnose(`<Card><missing:Component><span /></missing:Component></Card>`)).toEqual([
        unknown("<missing:Component", "missing"),
      ])
    })
  })

  describe("given a component tag before its last segment", () => {
    it("then descends into every component of that tag", async () => {
      expect(await diagnose(`<Card Row.label:Component="Fancy" />`)).toEqual([])
    })

    it("then reports a segment none of them builds", async () => {
      expect(await diagnose(`<Card Row.missing:Component="Fancy" />`)).toEqual([
        unknown("Row.missing:Component", "missing"),
      ])
    })
  })

  describe("given a segment naming both a control and a component tag at one level", () => {
    it("then is an error", async () => {
      expect(await diagnose(`<Mixed Row:Component="Fancy" />`)).toEqual([
        {
          code: "HX_ANALYZER_0024",
          subject: "Row:Component",
          message: jasmine.stringContaining("'Row' names a control and a component tag") as unknown as string,
        },
      ])
    })
  })

  describe("given a segment another override of the usage replaces", () => {
    it("then descends into the replacement, not the component it replaces", async () => {
      expect(
        await diagnose(`<Card first:Component="Fancy" first.glow:Component="Row" first.label:Component="Row" />`),
      ).toEqual([unknown("first.label:Component", "label")])
    })

    it("then reaches what any component its tag matches builds", async () => {
      expect(await diagnose(`<Card first:Component="Fancy" Row.label:Component="Fancy" />`)).toEqual([])
    })

    it("then leaves the rest unchecked when a dictionary or config entry names the replacement", async () => {
      expect(await diagnose(`<Card first:Component={@Components.fancy} first.anything:Component="Row" />`)).toEqual([])
    })

    it("then reaches nothing past one rendering nothing", async () => {
      expect(await diagnose(`<Card first:Component="" first.label:Component="Fancy" />`)).toEqual([
        unknown("first.label:Component", "label"),
      ])
    })
  })

  describe("given a segment the reached template itself replaces", () => {
    it("then descends into that replacement", async () => {
      expect(await diagnose(`<TodoPage todos.Item.label:Component="Fancy" />`)).toEqual([])
    })

    it("then reports a segment the replacement does not build", async () => {
      expect(await diagnose(`<TodoPage todos.Item.missing:Component="Fancy" />`)).toEqual([
        unknown("todos.Item.missing:Component", "missing"),
      ])
    })
  })

  describe("given a List", () => {
    it("then reaches its items as Item, and inside them what Item:Component gives", async () => {
      expect(await diagnose(`<List items={rows} Item:Component="Row" Item.label:Component="Fancy" />`)).toEqual([])
    })

    it("then reaches inside an inline Item:Component", async () => {
      expect(
        await diagnose(
          `<List items={rows} Item.title:Component="Fancy" Item.titel:Component="Fancy"><Item:Component><span name="title" /></Item:Component></List>`,
        ),
      ).toEqual([unknown("Item.titel:Component", "titel")])
    })

    it("then reaches nothing inside a bare Item, which renders nothing", async () => {
      expect(await diagnose(`<List items={rows} Item.label:Component="Fancy" />`)).toEqual([
        unknown("Item.label:Component", "label"),
      ])
    })

    it("then does not reach an item by its key", async () => {
      expect(
        await diagnose(`<List items={rows} key="id" Item:Component="Row" alice.label:Component="Fancy" />`),
      ).toEqual([unknown("alice.label:Component", "alice")])
    })
  })

  describe("given a builtin whose children are its usage's content", () => {
    it("then reaches nothing in an If", async () => {
      expect(await diagnose(`<If value={shown} span:Component="Fancy"><span /></If>`)).toEqual([
        unknown("span:Component", "span"),
      ])
    })

    it("then reaches nothing in a statement", async () => {
      expect(await diagnose(`<Update property="count" value={1} span:Component="Fancy" />`)).toEqual([
        unknown("span:Component", "span"),
      ])
    })
  })

  describe("given a component known only from a manifest", () => {
    it("then resolves against the parts the manifest lists", async () => {
      expect(await diagnose(`<Shelf head.label:Component="Fancy" tail:Component="Fancy" />`)).toEqual([
        unknown("tail:Component", "tail"),
      ])
    })

    it("then leaves it unchecked when the manifest lists no parts", async () => {
      expect(await diagnose(`<Widget anything:Component="Fancy" />`)).toEqual([])
    })
  })

  describe("given a quoted replacement naming no component", () => {
    it("then is an error", async () => {
      expect(await diagnose(`<Card first:Component="Nope" />`)).toEqual([
        { code: "HX_ANALYZER_0012", subject: "Nope", message: jasmine.stringContaining("'Nope'") as unknown as string },
      ])
    })
  })
})

describe("a manifest's component without a contract", () => {
  it("then takes any property, as a template without a header does", async () => {
    const analyzer = new Analyzer()

    analyzer.addMeta({ schemaVersion: 1, components: [{ name: "Plain", dimension: {}, parts: [] }] })
    analyzer.setFile(template("Page", `<Plain anything="1" />`))

    expect((await analyzer.analyze()).map((diagnostic) => diagnostic.code)).toEqual([])
  })
})
