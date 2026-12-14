import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { CompletionItemKind } from "vscode-languageserver"
import type { CompletionItem, MarkupContent, TextEdit } from "vscode-languageserver"
import { TextDocument } from "vscode-languageserver-textdocument"
import type { IMemberType } from "@heleonix/hx-analyzer"
import type { IMetaDocument } from "@heleonix/hx-language"
import { ComponentLanguageService } from "../src/languages/component/ComponentLanguageService"
import type { ILanguageContext } from "../src/languages/ILanguageContext"
import { createAnalyzedContext } from "./analyzedContext"

const CARD = `<Component><button name="close" /><Raise event="opened" by={by} /></Component>\n`

const PAGE = `<Component>
  <button name="add" />
  <Card name="card" />
  <Raise event="saved" id={id} />
  <Raise name="logger" event="logged" />
  <OnRaising event="saved"><Raise event="handled" x={add:click.clientX} /></OnRaising>
</Component>
`

function createEvent(name: string, docs?: string): IMemberType {
  const event: IMemberType = { name, optional: true, kind: "object" }

  if (docs) {
    event.docs = docs
  }

  return event
}

const click = createEvent("click", "A pointing device button has been pressed and released on an element.")

const input = createEvent("input")

// An element's contract and the events a template's header declares, as manifests deliver them.
const CONTRACTS: IMetaDocument = {
  schemaVersion: 1,
  components: [
    {
      name: "button",
      dimension: {},
      open: true,
      props: [{ name: "type", optional: true, kind: "unknown" }],
      events: [click, input],
    },
    { name: "Card", dimension: {}, events: [createEvent("closed")] },
  ],
}

describe("completing the event an <OnRaising> handles", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hx-handled-events-"))
  const pagePath = path.join(root, "Page.hxm")
  let context: ILanguageContext

  beforeAll(async () => {
    fs.writeFileSync(path.join(root, "Card.hxm"), CARD)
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

  function handling(event: string): string {
    return PAGE.replace(`<OnRaising event="saved">`, `<OnRaising event="${event}">`)
  }

  it("then offers the template's own events and the controls raising any, not the payload fields", () => {
    expect(collectLabels(handling("|"))).toEqual([
      "*",
      "**",
      "Card",
      "add",
      "button",
      "card",
      "handled",
      "logged",
      "saved",
    ])
  })

  it("then completes a control with the separator its events follow, offering them next", () => {
    const item = complete(handling("|")).find((candidate) => candidate.label === "add")

    expect((item?.textEdit as TextEdit).newText).toBe("add:")
    expect(item?.command?.command).toBe("editor.action.triggerSuggest")
    expect(item?.kind).toBe(CompletionItemKind.Variable)
  })

  it("then offers the events of an element after its name, with their docs", () => {
    const items = complete(handling("add:|"))

    expect(items.map((item) => item.label).sort()).toEqual(["click", "input"])
    expect(items.every((item) => item.kind === CompletionItemKind.Event)).toBeTrue()
    expect((items.find((item) => item.label === "click")?.documentation as MarkupContent).value).toContain(
      "pressed and released",
    )
  })

  it("then offers the events a template declares and those it raises after a control using it", () => {
    expect(collectLabels(handling("card:|"))).toEqual(["closed", "opened"])
  })

  it("then offers the controls of a control after a dot", () => {
    const items = complete(handling("card.|"))

    expect(items.map((item) => item.label)).toEqual(["close", "button", "*", "**"])
    expect((items[0].textEdit as TextEdit).newText).toBe("close:")
  })

  it("then offers the events at the end of a path of controls", () => {
    expect(collectLabels(handling("card.close:|"))).toEqual(["click", "input"])
  })

  it("then replaces only what is typed after the separator", () => {
    const text = handling("add:cl|")
    const item = complete(text).find((candidate) => candidate.label === "click")
    const edit = item?.textEdit as TextEdit

    expect(edit.range.start.character).toBe(edit.range.end.character - 2)
  })

  it("then completes a tag with the separator its events follow, offering the events of every component of it", () => {
    const item = complete(handling("|")).find((candidate) => candidate.label === "button")

    expect((item?.textEdit as TextEdit).newText).toBe("button:")
    expect(item?.kind).toBe(CompletionItemKind.Class)
    expect(collectLabels(handling("button:|"))).toEqual(["click", "input"])
  })

  it("then offers the events of every control ** reaches, at any level", () => {
    expect(collectLabels(handling("**.button:|"))).toEqual(["click", "input"])
    expect(collectLabels(handling("**:|"))).toEqual(jasmine.arrayContaining(["click", "closed", "opened", "saved"]))
  })

  it("then offers the tags and controls a wildcard reaches", () => {
    expect(collectLabels(handling("*.|"))).toEqual(["*", "**", "button", "close"])
  })
})

describe("completing the events of an element elsewhere", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hx-element-events-"))
  const pagePath = path.join(root, "Page.hxm")
  let context: ILanguageContext

  beforeAll(async () => {
    fs.writeFileSync(path.join(root, "Card.hxm"), CARD)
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

  it("then offers them inside its tag as events, apart from its properties", () => {
    const items = complete(`<Component><button |</Component>`)

    expect(items.find((item) => item.label === "click")?.kind).toBe(CompletionItemKind.Event)
    expect(items.find((item) => item.label === "type")?.kind).toBe(CompletionItemKind.Property)
    expect(items.filter((item) => item.label === "click").length).toBe(1)
  })

  it("then offers them as reads of a named element", () => {
    const labels = complete(PAGE.replace("{add:click.clientX}", "{add:|}")).map((item) => item.label)

    expect(labels).toEqual(jasmine.arrayContaining(["click", "input"]))
  })
})
