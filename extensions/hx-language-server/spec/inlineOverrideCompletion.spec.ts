import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
import type { CompletionItem } from "vscode-languageserver"
import { TextDocument } from "vscode-languageserver-textdocument"
import { Analyzer } from "@heleonix/hx-analyzer"
import { EXT_TEMPLATE, type IMetaDocument } from "@heleonix/hx-language"
import { DefinitionRegistry } from "../src/sources/DefinitionRegistry"
import { WorkspaceDefinitionSource } from "../src/sources/WorkspaceDefinitionSource"
import { ComponentLanguageService } from "../src/languages/component/ComponentLanguageService"
import { readAnalyzerSnapshot } from "../src/analysis/readAnalyzerSnapshot"
import type { ILanguageContext } from "../src/languages/ILanguageContext"

const PAGE = `<Component>
  <input name="draftInput" input.target.value={todos} />
  <List items={todos} key="id" Item:todos={todos} Item:selected={selectedId}>
    <Item:Component>
      <span name="position">{index}</span>
      <input name="title" value={ITEM} />
      <Update property="PATH" value={1} />
    </Item:Component>
  </List>
  <Panel><heading:Component><span title={HEADING} /></heading:Component></Panel>
  <span title={OUTER} />
</Component>
`

const PANEL = `<Component><span name="heading" /></Component>\n`

describe("completing inside an inline override", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hx-inline-override-completion-"))
  const pagePath = path.join(root, "Page.hxm")
  let context: ILanguageContext

  beforeAll(async () => {
    fs.writeFileSync(pagePath, PAGE)
    fs.writeFileSync(path.join(root, "Panel.hxm"), PANEL)

    const registry = new DefinitionRegistry()

    registry.register(new WorkspaceDefinitionSource([root], new Set()))
    await registry.rebuild()

    const analyzer = new Analyzer()

    analyzer.addMeta(
      JSON.parse(fs.readFileSync(path.resolve("../../runtime/hx-core/hx.meta.json"), "utf8")) as IMetaDocument,
    )
    analyzer.addMeta({
      schemaVersion: 1,
      components: ["span", "input"].map((name) => ({ name, dimension: {}, open: true })),
    })
    analyzer.setFile({
      path: pagePath,
      ext: EXT_TEMPLATE,
      name: "Page",
      dimension: {},
      source: PAGE.replace(/ITEM|PATH|HEADING|OUTER/g, "item"),
    })
    analyzer.setFile({
      path: path.join(root, "Panel.hxm"),
      ext: EXT_TEMPLATE,
      name: "Panel",
      dimension: {},
      source: PANEL,
    })
    await analyzer.analyze()

    context = { index: registry.getIndex(), unusedEntrySeverity: undefined, ...readAnalyzerSnapshot(analyzer) }
  })

  afterAll(() => {
    fs.rmSync(root, { recursive: true, force: true })
  })

  function complete(marker: string): CompletionItem[] {
    const offset = PAGE.indexOf(marker)
    const text = PAGE.split(marker).join("")
    const doc = TextDocument.create(pathToFileURL(pagePath).href, "heleonix-hx-component", 1, text)

    return new ComponentLanguageService().complete(doc, doc.positionAt(offset), context)
  }

  function collectLabels(marker: string): string[] {
    return complete(marker)
      .map((item) => item.label)
      .sort()
  }

  describe("given a List's Item:Component", () => {
    it("then offers the Item's contract, the List's Item: properties and the template's own controls", () => {
      expect(collectLabels("ITEM")).toEqual(["index", "isSelected", "item", "position", "selected", "title", "todos"])
    })

    it("then documents what the Item's contract documents", () => {
      const item = complete("ITEM").find((candidate) => candidate.label === "item")

      expect(item?.documentation).toEqual(jasmine.objectContaining({ value: jasmine.stringContaining("both ways") }))
    })

    it("then offers the same as the property a statement in it writes", () => {
      expect(collectLabels("PATH")).toEqual(["index", "isSelected", "item", "position", "selected", "title", "todos"])
    })
  })

  describe("given an override standing in for a control", () => {
    it("then offers neither that control's contract nor the enclosing template's state", () => {
      expect(collectLabels("HEADING")).toEqual([])
    })
  })

  describe("given the enclosing template, outside the override", () => {
    it("then offers its own state and controls, not the item's", () => {
      expect(collectLabels("OUTER")).toEqual(["draftInput", "todos"])
    })
  })
})
