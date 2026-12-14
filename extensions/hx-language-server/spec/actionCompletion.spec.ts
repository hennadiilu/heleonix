import { pathToFileURL } from "node:url"
import { TextDocument } from "vscode-languageserver-textdocument"
import type { IComponentInfo, IConverterActionInfo } from "@heleonix/hx-analyzer"
import { DefinitionIndex } from "../src/index/DefinitionIndex"
import { ComponentLanguageService } from "../src/languages/component/ComponentLanguageService"
import { loadBuiltinComponents } from "./builtinComponents"

const actions: IConverterActionInfo[] = [
  {
    name: "Submit",
    params: [
      { name: "id", optional: false, kind: "number", readonly: true, docs: "Row to submit." },
      { name: "savedId", optional: true, kind: "number" },
    ],
  },
]

describe("completion of an <Execute>, its contract read from hx-core's hx.meta.json", () => {
  let components: IComponentInfo[]

  beforeAll(async () => {
    components = await loadBuiltinComponents()
  })

  function collectLabels(text: string): string[] {
    const offset = text.indexOf("\u0001")
    const doc = TextDocument.create(
      pathToFileURL("/Form.hxm").href,
      "heleonix-hx-component",
      1,
      text.replace("\u0001", ""),
    )

    return new ComponentLanguageService()
      .complete(doc, doc.positionAt(offset), {
        index: new DefinitionIndex([]),
        converters: [],
        actions,
        components,
        themeTokens: new Map(),
        qualifiers: [],
        controlNames: new Map(),
        controls: new Map(),
        tags: new Map(),
        scopes: new Map(),
        typeStatePath: () => undefined,
        unusedEntrySeverity: undefined,
      })
      .map((item) => item.label)
      .sort()
  }

  it("then offers the actions where the property its contract names the action with is", () => {
    expect(collectLabels(`<Component><Execute action="\u0001" /></Component>`)).toEqual(["Submit"])
  })

  it("then offers the parameters of the action it names as its attributes", () => {
    expect(collectLabels(`<Component><Execute action="Submit" \u0001 /></Component>`)).toEqual(
      jasmine.arrayContaining(["action", "id", "savedId"]),
    )
  })

  it("then offers no parameters before it names an action", () => {
    expect(collectLabels(`<Component><Execute \u0001 /></Component>`)).not.toContain("id")
  })
})
