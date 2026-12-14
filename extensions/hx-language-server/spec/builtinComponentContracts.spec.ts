import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { TextDocument } from "vscode-languageserver-textdocument"
import type { Diagnostic, MarkupContent } from "vscode-languageserver"
import { AnalyzerHost } from "../src/analysis/AnalyzerHost"
import { DefinitionIndex } from "../src/index/DefinitionIndex"
import { ComponentLanguageService } from "../src/languages/component/ComponentLanguageService"
import type { ILanguageContext } from "../src/languages/ILanguageContext"

const repo = path.resolve(process.cwd(), "../..")

function getSourceDir(dir: string): string {
  return path.join(repo, dir, "src").split(path.sep).join("/")
}

// A workspace whose TypeScript program includes hx-core's sources - as the
// monorepo does through its path mapping - so its programmatic components are
// read from their types, the way the project's own components are.
describe("built-in component contracts read from hx-core's TypeScript types", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hx-builtin-components-"))
  const formPath = path.join(root, "src", "Form.hxm")
  const formSource = `---
props: { isSaving?: boolean; label?: string; rowId?: number }
---
<Component><If value={isSaving} isNot lable="x"><Content value={label} /></If><Raise name="saver" event="saved" id={rowId} source="toolbar" /><OnRaising event="saved"><Raise event="handled" id={saved.id} /></OnRaising><OnUpdating property="label"><Update property="rowId" value={3} /></OnUpdating></Component>\n`
  let context: ILanguageContext
  let diagnostics: Diagnostic[]

  beforeAll(async () => {
    fs.mkdirSync(path.join(root, "src"))
    fs.writeFileSync(
      path.join(root, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: {
          strict: true,
          target: "ES2020",
          module: "ESNext",
          moduleResolution: "Bundler",
          paths: {
            "@heleonix/hx-core": [getSourceDir("runtime/hx-core")],
            "@heleonix/hx-language": [getSourceDir("common/hx-language")],
            "@heleonix/hx-utils": [getSourceDir("common/hx-utils")],
          },
        },
        include: ["src"],
      }),
    )
    fs.writeFileSync(path.join(root, "src", "app.ts"), `export { Application } from "@heleonix/hx-core"\n`)
    fs.writeFileSync(formPath, formSource)

    const host = new AnalyzerHost()

    host.seed([root], new Set())
    diagnostics = await host.diagnose(
      formPath,
      TextDocument.create(pathToFileURL(formPath).href, "heleonix-hx-component", 1, formSource),
    )

    context = {
      ...(await host.snapshot(formPath)),
      index: new DefinitionIndex([]),
      unusedEntrySeverity: undefined,
    }
  })

  afterAll(() => {
    fs.rmSync(root, { recursive: true, force: true })
  })

  function parseCursor(text: string): { doc: TextDocument; offset: number } {
    const offset = text.indexOf("|")

    return { doc: TextDocument.create("file:///Form.hxm", "hxm", 1, text.replace("|", "")), offset }
  }

  function collectLabels(text: string): string[] {
    const { doc, offset } = parseCursor(text)

    return new ComponentLanguageService()
      .complete(doc, doc.positionAt(offset), context)
      .map((item) => item.label)
      .sort()
  }

  function hover(text: string): string | undefined {
    const { doc, offset } = parseCursor(text)

    return (new ComponentLanguageService().hover(doc, doc.positionAt(offset), context)?.contents as MarkupContent)
      ?.value
  }

  it("then discovers `If` with its typed properties", () => {
    const iff = context.components.find((component) => component.name === "If")

    expect(iff?.members.map((member) => `${member.name}${member.optional ? "?" : ""}`)).toEqual([
      "value",
      "is?",
      "isNot?",
    ])
  })

  it("then completes its properties inside the tag", () => {
    expect(collectLabels("<Component><If |</Component>")).toEqual(["is", "isNot", "name", "value"])
  })

  it("then offers the tag once, as the component it is", () => {
    expect(collectLabels("<Component><|</Component>").filter((label) => label === "If")).toEqual(["If"])
  })

  it("then shows its docs on hover", () => {
    expect(hover("<Component><I|f value={x} /></Component>")).toContain("Renders its children while a condition holds")
  })

  it("then shows a property's contract and docs on hover", () => {
    const value = hover("<Component><If value={x} is|Not /></Component>")

    expect(value).toContain("isNot?: unknown")
    expect(value).toContain("a boolean operand tests truthiness")
  })

  it("then discovers `Raise` with the property it names, open to every payload field", () => {
    const raise = context.components.find((component) => component.name === "Raise")

    expect(raise?.members.map((member) => member.name)).toEqual(["event"])
    expect(raise?.open).toBeTrue()
  })

  it("then completes `Raise`'s named property inside the tag", () => {
    expect(collectLabels("<Component><Raise |</Component>")).toEqual(["event", "name"])
  })

  it("then shows `Raise`'s docs on hover", () => {
    expect(hover(`<Component><Rai|se event="saved" /></Component>`)).toContain("Raises an event once, when it is built")
  })

  it("then discovers `OnRaising` with the event it handles", () => {
    const onRaising = context.components.find((component) => component.name === "OnRaising")

    expect(onRaising?.members.map((member) => member.name)).toEqual(["event", "payload", "source"])
    expect(onRaising?.open).toBeFalse()
  })

  it("then completes `OnRaising`'s properties inside the tag", () => {
    expect(collectLabels("<Component><OnRaising |</Component>")).toEqual(["event", "name", "payload", "source"])
  })

  it("then shows `OnRaising`'s docs on hover", () => {
    expect(hover(`<Component><OnRai|sing event="saved" /></Component>`)).toContain("Handles events")
  })

  it("then discovers `Update` with the property it writes and the value it writes", () => {
    const update = context.components.find((component) => component.name === "Update")

    expect(update?.members.map((member) => member.name)).toEqual(["property", "value"])
    expect(update?.open).toBeFalse()
  })

  it("then completes `Update`'s properties inside the tag", () => {
    expect(collectLabels("<Component><Update |</Component>")).toEqual(["name", "property", "value"])
  })

  it("then shows `Update`'s docs on hover", () => {
    expect(hover(`<Component><Upd|ate property="count" value={1} /></Component>`)).toContain(
      "Writes `value` into `property` once, when it is built",
    )
  })

  it("then discovers `OnUpdating` with the property it handles", () => {
    const onUpdating = context.components.find((component) => component.name === "OnUpdating")

    expect(onUpdating?.members.map((member) => member.name)).toEqual(["property", "value", "source"])
    expect(onUpdating?.open).toBeFalse()
  })

  it("then completes `OnUpdating`'s properties inside the tag", () => {
    expect(collectLabels("<Component><OnUpdating |</Component>")).toEqual(["name", "property", "source", "value"])
  })

  it("then shows `OnUpdating`'s docs on hover", () => {
    expect(hover(`<Component><OnUpdat|ing property="draft" /></Component>`)).toContain("Handles changes of properties")
  })

  it("then reports a property its contract does not declare, and none it does", () => {
    expect(diagnostics.map((diagnostic) => diagnostic.message)).toEqual([
      "Property 'lable' is not declared by the props/events type of '<If>'.",
    ])
  })
})
