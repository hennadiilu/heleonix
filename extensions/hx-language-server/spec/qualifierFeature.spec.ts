import { TextDocument } from "vscode-languageserver-textdocument"
import type { IComponentInfo } from "@heleonix/hx-analyzer"
import type { IQualifierDefinition } from "@heleonix/hx-language"
import { completeQualifier, hoverQualifier } from "../src/languages/styling/qualifierFeature"
import type { MarkupContent } from "vscode-languageserver"
import type { ILanguageContext } from "../src/languages/ILanguageContext"

const qualifiers: IQualifierDefinition[] = [
  {
    name: "If",
    args: [
      { name: "value", optional: false, kind: "boolean" },
      { name: "is", optional: true, kind: "enum", enumValues: ["primary", "danger"] },
    ],
  },
  {
    name: "Unless",
    args: [{ name: "value", optional: false, kind: "string", role: "bindingSource" }],
  },
  {
    name: "OnRaising",
    args: [{ name: "event", optional: false, kind: "string", role: "eventPath" }],
  },
]

const components: IComponentInfo[] = [
  {
    name: "Card",
    open: false,
    events: [],
    members: [
      { name: "isSaving", optional: false, kind: "boolean" },
      { name: "variant", optional: true, kind: "enum", enumValues: ["primary"] },
    ],
  },
]

// Card builds the Header named header, and a span; Header builds the Menu named
// menu; Menu builds the span named item.
const controls = new Map<string, ReadonlyMap<string, readonly string[]>>([
  ["Card", new Map([["header", ["Header"]]])],
  ["Header", new Map([["menu", ["Menu"]]])],
  ["Menu", new Map([["item", ["span"]]])],
])

const tags = new Map<string, readonly string[]>([
  ["Card", ["Header", "span"]],
  ["Header", ["Menu"]],
  ["Menu", ["span"]],
])

const context = { qualifiers, components, controls, tags } as unknown as ILanguageContext

function parseCursor(text: string): { doc: TextDocument; offset: number } {
  const offset = text.indexOf("|")

  return { doc: TextDocument.create("file:///Card.hxs", "hxs", 1, text.replace("|", "")), offset }
}

function complete(text: string) {
  const { doc, offset } = parseCursor(text)

  return completeQualifier(doc, offset, context, "Card")
}

describe("completeQualifier", () => {
  it("then completes qualifier names as kebab-case after `@hx-`", () => {
    expect(
      complete("@hx-|")!
        .map((i) => i.label)
        .sort(),
    ).toEqual(["if", "on-raising", "unless"])
  })

  it("then completes the argument names of a qualifier", () => {
    expect(
      complete("@hx-if(|")!
        .map((i) => i.label)
        .sort(),
    ).toEqual(["is", "value"])
  })

  it("then completes an enum argument's members inside its brace", () => {
    expect(complete("@hx-if(is: {|")!.map((i) => i.label)).toEqual(["'primary'", "'danger'"])
  })

  it("then leaves a binding source in an argument's braces to the completion of every source", () => {
    expect(complete("@hx-if(value: {|")).toBeUndefined()
    expect(complete("@hx-unknown(value: {|")).toBeUndefined()
  })

  it("then leaves a binding source argument to the completion of every source, bare or braced", () => {
    expect(complete("@hx-unless(value: |")).toBeUndefined()
    expect(complete("@hx-unless(value: {|")).toBeUndefined()
  })

  it("then completes @hx-style(for:) scope segments with what the component's template builds, by name and tag, and `*`", () => {
    expect(
      complete("@hx-style(for: |")!
        .map((i) => i.label)
        .sort(),
    ).toEqual(["*", "Header", "header", "span"])
  })

  it("then offers what the level a path reached builds, a template level a segment", () => {
    expect(
      complete("@hx-style(for: header.menu.|")!
        .map((i) => i.label)
        .sort(),
    ).toEqual(["*", "item", "span"])
    expect(
      complete("@hx-style(for: Header.|")!
        .map((i) => i.label)
        .sort(),
    ).toEqual(["*", "Menu", "menu"])
  })

  it("then offers `*` after a dot, for every control a level down", () => {
    expect(complete("@hx-style(for: header.|")!.map((i) => i.label)).toContain("*")
  })

  it("then filters scope segments by the partial after the last dot", () => {
    expect(complete("@hx-style(for: header.me|")!.map((i) => i.label)).toEqual(["menu"])
  })

  it("then returns undefined outside any `@hx-` construct", () => {
    expect(complete("color: red|")).toBeUndefined()
  })
})

function getHoverValue(text: string, defs = qualifiers): string | null {
  const { doc, offset } = parseCursor(text)
  const hover = hoverQualifier(doc, offset, defs)

  return hover ? (hover.contents as MarkupContent).value : null
}

describe("hoverQualifier", () => {
  it("then shows the qualifier signature with argument kinds and enum unions", () => {
    expect(getHoverValue("@hx-i|f(value: {x})")).toContain("@hx-if(value: boolean, is?: 'primary' | 'danger')")
  })

  it("then renders a role argument by its marker type", () => {
    expect(getHoverValue("@hx-on-|raising(event: x)")).toContain("@hx-on-raising(event: EventPath)")
    expect(getHoverValue("@hx-unl|ess(value: {x})")).toContain("@hx-unless(value: BindingSource)")
  })

  it("then appends documentation for documented arguments", () => {
    const documented = [
      {
        name: "Style",
        args: [{ name: "for", optional: false, kind: "string", docs: "target path" }],
      },
    ] as typeof qualifiers

    expect(getHoverValue("@hx-st|yle(for: head)", documented)).toContain("`for` — target path")
  })

  it("then returns null when the cursor is not on an `@hx-` token", () => {
    expect(getHoverValue("color: re|d")).toBeNull()
  })

  it("then returns null when the cursor is inside the argument list, not on the name", () => {
    expect(getHoverValue("@hx-if(val|ue: {x})")).toBeNull()
  })
})
