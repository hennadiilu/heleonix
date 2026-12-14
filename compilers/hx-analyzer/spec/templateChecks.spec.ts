import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { Analyzer, createNodeTypeProgramHosts, type IAnalyzerFile, type IDiagnostic } from "@heleonix/hx-analyzer"
import { EXT_CONFIG, EXT_DICTIONARY, EXT_TEMPLATE } from "@heleonix/hx-language"
import { BUILTIN_META } from "./builtinMeta"

describe("Analyzer checking templates", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hx-template-checks-"))

  function createFile(name: string, ext: string, source: string): IAnalyzerFile {
    return { path: path.join(root, `${name}${ext}`), ext, name, dimension: {}, source }
  }

  async function analyze(...files: IAnalyzerFile[]): Promise<(IDiagnostic & { at?: string })[]> {
    const analyzer = new Analyzer()

    analyzer.addMeta(BUILTIN_META)
    analyzer.addMeta({
      schemaVersion: 1,
      components: ["span", "input"].map((name) => ({ name, dimension: {}, open: true })),
    })
    analyzer.setTypeProgramHosts(createNodeTypeProgramHosts([root]))

    for (const file of files) {
      analyzer.setFile(file)
    }

    return (await analyzer.analyze()).map((finding) => {
      const source = files.find((file) => file.path === finding.file)?.source
      const at =
        source !== undefined && finding.start !== undefined ? source.slice(finding.start, finding.end) : undefined

      return at === undefined ? finding : { ...finding, at }
    })
  }

  const card = createFile(
    "Card",
    EXT_TEMPLATE,
    `---
props: { layout?: { columns: number }; tone?: 'info' | 'warn' }
---
<Component><span name="heading" /></Component>`,
  )

  beforeAll(() => {
    fs.writeFileSync(path.join(root, "tsconfig.json"), `{ "compilerOptions": { "strict": true, "noEmit": true } }`)
  })

  afterAll(() => {
    fs.rmSync(root, { recursive: true, force: true })
  })

  describe("when a finding is about a value a template gives", () => {
    it("then places it where the value is written", async () => {
      const page = createFile("Page", EXT_TEMPLATE, `<Component>\n  <Card tone="loud" />\n</Component>`)
      const [finding] = await analyze(card, page)

      expect(finding.code).toBe("HX_ANALYZER_0102")
      expect(finding.at).toBe("loud")
      expect(finding.start).toBe(page.source.indexOf("loud"))
    })
  })

  describe("when a config object is given to an object-typed property", () => {
    it("then checks its members against the property's", async () => {
      const layouts = createFile("Layouts", EXT_CONFIG, `{ "wide": { "columns": "3" }, "narrow": { "columns": 1 } }`)
      const page = createFile(
        "Page",
        EXT_TEMPLATE,
        `<Component><Card layout={#Layouts.wide} /><Card layout={#Layouts.narrow} /></Component>`,
      )

      expect((await analyze(card, layouts, page)).map(({ code, at }) => ({ code, at }))).toEqual([
        { code: "HX_ANALYZER_0105", at: "Layouts.wide" },
      ])
    })
  })

  describe("when a literal is given to an object-typed property", () => {
    it("then reports the kind it is", async () => {
      const page = createFile("Page", EXT_TEMPLATE, `<Component><Card layout="wide" /></Component>`)

      expect((await analyze(card, page)).map(({ code, message }) => ({ code, message }))).toEqual([
        {
          code: "HX_ANALYZER_0105",
          message: jasmine.stringContaining("expected { columns: number }, got string") as unknown as string,
        },
      ])
    })
  })

  describe("when a converter is called with an argument it does not name", () => {
    it("then reports the call as the runtime refuses it", async () => {
      const page = createFile("Page", EXT_TEMPLATE, `<Component><span title={heading | Truncate(40)} /></Component>`)

      expect((await analyze(page)).map(({ code, message, at }) => ({ code, message, at }))).toEqual([
        {
          code: "HX_ANALYZER_0025",
          message: "Converter 'Truncate' argument '40' must be named as 'name: value'.",
          at: "Truncate(40)",
        },
      ])
    })
  })

  describe("when a property is given to a control the component does not build", () => {
    it("then warns that its target reaches nothing, and not for one it builds", async () => {
      const page = createFile(
        "Page",
        EXT_TEMPLATE,
        `<Component><Card heading:title="Hi" /><Card heding:title="Hi" /></Component>`,
      )

      expect((await analyze(card, page)).map(({ code, at }) => ({ code, at }))).toEqual([
        { code: "HX_ANALYZER_0026", at: "heding:title" },
      ])
    })
  })

  describe("when a dictionary entry references and reads", () => {
    const messages = createFile(
      "Messages",
      EXT_DICTIONARY,
      `{ "hello": "Hi {userName}, {usrName}", "bye": "{@Missing.entry}", "unread": "{nme:value}" }`,
    )

    it("then reports an entry it references that no dictionary has, and parameters its readers have not", async () => {
      const page = createFile(
        "Page",
        EXT_TEMPLATE,
        `<Component><input input.target.value={userName} /><span name="note">{@Messages.hello}</span><span title={@Messages.unread} /></Component>`,
      )

      expect((await analyze(messages, page)).map(({ code, subject }) => ({ code, subject }))).toEqual([
        { code: "HX_ANALYZER_0002", subject: "@Missing.entry" },
        { code: "HX_ANALYZER_0027", subject: "usrName" },
        { code: "HX_ANALYZER_0026", subject: "nme:value" },
      ])
    })

    it("then leaves the parameters of an entry nothing reads unchecked", async () => {
      const page = createFile("Page", EXT_TEMPLATE, `<Component><input input.target.value={userName} /></Component>`)

      expect((await analyze(messages, page)).map(({ code }) => code)).toEqual(["HX_ANALYZER_0002"])
    })
  })
})
