import { TextDocument } from "vscode-languageserver-textdocument"
import type { MarkupContent } from "vscode-languageserver"
import { EXT_STYLE, EXT_THEME } from "@heleonix/hx-language"
import { DefinitionIndex } from "../src/index/DefinitionIndex"
import { createEmptyContribution } from "../src/index/createEmptyContribution"
import { joinCompositeKey } from "../src/index/joinCompositeKey"
import { StylingLanguageService } from "../src/languages/styling/StylingLanguageService"
import type { ILanguageContext } from "../src/languages/ILanguageContext"

function createIndex(): DefinitionIndex {
  const contribution = createEmptyContribution()

  contribution.references.dictionary = { Labels: ["primary", "title"] }
  contribution.references.config = { Layout: ["gap", "density"] }
  contribution.entryDocs.dictionary = { [joinCompositeKey("Labels", "title")]: { summary: "The card title." } }

  return new DefinitionIndex([contribution])
}

function createContext(): ILanguageContext {
  return {
    index: createIndex(),
    unknownReferenceSeverity: undefined,
    unusedEntrySeverity: undefined,
    converters: [],
    actions: [],
    components: [],
    themeTokens: new Map([["Colors.primary", "#0f62fe"]]),
    qualifiers: [],
    controlNames: new Map(),
  } as unknown as ILanguageContext
}

const style = new StylingLanguageService("style", EXT_STYLE)
const theme = new StylingLanguageService("theme", EXT_THEME)

function parseCursor(text: string, uri = "file:///Card.hxs"): { doc: TextDocument; offset: number } {
  const offset = text.indexOf("|")

  return { doc: TextDocument.create(uri, "hxs", 1, text.replace("|", "")), offset }
}

function collectLabels(service: StylingLanguageService, text: string): string[] {
  const { doc, offset } = parseCursor(text)

  return service
    .complete(doc, doc.positionAt(offset), createContext())
    .map((item) => item.label)
    .sort()
}

function getHoverText(text: string): string | undefined {
  const { doc, offset } = parseCursor(text)
  const hover = style.hover(doc, doc.positionAt(offset), createContext())

  return hover ? (hover.contents as MarkupContent).value : undefined
}

describe("StylingLanguageService dictionary and config references", () => {
  describe("completion", () => {
    it("then completes dictionary names after `{@` in a declaration value", () => {
      expect(collectLabels(style, "content: {@|}")).toEqual(["Labels"])
    })

    it("then completes a dictionary's entries after the separator", () => {
      expect(collectLabels(style, "content: {@Labels.|}")).toEqual(["primary", "title"])
    })

    it("then completes config names and entries after `{#`", () => {
      expect(collectLabels(style, "gap: {#|}")).toEqual(["Layout"])
      expect(collectLabels(style, "gap: {#Layout.de|}")).toEqual(["density", "gap"])
    })

    it("then completes inside a qualifier argument", () => {
      expect(collectLabels(style, "@hx-if(value: {variant}, is: {@Labels.|}) {}")).toEqual(["primary", "title"])
    })

    it("then completes inside a media query, parenthesized or not", () => {
      expect(collectLabels(style, "@media (max-width: {#Layout.|}) {}")).toEqual(["density", "gap"])
      expect(collectLabels(style, "@media {@|} {}")).toEqual(["Labels"])
    })

    it("then completes inside a quoted value", () => {
      expect(collectLabels(style, "content: '{@|}';")).toEqual(["Labels"])
    })

    it("then offers nothing for a bare `@` or `#`, which begin an at-rule or a hex color", () => {
      expect(collectLabels(style, "@me|")).toEqual([])
      expect(collectLabels(style, "color: #ff|")).toEqual([])
    })

    it("then offers nothing inside a same-line block body", () => {
      expect(collectLabels(style, ":hover { @h|")).toEqual([])
    })

    it("then replaces only the typed segment", () => {
      const { doc, offset } = parseCursor("content: {@Labels.ti|}")
      const item = style.complete(doc, doc.positionAt(offset), createContext()).find((i) => i.label === "title")!
      const edit = item.textEdit as { range: { start: { character: number }; end: { character: number } } }

      expect(doc.getText().slice(edit.range.start.character, edit.range.end.character)).toBe("ti")
    })

    it("then still completes theme tokens", () => {
      expect(collectLabels(style, "color: {$|}")).toEqual(["Colors"])
    })

    it("then registers `@` and `#` as trigger characters for styles", () => {
      expect(style.completionTriggerCharacters).toEqual(jasmine.arrayContaining(["@", "#"]))
    })
  })

  describe("themes", () => {
    it("then do not offer dictionary or config references, which a theme cannot use", () => {
      expect(collectLabels(theme, "primary: {@|}")).toEqual([])
      expect(theme.completionTriggerCharacters).not.toContain("#")
    })
  })

  describe("hover", () => {
    it("then shows a dictionary entry's docs over its reference", () => {
      expect(getHoverText("content: {@Labels.ti|tle};")).toContain("The card title.")
    })

    it("then covers references in qualifier arguments", () => {
      expect(getHoverText("@hx-if(value: {v}, is: {@Labels.ti|tle}) {}")).toContain("@Labels.title")
    })

    it("then shows nothing for a commented-out reference", () => {
      expect(getHoverText("/* {@Labels.ti|tle} */")).toBeUndefined()
    })
  })
})
