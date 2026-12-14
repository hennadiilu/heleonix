import { Application, DefinitionSource } from "@heleonix/hx-core"
import type { IComponentDefinition, IComponentProperty, IComponentUsage } from "@heleonix/hx-language"
import { WebClientApplicationRuntime } from "@heleonix/hx-platform-web-client"
import { FakeDocument, FakeElement } from "./domFakes"

const literal = (name: string, value: unknown): IComponentProperty => ({
  name,
  type: "literal",
  value: JSON.stringify(value),
})

const text = (value: string): IComponentUsage => ({ tag: "Content", properties: [literal("value", value)] })

const definitions: IComponentDefinition[] = [
  {
    tag: "Greeting",
    dimension: {},
    children: [{ tag: "div", children: [{ tag: "strong", name: "label", children: [text("Hello")] }] }],
  },
  { tag: "Form", dimension: {}, children: [{ tag: "Greeting", name: "greeting" }] },
  {
    tag: "Page",
    dimension: {},
    children: [{ tag: "Form", name: "form", properties: [literal("greeting.label:title", "Set from the page")] }],
  },
]

class PageComponents extends DefinitionSource<IComponentDefinition> {
  public loadDefinitions(name: string): Promise<readonly IComponentDefinition[]> {
    return Promise.resolve(definitions.filter((definition) => definition.tag === name))
  }
}

class PageApplication extends Application {
  public constructor() {
    super("Page", { runtime: WebClientApplicationRuntime, componentDefinition: { sources: [PageComponents] } })
  }
}

describe("Reaching a named control on the web client", () => {
  const fake = new FakeDocument()
  const frames: (() => void)[] = []
  let application: PageApplication

  function findElement(node: FakeElement, tag: string): FakeElement | undefined {
    for (const child of node.childNodes) {
      if (child instanceof FakeElement) {
        const found = child.tagName === tag ? child : findElement(child, tag)

        if (found) {
          return found
        }
      }
    }

    return undefined
  }

  beforeEach(async () => {
    const globals = globalThis as unknown as { document?: unknown; window?: unknown }
    const original = { document: globals.document, window: globals.window }

    fake.body.childNodes.length = 0
    frames.length = 0
    globals.document = fake
    globals.window = {
      queueMicrotask: (callback: () => void) => void Promise.resolve().then(callback),
      requestAnimationFrame: (callback: () => void) => void frames.push(callback),
    }

    try {
      application = new PageApplication()
    } finally {
      globals.document = original.document
      globals.window = original.window
    }

    await application.start()
    await new Promise((resolve) => setTimeout(resolve))

    for (let frame = frames.shift(); frame; frame = frames.shift()) {
      frame()
    }
  })

  afterEach(() => {
    application.stop()
  })

  it("then renders an attribute set through two templates on an element an unnamed one wraps", () => {
    const label = findElement(fake.body, "strong")

    expect(label?.attributes.get("title")).toBe("Set from the page")
    expect(label?.textContent).toBe("Hello")
  })
})
