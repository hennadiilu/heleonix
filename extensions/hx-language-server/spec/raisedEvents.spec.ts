import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { TextDocument } from "vscode-languageserver-textdocument"
import { ComponentLanguageService } from "../src/languages/component/ComponentLanguageService"
import { createAnalyzedContext } from "./analyzedContext"
import type { ILanguageContext } from "../src/languages/ILanguageContext"
import { indexByName } from "../src/languages/component/componentInfoLookup"
import { collectEventPaths } from "../src/languages/component/collectEventPaths"

const FORM = `<Component>
  <input name="title" input.target.value={draft} />
  <div>
    <If value={draft}><Raise name="saver" event="saved" id={draft} source="toolbar" /></If>
  </div>
  <Raise name="dynamic" event={eventName} />
  <span title={saver:id} />
</Component>
`

const CARD = `<Component><Raise event="opened" by={by} /><span title={opened.by} /></Component>\n`

const PAGE = `<Component><Card name="card" by="page" /><span title={card:opened.by} /></Component>\n`

describe("events raised by <Raise> in the workspace index", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hx-raised-events-"))
  const formPath = path.join(root, "Form.hxm")
  const pagePath = path.join(root, "Page.hxm")
  let context: ILanguageContext

  beforeAll(async () => {
    fs.writeFileSync(formPath, FORM)
    fs.writeFileSync(path.join(root, "Card.hxm"), CARD)
    fs.writeFileSync(pagePath, PAGE)
    context = await createAnalyzedContext(root)
  })

  afterAll(() => {
    fs.rmSync(root, { recursive: true, force: true })
  })

  function createDoc(filePath: string, text: string): TextDocument {
    return TextDocument.create(pathToFileURL(filePath).href, "heleonix-hx-component", 1, text)
  }

  function collectLabels(filePath: string, text: string): string[] {
    const offset = text.indexOf("|")
    const doc = createDoc(filePath, text.replace("|", ""))

    return new ComponentLanguageService()
      .complete(doc, doc.positionAt(offset), context)
      .map((item) => item.label)
      .sort()
  }

  it("then records the event and payload fields of a named Raise, however deeply nested, on the component it stands in", () => {
    expect(collectEventPaths("Form", indexByName(context.components))).toEqual(["saved", "saved.id", "saved.source"])
  })

  it("then records those of an unnamed Raise the same way", () => {
    expect(collectEventPaths("Card", indexByName(context.components))).toEqual(["opened", "opened.by"])
  })

  it("then completes the paths raised in a template as reads inside it", () => {
    expect(collectLabels(formPath, FORM.replace("{saver:id}", "{|}"))).toEqual(
      jasmine.arrayContaining(["saved", "saved.id", "saved.source"]),
    )
  })

  it("then completes the properties of a named Raise after its name, not the events it raises", () => {
    const labels = collectLabels(formPath, FORM.replace("{saver:id}", "{saver:|}"))

    expect(labels).toEqual(jasmine.arrayContaining(["event", "id", "source"]))
    expect(labels).not.toContain("saved")
  })

  it("then completes the raised events as captures where the component is used", () => {
    expect(collectLabels(pagePath, `<Component><Card |</Component>`)).toEqual(
      jasmine.arrayContaining(["opened", "opened.by"]),
    )
  })

  it("then completes them as reads of that component", () => {
    expect(collectLabels(pagePath, PAGE.replace("{card:opened.by}", "{card:|}"))).toEqual(
      jasmine.arrayContaining(["opened", "opened.by"]),
    )
  })
})
