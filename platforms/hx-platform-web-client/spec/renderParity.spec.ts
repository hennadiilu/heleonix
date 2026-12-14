import { Application, DefinitionSource } from "@heleonix/hx-core"
import type { ApplicationRuntimeConstructor } from "@heleonix/hx-core"
import type {
  IComponentDefinition,
  IComponentProperty,
  IStyleDefinition,
  IThemeDefinition,
} from "@heleonix/hx-language"
import { WebClientApplicationRuntime } from "@heleonix/hx-platform-web-client"
import { WebServerApplicationRuntime } from "@heleonix/hx-platform-web-server"
import { FakeDocument, FakeElement, FakeStyleSheet, FakeText } from "./domFakes"

const literal = (name: string, value: unknown): IComponentProperty => ({
  name,
  type: "literal",
  value: JSON.stringify(value),
})

const state = (name: string, value: string): IComponentProperty => ({ name, type: "state", value })

const content = (value: string): IComponentDefinition["children"] => [
  { tag: "Content", properties: [literal("value", value)] },
]

const form: IComponentDefinition = {
  tag: "Form",
  dimension: {},
  children: [
    { tag: "span", name: "title", properties: [literal("class", "lead")], children: content("Fish & <Chips>") },
    { tag: "label", name: "hint", properties: [literal("htmlFor", "field"), literal("className", "hint")] },
    {
      tag: "input",
      name: "field",
      properties: [
        literal("value", "Ann"),
        literal("placeholder", "Name"),
        literal("disabled", true),
        literal("readOnly", false),
        literal("tabIndex", 2),
        literal("onclick", "alert(1)"),
        state("input.target.value", "name"),
      ],
    },
    { tag: "textarea", name: "notes", properties: [literal("value", "Notes <b>")] },
    {
      tag: "button",
      name: "go",
      properties: [literal("type", "button"), literal("data-role", "submit"), state("click.type", "lastEvent")],
      children: content("Go"),
    },
    {
      tag: "ul",
      name: "rows",
      children: [
        {
          tag: "List",
          properties: [
            literal("items", ["a", "b", "c", "d", "e"]),
            literal("itemSize", 20),
            literal("initialCount", 2),
          ],
          overrides: [{ target: "Item", children: [{ tag: "li", children: content("row") }] }],
        },
      ],
    },
    { tag: "Panel", name: "panel" },
  ],
}

const panel: IComponentDefinition = {
  tag: "Panel",
  dimension: {},
  children: [
    { tag: "em", name: "lead", children: content("Note") },
    { tag: "strong", name: "body", children: content("Body") },
  ],
}

const style: IStyleDefinition = {
  name: "Form",
  dimension: {},
  rules: [
    "",
    ["color", "{$Colors.text}"],
    "Style(for:title)",
    ["padding", "4px"],
    "Style(for:go)",
    ["user-select", "none"],
    "Style(for:go)&Hover",
    ["color", "{$Colors.accent}"],
    "Style(for:panel)",
    ["margin", "8px"],
  ],
}

const theme: IThemeDefinition = {
  name: "Form",
  dimension: {},
  tokens: { Colors: { text: "#123456", accent: "{$Colors.text}" } },
}

class FormComponents extends DefinitionSource<IComponentDefinition> {
  public loadDefinitions(name: string): Promise<readonly IComponentDefinition[]> {
    return Promise.resolve([form, panel].filter((definition) => definition.tag === name))
  }
}

class FormStyles extends DefinitionSource<IStyleDefinition> {
  public loadDefinitions(name: string): Promise<readonly IStyleDefinition[]> {
    return Promise.resolve(name === style.name ? [style] : [])
  }
}

class FormThemes extends DefinitionSource<IThemeDefinition> {
  public loadDefinitions(name: string): Promise<readonly IThemeDefinition[]> {
    return Promise.resolve(name === theme.name ? [theme] : [])
  }
}

class FormApplication extends Application {
  public constructor(runtime: ApplicationRuntimeConstructor) {
    super("Form", {
      runtime,
      componentDefinition: { sources: [FormComponents] },
      styleDefinition: { sources: [FormStyles] },
      themeDefinition: { sources: [FormThemes] },
    })
  }
}

interface IRendered {
  attributes: string
  content: string
}

const VOID_ELEMENTS = new Set(["input"])

const escapeText = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")

