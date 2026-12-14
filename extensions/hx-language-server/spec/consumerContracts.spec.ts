import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
import type { CompletionItem } from "vscode-languageserver"
import { TextDocument } from "vscode-languageserver-textdocument"
import type { IMemberType } from "@heleonix/hx-analyzer"
import type { IMetaDocument, MemberRole } from "@heleonix/hx-language"
import { collectEventPaths } from "../src/languages/component/collectEventPaths"
import { indexByName } from "../src/languages/component/componentInfoLookup"
import { ComponentLanguageService } from "../src/languages/component/ComponentLanguageService"
import { createAnalyzedContext } from "./analyzedContext"
import type { ILanguageContext } from "../src/languages/ILanguageContext"

const APP = `<Component><Page heading={title} /></Component>\n`

const PAGE = `<Component>
  <button name="add" />
  <Emit signal="pinged" level={heading} />
  <Watch target="heading" />
  <OnNotice notice="pinged" />
</Component>
`

function createMember(name: string, role: MemberRole): IMemberType {
  return { name, optional: false, kind: "string", role }
}

// Components a project writes itself: the editor knows them only by their contracts.
const CONTRACTS: IMetaDocument = {
  schemaVersion: 1,
  components: [
    { name: "Emit", dimension: {}, open: true, props: [createMember("signal", "eventName")] },
    { name: "Watch", dimension: {}, props: [createMember("target", "statePath")] },
    { name: "OnNotice", dimension: {}, props: [createMember("notice", "eventPath")] },
    { name: "button", dimension: {}, open: true },
  ],
}

describe("components a project writes, with roles in their contracts", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hx-consumer-contracts-"))
  const pagePath = path.join(root, "Page.hxm")
  let context: ILanguageContext

  beforeAll(async () => {
    fs.writeFileSync(path.join(root, "App.hxm"), APP)
    fs.writeFileSync(pagePath, PAGE)
    context = await createAnalyzedContext(root, [CONTRACTS])
  })

  afterAll(() => {
    fs.rmSync(root, { recursive: true, force: true })
  })

  function complete(text: string): CompletionItem[] {
    const offset = text.indexOf("|")
    const doc = TextDocument.create(pathToFileURL(pagePath).href, "heleonix-hx-component", 1, text.replace("|", ""))

    return new ComponentLanguageService().complete(doc, doc.positionAt(offset), context)
  }

  function collectLabels(text: string): string[] {
    return complete(text)
      .map((item) => item.label)
      .sort()
  }

  it("then completes the path a `StatePath` property names, an event the template raises among its state", () => {
    expect(collectLabels(PAGE.replace(`target="heading"`, `target="|"`))).toEqual(["add", "heading", "pinged"])
  })

  it("then completes the event an `EventPath` property handles, the one an `EventName` property raises included", () => {
    expect(collectLabels(PAGE.replace(`notice="pinged"`, `notice="|"`))).toEqual(["pinged"])
  })

  it("then offers the event an `EventName` property raises, with its payload fields, as reads in the template", () => {
    expect(collectLabels(PAGE.replace("level={heading}", "level={|}"))).toEqual(
      jasmine.arrayContaining(["pinged", "pinged.level"]),
    )
  })

  it("then derives the events from the contracts it is given, never from a tag name", () => {
    expect(collectEventPaths("Page", indexByName(context.components))).toEqual(["pinged", "pinged.level"])
  })
})
