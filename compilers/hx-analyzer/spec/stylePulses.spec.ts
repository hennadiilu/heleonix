import { Analyzer } from "@heleonix/hx-analyzer"
import type { IDiagnostic } from "@heleonix/hx-analyzer"
import { EXT_STYLE, EXT_TEMPLATE } from "@heleonix/hx-language"
import type { IMetaDocument } from "@heleonix/hx-language"

interface ITestFile {
  path: string
  ext: string
  name: string
  dimension: Record<string, string>
  source: string
}

// The pulse qualifiers' contracts as a manifest delivers them, beside a non-pulse one.
const META: IMetaDocument = {
  schemaVersion: 1,
  components: [{ name: "button", dimension: {}, open: true }],
  qualifiers: [
    { name: "OnRaising", args: [{ name: "event", optional: false, kind: "string", role: "eventPath" }], pulse: true },
    {
      name: "OnUpdating",
      args: [{ name: "property", optional: false, kind: "string", role: "statePath" }],
      pulse: true,
    },
    { name: "If", args: [{ name: "value", optional: false, kind: "boolean" }] },
  ],
}

// `isSaving` is written by an event capture, so the component's state pool is known.
const TOGGLE: ITestFile = {
  path: "/src/Toggle.hxm",
  ext: EXT_TEMPLATE,
  name: "Toggle",
  dimension: {},
  source: `<Component><button name="save" click.type={isSaving} /></Component>`,
}

function createStyle(source: string, dimension: Record<string, string> = {}): ITestFile {
  const suffix = Object.values(dimension)
    .map((value) => `.${value}`)
    .join("")

  return { path: `/src/Toggle${suffix}.hxs`, ext: EXT_STYLE, name: "Toggle", dimension, source }
}

async function analyze(...styles: ITestFile[]): Promise<IDiagnostic[]> {
  const analyzer = new Analyzer()

  analyzer.addMeta(META)

  for (const file of [TOGGLE, ...styles]) {
    analyzer.setFile(file)
  }

  return analyzer.analyze()
}

function summarize(diagnostics: IDiagnostic[]): string[] {
  return diagnostics.map((diagnostic) => `${diagnostic.code} ${diagnostic.subject ?? ""}`.trim())
}

describe("Analyzer pulse qualifiers in styles", () => {
  describe("given an event and a property named as the template reads them, with an animation each", () => {
    it("then reports nothing", async () => {
      const result = await analyze(
        createStyle(`@hx-on-raising(event: save:click) { animation: pop 200ms; }
@hx-on-updating(property: isSaving) { animation: pop 200ms; }`),
      )

      expect(result).toEqual([])
    })
  })

  describe("given text that is not an event path", () => {
    it("then reports it as no event to handle", async () => {
      const result = await analyze(createStyle(`@hx-on-raising(event: save click) { animation: pop 1s; }`))

      expect(summarize(result)).toEqual(["HX_ANALYZER_0108 save click"])
    })
  })

  describe("given text that is not a property path", () => {
    it("then reports it as no property for the qualifier", async () => {
      const result = await analyze(createStyle(`@hx-on-updating(property: {isSaving}) { animation: pop 1s; }`))

      expect(summarize(result)).toEqual(["HX_ANALYZER_0109 {isSaving}"])
      expect(result[0].message).toContain("'@hx-on-updating'")
    })
  })

  describe("given a property the component's state does not have", () => {
    it("then warns as for any state the style reads, and about an unknown control on its way", async () => {
      const result = await analyze(
        createStyle(`@hx-on-updating(property: typo) { animation: pop 1s; }
@hx-on-updating(property: ghost:title) { animation: pop 1s; }`),
      )

      expect(summarize(result).sort()).toEqual(["HX_ANALYZER_0026 ghost:title", "HX_ANALYZER_0104 typo"])
    })
  })

  describe("given a pulse whose rules start no animation or transition", () => {
    it("then warns that it shows for a single frame", async () => {
      const result = await analyze(createStyle(`@hx-on-raising(event: save:click) { color: red; }`))

      expect(summarize(result)).toEqual(["HX_ANALYZER_0028 save:click"])
      expect(result[0].severity).toBe("warning")
      expect(result[0].message).toContain("'@hx-on-raising(event: save:click)'")
    })

    it("then reports nothing when a nested rule of the pulse plays an animation", async () => {
      const result = await analyze(
        createStyle(`@hx-on-raising(event: save:click) { color: red; :hover { animation: pop 1s; } }`),
      )

      expect(result).toEqual([])
    })

    it("then reports nothing when the style declares a transition, in any of its files", async () => {
      const own = await analyze(createStyle(`transition: color 1s;\n@hx-on-raising(event: save:click) { color: red; }`))
      const base = await analyze(
        createStyle(`transition-property: color;`),
        createStyle(`@hx-on-raising(event: save:click) { color: red; }`, { customer: "customer1" }),
      )

      expect(own).toEqual([])
      expect(base).toEqual([])
    })

    it("then reports nothing when the pulse applies a theme group, which may animate", async () => {
      const result = await analyze(createStyle(`@hx-on-raising(event: save:click) { @hx-apply(token: Motion.Pop); }`))

      expect(summarize(result).filter((entry) => entry.startsWith("HX_ANALYZER_0028"))).toEqual([])
    })

    it("then leaves a qualifier that is not a pulse alone", async () => {
      const result = await analyze(createStyle(`@hx-if(value: {isSaving}) { color: red; }`))

      expect(result).toEqual([])
    })
  })
})
