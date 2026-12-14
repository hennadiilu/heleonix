import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { Analyzer, createNodeTypeProgramHosts, formatTypeFact, joinStateScopeKey } from "@heleonix/hx-analyzer"
import type { IAnalyzerFile, IDiagnostic } from "@heleonix/hx-analyzer"
import { EXT_TEMPLATE } from "@heleonix/hx-language"
import { BUILTIN_META } from "./builtinMeta"

const USERS = `{ id: number; fullname: string; tags: string[] }[]`

describe("typed template state", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hx-state-types-"))

  beforeAll(() => {
    fs.writeFileSync(path.join(root, "tsconfig.json"), `{ "compilerOptions": { "strict": true, "noEmit": true } }`)
    fs.writeFileSync(
      path.join(root, "bases.ts"),
      `export abstract class Converter<TValue = unknown, TReturn = unknown, TParams = object> {
         abstract format(value: TValue, params: TParams): Promise<TReturn>
       }
       export abstract class Action<TParams = object> {
         abstract execute(params: TParams): Promise<void>
       }
       export abstract class Component<TProps = object> {
         declare protected readonly __props?: TProps
       }`,
    )
    fs.writeFileSync(
      path.join(root, "classes.ts"),
      `import { Action, Converter } from "./bases"
       export class CountConverter extends Converter<readonly unknown[], number> {
         static readonly hxName = "Count"
         async format(value: readonly unknown[]) { return value.length }
       }
       export class LoadAction extends Action<{ readonly id: number; profile: { name: string } }> {
         static readonly hxName = "Load"
         async execute(params: { readonly id: number; profile: { name: string } }) { void params }
       }`,
    )
  })

  afterAll(() => {
    fs.rmSync(root, { recursive: true, force: true })
  })

  function template(name: string, body: string, props?: string): IAnalyzerFile {
    return {
      path: path.join(root, `${name}.hxm`),
      ext: EXT_TEMPLATE,
      name,
      dimension: {},
      source: `${props ? `---\nprops: ${props}\n---\n` : ""}<Component>${body}</Component>`,
    }
  }

  function createAnalyzer(...files: IAnalyzerFile[]): Analyzer {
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

    return analyzer
  }

  async function diagnose(...files: IAnalyzerFile[]): Promise<Pick<IDiagnostic, "code" | "file" | "subject">[]> {
    return (await createAnalyzer(...files).analyze()).map(({ code, file, subject }) => ({
      code,
      file: path.basename(file),
      subject,
    }))
  }

  function page(body: string): IAnalyzerFile {
    return template("Page", body, `{ users: ${USERS} }`)
  }

  describe("given a List's inline Item template", () => {
    it("then types the item as an element of what the list's items are bound to", async () => {
      expect(
        await diagnose(
          page(
            `<List items={users} key="id"><Item:Component><span title={item.fullname} /><span title={item.fullnme} /><span title={item.tags.length} /><span title={index.value} /></Item:Component></List>`,
          ),
        ),
      ).toEqual([
        { code: "HX_ANALYZER_0111", file: "Page.hxm", subject: "item.fullnme" },
        { code: "HX_ANALYZER_0111", file: "Page.hxm", subject: "index.value" },
      ])
    })

    it("then leaves the item unchecked when what the items are bound to is not known", async () => {
      expect(
        await diagnose(
          template(
            "Loose",
            `<input input.target.value={rows} /><List items={rows}><Item:Component><span title={item.anything} /></Item:Component></List>`,
          ),
        ),
      ).toEqual([])
    })

    it("then offers the item's type, with where it comes from, to editors", async () => {
      const analyzer = createAnalyzer(
        page(`<List items={users}><Item:Component><span title={item.id} /></Item:Component></List>`),
      )

      await analyzer.analyze()

      const item = analyzer
        .getStateScopes()
        .get(joinStateScopeKey("Page", "List", "Item"))
        ?.find((slot) => slot.name === "item")

      expect(formatTypeFact(item!.type)).toBe("{ id: number; fullname: string; tags: string[] }")
      expect(item!.origins).toEqual(["given by <List> to Item as item"])
      expect(item!.docs).toContain("both ways")
    })
  })

  describe("given a component put in an Item's place by name", () => {
    it("then accepts one declaring what the item is given", async () => {
      expect(
        await diagnose(
          page(`<List items={users} Item:Component="UserRow" />`),
          template("UserRow", `<span title={item.fullname} />`, `{ item: { id: number; fullname: string } }`),
        ),
      ).toEqual([])
    })

    it("then reports one declaring a type the item does not suit", async () => {
      expect(
        await diagnose(
          page(`<List items={users} Item:Component="BadRow" />`),
          template("BadRow", `<span />`, `{ item: string }`),
        ),
      ).toEqual([{ code: "HX_ANALYZER_0105", file: "Page.hxm", subject: "Item:Component" }])
    })

    it("then types what one declaring nothing receives, as its state", async () => {
      expect(
        await diagnose(
          page(`<List items={users} Item:Component="PlainRow" Item:selected={true} />`),
          template("PlainRow", `<span title={item.fullnme} /><span title={selected.value} />`),
        ),
      ).toEqual([
        { code: "HX_ANALYZER_0111", file: "PlainRow.hxm", subject: "item.fullnme" },
        { code: "HX_ANALYZER_0111", file: "PlainRow.hxm", subject: "selected.value" },
      ])
    })
  })

  describe("given properties reaching a component through templates", () => {
    it("then types its state from them, however deep they reach", async () => {
      expect(
        await diagnose(
          template("Badge", `<span title={label.size} />`),
          template("Card", `<Badge name="badge" />`),
          template("Shell", `<Card name="card" />`),
          template("Page", `<Shell card.badge:label="Hi" />`),
        ),
      ).toEqual([{ code: "HX_ANALYZER_0111", file: "Badge.hxm", subject: "label.size" }])
    })

    it("then types what a converter gives, not what it converts", async () => {
      expect(
        await diagnose(template("Badge", `<span title={label.length} />`), page(`<Badge label={users | Count} />`)),
      ).toEqual([{ code: "HX_ANALYZER_0111", file: "Badge.hxm", subject: "label.length" }])
    })

    it("then checks a declared property against the state given to it", async () => {
      expect(
        await diagnose(
          page(`<UserRow item={users} />`),
          template("UserRow", `<span />`, `{ item: { id: number; fullname: string } }`),
        ),
      ).toEqual([{ code: "HX_ANALYZER_0105", file: "Page.hxm", subject: "users" }])
    })
  })

  describe("given state an action writes", () => {
    it("then types it as the action's parameter", async () => {
      expect(
        await diagnose(
          template("Page", `<Execute action="Load" id={1} profile={profile} /><span title={profile.nme} />`),
        ),
      ).toEqual([{ code: "HX_ANALYZER_0111", file: "Page.hxm", subject: "profile.nme" }])
    })
  })

  describe("given a programmatic component's props type holding a function deep inside", () => {
    it("then reports it where TypeScript declares it, the props type's own file", async () => {
      const types = path.join(root, "chartTypes.ts")

      fs.writeFileSync(types, `export interface ChartProps {\n  settings: {\n    draw: () => void\n  }\n}\n`)
      fs.writeFileSync(
        path.join(root, "Chart.ts"),
        `import { Component } from "./bases"
         import type { ChartProps } from "./chartTypes"
         export class Chart extends Component<ChartProps> {
           static readonly hxName = "Chart"
         }`,
      )

      const result = await createAnalyzer().analyze()

      fs.rmSync(types)
      fs.rmSync(path.join(root, "Chart.ts"))

      expect(
        result.map(({ code, file, subject, line, character, message }) => ({
          code,
          file,
          subject,
          line,
          character,
          message,
        })),
      ).toEqual([
        {
          code: "HX_ANALYZER_0101",
          file: jasmine.stringMatching(/chartTypes\.ts$/) as unknown as string,
          subject: "draw",
          line: 2,
          character: 4,
          message: jasmine.stringContaining("'settings.draw'") as unknown as string,
        },
      ])
    })
  })

  describe("given a props type holding a function deep inside", () => {
    it("then reports it by its path", async () => {
      const result = await createAnalyzer(template("Chart", `<span />`, `{ settings: { draw: () => void } }`)).analyze()

      expect(result.map(({ code, message }) => ({ code, message }))).toEqual([
        { code: "HX_ANALYZER_0101", message: jasmine.stringContaining("'settings.draw'") as unknown as string },
      ])
    })
  })

  describe("given a template's parts", () => {
    it("then lists what each is given, typed, for the package's manifest", async () => {
      const analyzer = createAnalyzer(page(`<List name="rows" items={users} />`))

      await analyzer.analyze()

      const [rows] = analyzer.getTemplateParts().get(path.join(root, "Page.hxm"))!

      expect(rows.name).toBe("rows")
      expect(formatTypeFact(rows.props![0])).toBe("{ id: number; fullname: string; tags: string[] }[]")
    })
  })
})
