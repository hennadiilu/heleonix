import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { CompletionItemKind } from "vscode-languageserver"
import type { CompletionItem, TextEdit } from "vscode-languageserver"
import { TextDocument } from "vscode-languageserver-textdocument"
import { ComponentLanguageService } from "../src/languages/component/ComponentLanguageService"
import { createAnalyzedContext } from "./analyzedContext"
import type { ILanguageContext } from "../src/languages/ILanguageContext"

const APP = `<Component><Page title={heading} count={total} /></Component>\n`

const CARD = `<Component><button name="close" /></Component>\n`

const PAGE = `<Component>
  <Card name="card" caption={title} />
  <Update property="count" value={1} />
  <OnUpdating property="title"><Update property="card:caption" value={title} /></OnUpdating>
</Component>
`

describe("completing the property an <Update> writes or an <OnUpdating> handles", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hx-updated-properties-"))
  const pagePath = path.join(root, "Page.hxm")
  let context: ILanguageContext

  beforeAll(async () => {
    fs.writeFileSync(path.join(root, "App.hxm"), APP)
    fs.writeFileSync(path.join(root, "Card.hxm"), CARD)
    fs.writeFileSync(pagePath, PAGE)
    context = await createAnalyzedContext(root)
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

  for (const [tag, before] of [
    ["Update", `<Update property="count"`],
    ["OnUpdating", `<OnUpdating property="title"`],
  ]) {
    describe(`given the property of an <${tag}>`, () => {
      function writing(property: string): string {
        return PAGE.replace(before, before.replace(/"[^"]*"$/, `"${property}"`))
      }

      // A pattern also names controls by their tags and by wildcards.
      const isPattern = tag === "OnUpdating"

      it("then offers the template's properties and its controls", () => {
        expect(collectLabels(writing("|"))).toEqual([
          ...(isPattern ? ["*", "**", "Card", "OnUpdating", "Update"] : []),
          "card",
          "count",
          "title",
        ])
      })

      it("then completes a control with the separator its properties follow, offering them next", () => {
        const item = complete(writing("|")).find((candidate) => candidate.label === "card")

        expect((item?.textEdit as TextEdit).newText).toBe("card:")
        expect(item?.command?.command).toBe("editor.action.triggerSuggest")
        expect(item?.kind).toBe(CompletionItemKind.Variable)
      })

      it("then offers the properties of a control after its name", () => {
        const items = complete(writing("card:|"))

        expect(items.map((item) => item.label)).toEqual(["caption"])
        expect(items[0].kind).toBe(CompletionItemKind.Field)
      })

      it("then offers the controls of a control after a dot", () => {
        expect(collectLabels(writing("card.|"))).toEqual([...(isPattern ? ["*", "**", "button"] : []), "close"])
      })
    })
  }

  describe("given a pattern of tags and wildcards an <OnUpdating> handles", () => {
    function writing(property: string): string {
      return PAGE.replace(`<OnUpdating property="title"`, `<OnUpdating property="${property}"`)
    }

    it("then offers the properties of every component a tag reaches", () => {
      expect(collectLabels(writing("Card:|"))).toEqual(["caption"])
    })

    it("then offers the controls of the components a wildcard reaches", () => {
      expect(collectLabels(writing("*.|"))).toEqual(["*", "**", "button", "close"])
    })

    it("then offers the template's own properties with those of every control after '**'", () => {
      expect(collectLabels(writing("**:|"))).toEqual(jasmine.arrayContaining(["caption", "count", "title"]))
    })
  })
})
