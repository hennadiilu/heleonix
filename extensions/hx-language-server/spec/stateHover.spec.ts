import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { MarkupContent } from "vscode-languageserver"
import type { Hover } from "vscode-languageserver"
import { TextDocument } from "vscode-languageserver-textdocument"
import { Analyzer } from "@heleonix/hx-analyzer"
import { EXT_CONFIG, EXT_TEMPLATE, type IMetaDocument } from "@heleonix/hx-language"
import { DefinitionRegistry } from "../src/sources/DefinitionRegistry"
import { WorkspaceDefinitionSource } from "../src/sources/WorkspaceDefinitionSource"
import { ComponentLanguageService } from "../src/languages/component/ComponentLanguageService"
import { readAnalyzerSnapshot } from "../src/analysis/readAnalyzerSnapshot"
import type { ILanguageContext } from "../src/languages/ILanguageContext"

const PAGE = `<Component>
  <List items={#Data.users}>
    <Item:Component>
      <span title={item.full|name} />
      <span>{ite|m}</span>
      <Update property="item.ful|lname" value={item.fullname} />
    </Item:Component>
  </List>
</Component>
`

const DATA = `{ "users": [{ "id": 1, "fullname": "Ann" }] }`

describe("state in a template, as editors show it", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hx-state-hover-"))
  const pagePath = path.join(root, "Page.hxm")
  let context: ILanguageContext

  beforeAll(async () => {
    const source = PAGE.replaceAll("|", "")

    fs.writeFileSync(pagePath, source)
    fs.writeFileSync(path.join(root, "Data.hxc"), DATA)

    const registry = new DefinitionRegistry()

    registry.register(new WorkspaceDefinitionSource([root], new Set()))
    await registry.rebuild()

    const analyzer = new Analyzer()

    analyzer.addMeta(
      JSON.parse(fs.readFileSync(path.resolve("../../runtime/hx-core/hx.meta.json"), "utf8")) as IMetaDocument,
    )
    analyzer.addMeta({ schemaVersion: 1, components: [{ name: "span", dimension: {}, open: true }] })
    analyzer.setFile({ path: pagePath, ext: EXT_TEMPLATE, name: "Page", dimension: {}, source })
    analyzer.setFile({ path: path.join(root, "Data.hxc"), ext: EXT_CONFIG, name: "Data", dimension: {}, source: DATA })
    await analyzer.analyze()

    context = {
      index: registry.getIndex(),
      unusedEntrySeverity: undefined,
      ...readAnalyzerSnapshot(analyzer),
    }
  })

  afterAll(() => {
    fs.rmSync(root, { recursive: true, force: true })
  })

  // The n-th `|` in PAGE marks the position.
  function locate(marker: number): { doc: TextDocument; offset: number } {
    let offset = -1

    for (let i = 0; i <= marker; i++) {
      offset = PAGE.indexOf("|", offset + 1)
    }

    const text = PAGE.replaceAll("|", "")
    const doc = TextDocument.create(pathToFileURL(pagePath).href, "heleonix-hx-component", 1, text)

    return { doc, offset: offset - marker }
  }

  function hover(marker: number): string | undefined {
    const { doc, offset } = locate(marker)
    const result: Hover | null = new ComponentLanguageService().hover(doc, doc.positionAt(offset), context)

    return (result?.contents as MarkupContent | undefined)?.value
  }

  describe("given the cursor on a member of a list's item", () => {
    it("then shows the member's type, the item's being an element of the list's items", () => {
      expect(hover(0)).toContain("**`item.fullname: string`**")
    })
  })

  describe("given the cursor on the item itself", () => {
    it("then shows its type, its docs and where its type comes from", () => {
      const shown = hover(1)

      expect(shown).toContain("**`item: { id: number; fullname: string }`**")
      expect(shown).toContain("both ways")
      expect(shown).toContain("- given by <List> to Item as item")
    })
  })

  describe("given the cursor in a path a statement's contract declares", () => {
    it("then shows that path's type", () => {
      expect(hover(2)).toContain("**`item.fullname: string`**")
    })
  })

  describe("given a dot after the item", () => {
    it("then completes the item's members", () => {
      const text = PAGE.replaceAll("|", "").replace("{item.fullname} />", "{item.} />")
      const offset = text.indexOf("{item.}") + "{item.".length
      const doc = TextDocument.create(pathToFileURL(pagePath).href, "heleonix-hx-component", 1, text)
      const labels = new ComponentLanguageService()
        .complete(doc, doc.positionAt(offset), context)
        .map((item) => item.label)
        .sort()

      expect(labels).toEqual(["fullname", "id"])
    })
  })
})
