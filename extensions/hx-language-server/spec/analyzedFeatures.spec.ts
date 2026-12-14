import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
import type { MarkupContent } from "vscode-languageserver"
import { TextDocument } from "vscode-languageserver-textdocument"
import { ComponentLanguageService } from "../src/languages/component/ComponentLanguageService"
import { DictionaryLanguageService } from "../src/languages/dictionary/DictionaryLanguageService"
import type { ILanguageContext } from "../src/languages/ILanguageContext"
import { describeCompiledComponents } from "../src/sources/describeCompiledComponents"
import { createAnalyzedContext } from "./analyzedContext"

const CARD = `<Component><span name="heading" /></Component>\n`

const PAGE = `<Component>
  <input input.target.value={draft} />
  <Card name="card" title={draft} />
  <span title={card:title} />
  <span>{@Messages.hello}</span>
</Component>
`

const MESSAGES = `{ "hello": "Hi {}" }`

describe("editor features read from the analyzer", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hx-analyzed-features-"))
  const pagePath = path.join(root, "Page.hxm")
  const messagesPath = path.join(root, "Messages.hxd")
  let context: ILanguageContext

  beforeAll(async () => {
    fs.writeFileSync(path.join(root, "Card.hxm"), CARD)
    fs.writeFileSync(pagePath, PAGE)
    fs.writeFileSync(messagesPath, MESSAGES)
    context = await createAnalyzedContext(root, [
      { schemaVersion: 1, components: ["span", "input"].map((name) => ({ name, dimension: {}, open: true })) },
    ])
  })

  afterAll(() => {
    fs.rmSync(root, { recursive: true, force: true })
  })

  function createDoc(filePath: string, text: string): TextDocument {
    return TextDocument.create(pathToFileURL(filePath).href, "heleonix-hx-component", 1, text)
  }

  describe("given the cursor on a control's property a template reads", () => {
    it("then shows the type the control is given it as", () => {
      const doc = createDoc(pagePath, PAGE)
      const hover = new ComponentLanguageService().hover(doc, doc.positionAt(PAGE.indexOf("card:title") + 6), context)

      expect((hover?.contents as MarkupContent).value).toContain("**`card:title: unknown`**")
    })
  })

  describe("given a dictionary entry's parameter being written", () => {
    it("then completes the state of the templates reading the entry, and their controls", () => {
      const doc = createDoc(messagesPath, MESSAGES)
      const labels = new DictionaryLanguageService()
        .complete(doc, doc.positionAt(MESSAGES.indexOf("{}") + 1), context)
        .map((item) => item.label)

      expect(labels).toEqual(jasmine.arrayContaining(["draft", "card"]))
    })
  })

  describe("given a template's syntax", () => {
    it("then reports a braced value that is no binding, and nothing about what references mean", () => {
      const text = `<Component><span title={a b} /><Nope title={@Missing.entry} /></Component>`
      const messages = new ComponentLanguageService()
        .diagnose(createDoc(pagePath, text))
        .map((diagnostic) => diagnostic.message)

      expect(messages).toEqual(["Invalid binding expression: 'a b'."])
    })

    it("then reports an inline override standing outside any usage", () => {
      const text = `<Component><Item:Component><span /></Item:Component></Component>`
      const messages = new ComponentLanguageService()
        .diagnose(createDoc(pagePath, text))
        .map((diagnostic) => diagnostic.message)

      expect(messages).toEqual(["An inline component override must be a child of a component usage."])
    })
  })

  describe("given compiled components a definition source delivers", () => {
    it("then describes those no manifest of theirs describes, for the analyzer", () => {
      const described = describeCompiledComponents(
        [
          { tag: "Remote", dimension: {}, children: [{ tag: "span", name: "label" }] },
          { tag: "Known", dimension: {}, children: [{ tag: "span" }] },
        ],
        [{ schemaVersion: 1, components: [{ name: "Known", dimension: {} }] }],
      )

      expect(described).toEqual([
        {
          schemaVersion: 1,
          components: [{ name: "Remote", dimension: {}, controls: ["label"], parts: [{ tag: "span", name: "label" }] }],
        },
      ])
    })
  })
})
