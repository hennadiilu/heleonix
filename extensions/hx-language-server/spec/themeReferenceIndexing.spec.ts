import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { Location } from "vscode-languageserver"
import { TextDocument } from "vscode-languageserver-textdocument"
import { DefinitionRegistry } from "../src/sources/DefinitionRegistry"
import { WorkspaceDefinitionSource } from "../src/sources/WorkspaceDefinitionSource"

const PRIMITIVES = [
  "/** Raw palette. */",
  "Palette {",
  "  Neutral { t90: #18181b; }",
  "  Blue { t60: #0f62fe; }",
  "}",
  "Motion { fade: 0.5; }",
  "@keyframes pulse { to { opacity: {$Motion.fade}; } }",
  "",
].join("\n")
const SEMANTIC = [
  "---",
  "usage: extend",
  "---",
  "Colors { Text { default: {$Palette.Neutral.t90}; } }",
  "Type { Body { font-size: 14px; } }",
  "",
].join("\n")
const OVERLAY = "Colors { Text { default: #000; } }\n"
const CARD_STYLE = "// {$Colors.Text.default}\ncolor: {$Colors.Text.default};\n@hx-apply(token: Type.Body);\n"

describe("theme token references in the workspace index", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hx-theme-index-"))
  const primitivesPath = path.join(root, "Primitives.hxt")
  const semanticPath = path.join(root, "Semantic.hxt")
  const overlayPath = path.join(root, "Semantic.customer2.hxt")
  const stylePath = path.join(root, "Card.hxs")

  beforeAll(() => {
    fs.writeFileSync(primitivesPath, PRIMITIVES)
    fs.writeFileSync(semanticPath, SEMANTIC)
    fs.writeFileSync(overlayPath, OVERLAY)
    fs.writeFileSync(stylePath, CARD_STYLE)
  })

  afterAll(() => {
    fs.rmSync(root, { recursive: true, force: true })
  })

  async function createRegistry(): Promise<DefinitionRegistry> {
    const result = new DefinitionRegistry()

    result.register(new WorkspaceDefinitionSource([root], new Set()))
    await result.rebuild()

    return result
  }

  function createLocation(filePath: string, source: string, start: number, length: number): Location {
    const doc = TextDocument.create("file:///span", "hxt", 1, source)

    return Location.create(pathToFileURL(filePath).href, {
      start: doc.positionAt(start),
      end: doc.positionAt(start + length),
    })
  }

  const styleUsage = CARD_STYLE.lastIndexOf("$Colors.Text.default")

  it("then goes from a style usage to every partial defining the token", async () => {
    const definitions = (await createRegistry()).getOccurrences().findDefinitionsAt(stylePath, styleUsage + 9)

    expect(definitions).toEqual(
      jasmine.arrayWithExactContents([
        createLocation(semanticPath, SEMANTIC, SEMANTIC.indexOf("default"), "default".length),
        createLocation(overlayPath, OVERLAY, OVERLAY.indexOf("default"), "default".length),
      ]),
    )
  })

  it("then finds a token's usages from its definition, skipping comments", async () => {
    const occurrences = (await createRegistry()).getOccurrences()

    expect(occurrences.findReferencesAt(overlayPath, OVERLAY.indexOf("default"), false)).toEqual([
      createLocation(stylePath, CARD_STYLE, styleUsage, "$Colors.Text.default".length),
    ])
  })

  it("then includes every partial's definition when asked for declarations", async () => {
    const uris = (await createRegistry())
      .getOccurrences()
      .findReferencesAt(semanticPath, SEMANTIC.indexOf("default"), true)
      .map((location) => location.uri)

    expect(uris).toEqual(
      jasmine.arrayWithExactContents([semanticPath, overlayPath, stylePath].map((file) => pathToFileURL(file).href)),
    )
  })

  it("then links a theme alias to the aliased token both ways", async () => {
    const occurrences = (await createRegistry()).getOccurrences()
    const alias = SEMANTIC.indexOf("$Palette.Neutral.t90")

    expect(occurrences.findDefinitionsAt(semanticPath, alias + 1)).toEqual([
      createLocation(primitivesPath, PRIMITIVES, PRIMITIVES.indexOf("t90"), "t90".length),
    ])
    expect(occurrences.findReferencesAt(primitivesPath, PRIMITIVES.indexOf("t90"), false)).toEqual([
      createLocation(semanticPath, SEMANTIC, alias, "$Palette.Neutral.t90".length),
    ])
  })

  it("then resolves `@hx-apply` to the group it expands and lists it among the group's usages", async () => {
    const occurrences = (await createRegistry()).getOccurrences()
    const apply = CARD_STYLE.indexOf("Type.Body")
    const group = SEMANTIC.indexOf("Body")

    expect(occurrences.findDefinitionsAt(stylePath, apply)).toEqual([
      createLocation(semanticPath, SEMANTIC, group, "Body".length),
    ])
    expect(occurrences.findReferencesAt(semanticPath, group, false)).toEqual([
      createLocation(stylePath, CARD_STYLE, apply, "Type.Body".length),
    ])
  })

  it("then defines no token for an `@`-artifact while its values still reference tokens", async () => {
    const occurrences = (await createRegistry()).getOccurrences()

    expect(occurrences.findDefinitionsAt(primitivesPath, PRIMITIVES.indexOf("pulse"))).toEqual([])
    expect(occurrences.findDefinitionsAt(primitivesPath, PRIMITIVES.indexOf("$Motion.fade"))).toEqual([
      createLocation(primitivesPath, PRIMITIVES, PRIMITIVES.indexOf("fade"), "fade".length),
    ])
  })

  it("then re-indexes a theme edited in memory", async () => {
    const result = await createRegistry()

    await result.updateFile(semanticPath, SEMANTIC.replace("default", "muted"))

    expect(result.getOccurrences().findDefinitionsAt(stylePath, styleUsage + 9)).toEqual([
      createLocation(overlayPath, OVERLAY, OVERLAY.indexOf("default"), "default".length),
    ])
  })
})
