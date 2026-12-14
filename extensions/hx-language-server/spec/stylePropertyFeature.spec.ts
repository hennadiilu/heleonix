import { TextDocument } from "vscode-languageserver-textdocument"
import { EXT_STYLE, EXT_THEME } from "@heleonix/hx-language"
import type { IComponentInfo } from "@heleonix/hx-analyzer"
import { DefinitionIndex } from "../src/index/DefinitionIndex"
import { StylingLanguageService } from "../src/languages/styling/StylingLanguageService"
import type { ILanguageContext } from "../src/languages/ILanguageContext"

const components: IComponentInfo[] = [
  {
    name: "Card",
    open: false,
    events: [],
    members: [
      { name: "size", optional: false, kind: "number", docs: "The card size in px." },
      { name: "label", optional: true, kind: "string" },
    ],
  },
  {
    name: "Other",
    open: false,
    events: [],
    members: [{ name: "unrelated", optional: false, kind: "string" }],
  },
]

function createContext(): ILanguageContext {
  return {
    index: new DefinitionIndex([]),
    unusedEntrySeverity: undefined,
    converters: [],
    actions: [],
    components,
    themeTokens: new Map([["Colors.primary", "#0f62fe"]]),
    qualifiers: [],
    controlNames: new Map(),
    scopes: new Map(),
  } as unknown as ILanguageContext
}

function collectLabels(
  text: string,
  service = new StylingLanguageService("style", EXT_STYLE),
  uri = "file:///Card.hxs",
) {
  const offset = text.indexOf("|")
  const doc = TextDocument.create(uri, "hxs", 1, text.replace("|", ""))

  return service
    .complete(doc, doc.positionAt(offset), createContext())
    .map((item) => item.label)
    .sort()
}

describe("StylingLanguageService property completion", () => {
  describe("in a declaration value", () => {
    it("then completes the styled component's own properties right after `{`", () => {
      expect(collectLabels("width: {|}")).toEqual(["label", "size"])
    })

    it("then completes a partially typed property", () => {
      expect(collectLabels("width: {si|}px")).toEqual(["label", "size"])
    })

    it("then completes after earlier interpolations on the same line", () => {
      expect(collectLabels("margin: {$Colors.primary} {size}px {|}")).toEqual(["label", "size"])
    })

    it("then completes inside a function and inside a quoted string", () => {
      expect(collectLabels("width: calc({|} * 2)")).toEqual(["label", "size"])
      expect(collectLabels("content: 'Hi, {|}'")).toEqual(["label", "size"])
    })

    it("then completes in a declaration nested in a block on the same line", () => {
      expect(collectLabels(":hover { width: {|} }")).toEqual(["label", "size"])
    })

    it("then resolves the component from a dimensioned style file name", () => {
      expect(collectLabels("width: {|}", undefined, "file:///Card.dark.hxs")).toEqual(["label", "size"])
    })

    it("then documents each property", () => {
      const doc = TextDocument.create("file:///Card.hxs", "hxs", 1, "width: {}")
      const item = new StylingLanguageService("style", EXT_STYLE)
        .complete(doc, doc.positionAt(8), createContext())
        .find((i) => i.label === "size")!

      expect(item.documentation).toEqual(jasmine.objectContaining({ value: "The card size in px." }))
    })
  })

  describe("in a media query", () => {
    it("then completes properties inside the query's parentheses", () => {
      expect(collectLabels("@media (max-width: {|}px) { color: red; }")).toEqual(["label", "size"])
      expect(collectLabels("@media (max-width: 1px) and (min-width: {si|})")).toEqual(["label", "size"])
    })

    it("then completes in a media query nested in a block", () => {
      expect(collectLabels(":hover { @media (max-width: {|}) {} }")).toEqual(["label", "size"])
    })

    it("then offers nothing at the query's block brace, which is not a source", () => {
      expect(collectLabels("@media (max-width: 1px) {|}")).toEqual([])
      expect(collectLabels("@media {|}")).toEqual([])
    })
  })

  describe("in a qualifier's arguments", () => {
    it("then completes properties inside an argument's braces", () => {
      expect(collectLabels("@hx-if(value: {|}) { color: red; }")).toEqual(["label", "size"])
      expect(collectLabels("@hx-if(value: {size}, is: {la|})")).toEqual(["label", "size"])
    })

    it("then replaces the partial property being typed", () => {
      const doc = TextDocument.create("file:///Card.hxs", "hxs", 1, "@hx-if(value: {si")
      const item = new StylingLanguageService("style", EXT_STYLE)
        .complete(doc, doc.positionAt(17), createContext())
        .find((i) => i.label === "size")!

      expect(item.textEdit).toEqual(
        jasmine.objectContaining({ range: jasmine.objectContaining({ start: doc.positionAt(15) }) }),
      )
    })
  })

  describe("outside a declaration value", () => {
    it("then offers nothing at a block's opening brace", () => {
      expect(collectLabels(":hover {|}")).toEqual([])
      expect(collectLabels("@media (max-width: 1px) {|}")).toEqual([])
    })

    it("then leaves dictionary, config and theme sources to their own completion", () => {
      expect(collectLabels("width: {$|}")).toEqual(["Colors"])
      expect(collectLabels("width: {@|}")).toEqual([])
    })

    it("then offers nothing past a converter pipe or a dotted path", () => {
      expect(collectLabels("width: {size | f|}")).toEqual([])
      expect(collectLabels("width: {size.x|}")).toEqual([])
    })

    it("then offers nothing in a theme, which has no component", () => {
      expect(collectLabels("primary: {|}", new StylingLanguageService("theme", EXT_THEME), "file:///Card.hxt")).toEqual(
        [],
      )
    })
  })
})
