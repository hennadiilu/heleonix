import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
import type { CompletionItem, MarkupContent, TextEdit } from "vscode-languageserver"
import { TextDocument } from "vscode-languageserver-textdocument"
import { EXT_STYLE } from "@heleonix/hx-language"
import type { IMetaDocument } from "@heleonix/hx-language"
import { StylingLanguageService } from "../src/languages/styling/StylingLanguageService"
import type { ILanguageContext } from "../src/languages/ILanguageContext"
import { createAnalyzedContext } from "./analyzedContext"

const CARD = `<Component><button name="close" /><Raise event="opened" /></Component>\n`

const FORM = `<Component>
  <button name="save" />
  <Card name="card" caption={title} />
  <Update property="count" value={1} />
  <Raise event="saved" />
</Component>
`

// An element's contract, as a manifest delivers it.
const CONTRACTS: IMetaDocument = {
  schemaVersion: 1,
  components: [
    {
      name: "button",
      dimension: {},
      open: true,
      events: [
        { name: "click", optional: true, kind: "object" },
        { name: "input", optional: true, kind: "object" },
      ],
    },
  ],
}

// The builtin pulse qualifiers reach editors through hx-core's manifest, as every consumer gets them.
describe("completing the arguments of the builtin pulse qualifiers in a style", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hx-pulse-qualifiers-"))
  const stylePath = path.join(root, "Form.hxs")
  const service = new StylingLanguageService("style", EXT_STYLE)
  let context: ILanguageContext

  beforeAll(async () => {
    fs.writeFileSync(path.join(root, "Card.hxm"), CARD)
    fs.writeFileSync(path.join(root, "Form.hxm"), FORM)
    context = await createAnalyzedContext(root, [CONTRACTS])
  })

  afterAll(() => {
    fs.rmSync(root, { recursive: true, force: true })
  })

  function createDocument(text: string): { doc: TextDocument; offset: number } {
    const offset = text.indexOf("§")
    const doc = TextDocument.create(pathToFileURL(stylePath).href, "heleonix-hx-style", 1, text.replace("§", ""))

    return { doc, offset }
  }

  function complete(text: string): CompletionItem[] {
    const { doc, offset } = createDocument(text)

    return service.complete(doc, doc.positionAt(offset), context)
  }

  function collectLabels(text: string): string[] {
    return complete(text)
      .map((item) => item.label)
      .sort()
  }

  it("then offers both among the qualifier names", () => {
    expect(collectLabels("@hx-§")).toEqual(jasmine.arrayContaining(["on-raising", "on-updating"]))
  })

  describe("given the event of @hx-on-raising", () => {
    it("then offers the template's own events and the controls raising any", () => {
      expect(collectLabels("@hx-on-raising(event: §")).toEqual(["card", "save", "saved"])
    })

    it("then completes a control with the separator its events follow", () => {
      const item = complete("@hx-on-raising(event: §").find((candidate) => candidate.label === "save")

      expect((item?.textEdit as TextEdit).newText).toBe("save:")
    })

    it("then offers a control's events after its name, replacing only what is typed after the separator", () => {
      const items = complete("@hx-on-raising(event: save:cl§")
      const edit = items.find((item) => item.label === "click")?.textEdit as TextEdit

      expect(items.map((item) => item.label).sort()).toEqual(["click", "input"])
      expect(edit.range.start.character).toBe(edit.range.end.character - 2)
    })

    it("then offers the events at the end of a path of controls", () => {
      expect(collectLabels("@hx-on-raising(event: card.close:§")).toEqual(["click", "input"])
    })
  })

  // The template's state is what it writes - an <Update>'s path, a raised event - as for `<OnUpdating property>`.
  describe("given the property of @hx-on-updating", () => {
    it("then offers the template's state and its controls", () => {
      expect(collectLabels("@hx-on-updating(property: §")).toEqual(["card", "count", "save", "saved"])
    })

    it("then offers the state of a control after its name", () => {
      expect(collectLabels("@hx-on-updating(property: card:§")).toEqual(["caption", "opened"])
    })
  })

  it("then types an argument as the role its static text names", () => {
    const { doc, offset } = createDocument("@hx-on-ra§ising(event: saved) {}")
    const hover = service.hover(doc, doc.positionAt(offset), context)
    const names = complete("@hx-on-updating(§")

    expect((hover?.contents as MarkupContent).value).toContain("@hx-on-raising(event: EventPath)")
    expect(names.map((item) => [item.label, (item.documentation as MarkupContent).value])).toEqual([
      ["property", "property: StatePath"],
    ])
  })
})