const escapeAttribute = (value: string): string => escapeText(value).replace(/"/g, "&quot;")

// The markup a browser shows for an element, in the order the server writes it:
// classes, inline styles, then the other attributes as they were set.
function serializeAttributes(element: FakeElement): string {
  const parts: string[] = []

  if (element.classes.size > 0) {
    parts.push(`class="${escapeAttribute([...element.classes].join(" "))}"`)
  }

  if (element.styles.size > 0) {
    parts.push(`style="${escapeAttribute([...element.styles].map(([name, value]) => `${name}: ${value}`).join("; "))}"`)
  }

  for (const [name, value] of element.attributes) {
    parts.push(`${name}="${escapeAttribute(value)}"`)
  }

  return parts.join(" ")
}

// A style element's sheet rules follow its text, as the server writes them; rules
// the sheet parsed from the text stand for it.
function serializeContent(element: FakeElement): string {
  const rules = element.sheet instanceof FakeStyleSheet ? element.sheet.cssRules.map((rule) => rule.cssText) : []
  const content = element.childNodes
    .map((child) => {
      if (child instanceof FakeText) {
        return element.tagName === "style" ? child.data.replace(/<\//g, "<\\/") : escapeText(child.data)
      }

      const attributes = serializeAttributes(child)
      const open = `<${child.tagName}${attributes ? ` ${attributes}` : ""}>`

      return VOID_ELEMENTS.has(child.tagName) ? open : `${open}${serializeContent(child)}</${child.tagName}>`
    })
    .join("")

  const text = element.sheet instanceof FakeStyleSheet && element.sheet.isParsedFromText ? "" : content

  return rules.length > 0 ? `${text}${rules.join("\n").replace(/<\//g, "<\\/")}` : content
}

async function renderOnClient(): Promise<IRendered> {
  const fake = new FakeDocument()
  const frames: (() => void)[] = []
  const globals = globalThis as unknown as { document?: unknown; window?: unknown }
  const original = { document: globals.document, window: globals.window }

  globals.document = fake
  globals.window = {
    queueMicrotask: (callback: () => void) => void Promise.resolve().then(callback),
    requestAnimationFrame: (callback: () => void) => void frames.push(callback),
  }

  let application: FormApplication

  try {
    application = new FormApplication(WebClientApplicationRuntime)
  } finally {
    globals.document = original.document
    globals.window = original.window
  }

  await application.start()

  for (let frame = frames.shift(); frame; frame = frames.shift()) {
    frame()
  }

  const rendered = { attributes: serializeAttributes(fake.body), content: serializeContent(fake.body) }

  application.stop()

  return rendered
}

class CapturedRuntime extends WebServerApplicationRuntime {
  public static last: CapturedRuntime | undefined

  public constructor() {
    super()

    CapturedRuntime.last = this
  }
}

async function renderOnServer(): Promise<IRendered> {
  const application = new FormApplication(CapturedRuntime)
  const runtime = CapturedRuntime.last!

  await application.start()

  const rendered = { attributes: runtime.renderAttributes(), content: runtime.renderContent() }

  application.stop()

  return rendered
}

describe("Render parity of the web client and server", () => {
  it("then renders on the server exactly the markup the client builds in the DOM", async () => {
    const client = await renderOnClient()
    const server = await renderOnServer()

    expect(server.attributes).toBe(client.attributes)
    expect(server.content).toBe(client.content)
  })

  it("then renders a page that holds every part of the application", async () => {
    const { attributes, content } = await renderOnServer()

    expect(attributes).toContain("#123456")

    for (const part of [
      "<style>",
      'class="lead hx-',
      "Fish &amp; &lt;Chips&gt;",
      'for="field"',
      'class="hint hx-',
      'tabindex="2"',
      "disabled=",
      ">Notes &lt;b&gt;</textarea>",
      'data-role="submit"',
      ":hover",
      "-webkit-user-select: none;",
      '<li style="overflow-anchor: none">row</li><li style="overflow-anchor: none">row</li><li style="padding: 0',
      "height: 60px",
    ]) {
      expect(content).withContext(part).toContain(part)
    }

    for (const part of ["onclick", "alert", "readonly", "input.target", "click.type"]) {
      expect(content).withContext(part).not.toContain(part)
    }
  })

  it("then puts the form's own rule on each element it renders at its top level, through the panel, on both sides", async () => {
    for (const { content } of [await renderOnClient(), await renderOnServer()]) {
      expect(findStyled(content, /\{ color: var/)).toEqual([
        "span",
        "label",
        "input",
        "textarea",
        "button",
        "ul",
        "em",
        "strong",
      ])
    }
  })

  it("then puts a rule for the panel on the elements the panel renders at its top level, on both sides", async () => {
    for (const { content } of [await renderOnClient(), await renderOnServer()]) {
      expect(findStyled(content, /\{ margin: 8px; \}/)).toEqual(["em", "strong"])
    }
  })
})

// The tags of the elements carrying the class of the sheet rule whose body matches.
function findStyled(content: string, body: RegExp): string[] {
  const rule = content.split("\n").find((line) => body.test(line))!
  const [, id] = /\.(hx-[\w-]+) \{/.exec(rule)!

  return [...content.matchAll(/<(\w+) class="([^"]*)"/g)]
    .filter(([, , classes]) => classes.split(" ").includes(id))
    .map(([, tag]) => tag)
}
