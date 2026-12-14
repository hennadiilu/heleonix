import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { DiagnosticSeverity } from "vscode-languageserver"
import { TextDocument } from "vscode-languageserver-textdocument"
import { AnalyzerHost } from "../src/analysis/AnalyzerHost"

describe("AnalyzerHost", () => {
  describe("given a workspace with a dictionary and a component with a bad reference", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "hx-analyzer-host-"))
    const formSource = `<Component><span>{@Buttons.missing}</span></Component>`
    const formPath = path.join(root, "Form.hxm")

    beforeAll(() => {
      fs.writeFileSync(path.join(root, "Buttons.hxd"), `{ "save": "Save" }`)
      fs.writeFileSync(formPath, formSource)
    })

    afterAll(() => {
      fs.rmSync(root, { recursive: true, force: true })
    })

    describe("when the workspace is seeded and the broken document is diagnosed", () => {
      it("then reports the build's diagnostic code at the subject's range", async () => {
        const host = new AnalyzerHost()

        host.addMeta({ schemaVersion: 1, components: [{ name: "span", dimension: {}, open: true }] })
        host.seed([root], new Set())

        const document = TextDocument.create(pathToFileURL(formPath).toString(), "heleonix-component", 1, formSource)
        const result = await host.diagnose(formPath, document)

        expect(result.length).toBe(1)
        expect(result[0].code).toBe("HX_ANALYZER_0002")

        const start = document.offsetAt(result[0].range.start)
        const end = document.offsetAt(result[0].range.end)

        expect(formSource.slice(start, end)).toBe("@Buttons.missing")
      })
    })

    describe("when the reference is fixed through an update", () => {
      it("then the diagnostic disappears", async () => {
        const host = new AnalyzerHost()

        host.addMeta({ schemaVersion: 1, components: [{ name: "span", dimension: {}, open: true }] })
        host.seed([root], new Set())
        host.update(formPath, formSource.replace("@Buttons.missing", "@Buttons.save"))

        const document = TextDocument.create(pathToFileURL(formPath).toString(), "heleonix-component", 1, formSource)

        expect(await host.diagnose(formPath, document)).toEqual([])
      })
    })
  })

  describe("given a template overriding into a component a definition source's manifest describes", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "hx-analyzer-host-overrides-"))
    const pageSource = `<Component><Shelf head.label:Component="" tail:Component="" /></Component>`
    const pagePath = path.join(root, "Page.hxm")

    beforeAll(() => {
      fs.writeFileSync(path.join(root, "Row.hxm"), `<Component><span name="label" /></Component>`)
      fs.writeFileSync(pagePath, pageSource)
    })

    afterAll(() => {
      fs.rmSync(root, { recursive: true, force: true })
    })

    it("then reports the build's error at the target reaching nothing", async () => {
      const host = new AnalyzerHost()

      host.addMeta({
        schemaVersion: 1,
        components: [
          { name: "span", dimension: {}, open: true },
          { name: "Shelf", dimension: {}, parts: [{ tag: "Row", name: "head" }] },
        ],
      })
      host.seed([root], new Set())

      const document = TextDocument.create(pathToFileURL(pagePath).toString(), "heleonix-component", 1, pageSource)
      const result = await host.diagnose(pagePath, document)

      expect(result.map((entry) => [entry.code, entry.severity])).toEqual([
        ["HX_ANALYZER_0023", DiagnosticSeverity.Error],
      ])
      expect(pageSource.slice(document.offsetAt(result[0].range.start), document.offsetAt(result[0].range.end))).toBe(
        "tail:Component",
      )
    })
  })

  describe("given a component template naming two controls alike", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "hx-analyzer-host-names-"))
    const formSource = `<Component><span name="title" /><div><span name="title" /></div></Component>`
    const formPath = path.join(root, "Form.hxm")

    beforeAll(() => {
      fs.writeFileSync(formPath, formSource)
    })

    afterAll(() => {
      fs.rmSync(root, { recursive: true, force: true })
    })

    it("then reports the duplicate name as an error at each of the name attributes", async () => {
      const host = new AnalyzerHost()

      host.addMeta({
        schemaVersion: 1,
        components: ["span", "div"].map((name) => ({ name, dimension: {}, open: true })),
      })
      host.seed([root], new Set())

      const document = TextDocument.create(pathToFileURL(formPath).toString(), "heleonix-component", 1, formSource)
      const result = await host.diagnose(formPath, document)

      expect(result.map((diagnostic) => [diagnostic.code, diagnostic.severity])).toEqual([
        ["HX_ANALYZER_0106", DiagnosticSeverity.Error],
        ["HX_ANALYZER_0106", DiagnosticSeverity.Error],
      ])
      expect(
        result.map((diagnostic) =>
          formSource.slice(document.offsetAt(diagnostic.range.start), document.offsetAt(diagnostic.range.end)),
        ),
      ).toEqual(['name="title"', 'name="title"'])
    })
  })

  describe("given a TypeScript-typed component and a workspace with a tsconfig", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "hx-analyzer-host-ts-"))
    const formSource = `<Component><Greeting variant="flashy" /></Component>`
    const formPath = path.join(root, "Form.hxm")

    beforeAll(() => {
      fs.writeFileSync(path.join(root, "tsconfig.json"), `{ "compilerOptions": { "strict": true, "noEmit": true } }`)
      fs.writeFileSync(
        path.join(root, "Greeting.hxm"),
        `---\nprops: { variant?: 'primary' | 'secondary' }\n---\n<Component><span /></Component>`,
      )
      fs.writeFileSync(formPath, formSource)
    })

    afterAll(() => {
      fs.rmSync(root, { recursive: true, force: true })
    })

    describe("when a document binds an out-of-enum value to a typed prop", () => {
      it("then the editor reports the same TS-backed error at the value's range", async () => {
        const host = new AnalyzerHost()

        host.addMeta({ schemaVersion: 1, components: [{ name: "span", dimension: {}, open: true }] })
        host.seed([root], new Set())

        const document = TextDocument.create(pathToFileURL(formPath).toString(), "heleonix-component", 1, formSource)
        const result = await host.diagnose(formPath, document)

        expect(result.map((entry) => entry.code)).toEqual(["HX_ANALYZER_0102"])
        expect(result[0].severity).toBe(DiagnosticSeverity.Error)

        const start = document.offsetAt(result[0].range.start)
        const end = document.offsetAt(result[0].range.end)

        expect(formSource.slice(start, end)).toBe("flashy")
      })
    })
  })

  describe("given a programmatic component whose props type holds a function", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "hx-analyzer-host-classes-"))
    const chartPath = path.join(root, "Chart.ts")
    const chartSource = (settings: string): string =>
      `import { Component } from "./bases"\nexport class Chart extends Component<{\n  ${settings}\n}> {\n  static readonly hxName = "Chart"\n}\n`

    beforeAll(() => {
      fs.writeFileSync(path.join(root, "tsconfig.json"), `{ "compilerOptions": { "strict": true, "noEmit": true } }`)
      fs.writeFileSync(
        path.join(root, "bases.ts"),
        `export abstract class Component<TProps = object> {\n  declare protected readonly __props?: TProps\n}\n`,
      )
      fs.writeFileSync(chartPath, chartSource("settings: { draw: () => void }"))
      fs.writeFileSync(path.join(root, "Page.hxm"), `<Component><Chart /></Component>`)
    })

    afterAll(() => {
      fs.rmSync(root, { recursive: true, force: true })
    })

    it("then reports it on the TypeScript source, at the member, and clears it once fixed", async () => {
      const host = new AnalyzerHost()

      host.seed([root], new Set())

      const found = await host.diagnoseTypeSources([path.join(root, "Page.hxm")])
      const [finding] = found.get(path.resolve(chartPath)) ?? []

      expect(finding?.code).toBe("HX_ANALYZER_0101")
      expect(finding?.severity).toBe(DiagnosticSeverity.Error)
      expect(finding?.range).toEqual({ start: { line: 2, character: 14 }, end: { line: 2, character: 18 } })

      fs.writeFileSync(chartPath, chartSource("settings: { color: string }"))
      host.invalidateScopes()

      expect((await host.diagnoseTypeSources([chartPath])).get(path.resolve(chartPath))).toEqual([])
    })
  })
})
