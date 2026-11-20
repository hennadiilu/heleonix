import { Application, DefinitionSource } from "@heleonix/hx-core"
import type { IComponentDefinition, IComponentUsage, IStyleDefinition, IThemeDefinition } from "@heleonix/hx-language"
import { WebClientApplicationRuntime } from "@heleonix/hx-platform-web-client"
import { FakeDocument, FakeElement } from "./domFakes"

const element = (tag: string, name: string): IComponentUsage => ({ tag, name })

const form: IComponentDefinition = {
  tag: "Form",
  dimension: {},
  children: [
    element("span", "before"),
    {
      tag: "If",
      properties: [{ name: "value", binding: { type: "state", value: "name" } }],
      children: [element("em", "hint"), element("strong", "note")],
    },
    element("span", "after"),
  ],
}

const style: IStyleDefinition = {
  name: "Form",
  dimension: {},
  rules: { "": { color: "red" }, "Style(for:hint)": { padding: "4px" } },
}

class FormComponents extends DefinitionSource<IComponentDefinition> {
  public loadDefinitions(name: string): Promise<readonly IComponentDefinition[]> {
    return Promise.resolve(name === form.tag ? [form] : [])
  }
}

class FormStyles extends DefinitionSource<IStyleDefinition> {
  public loadDefinitions(name: string): Promise<readonly IStyleDefinition[]> {
    return Promise.resolve(name === style.name ? [style] : [])
  }
}

class FormThemes extends DefinitionSource<IThemeDefinition> {
  public loadDefinitions(name: string): Promise<readonly IThemeDefinition[]> {
    return Promise.resolve(name === "Form" ? [{ name, dimension: {}, tokens: {} }] : [])
  }
}

class FormApplication extends Application {
  public constructor() {
    super("Form", {
      runtime: WebClientApplicationRuntime,
      componentDefinition: { sources: [FormComponents] },
      styleDefinition: { sources: [FormStyles] },
      themeDefinition: { sources: [FormThemes] },
    })
  }

  public write(path: string, value: unknown): void {
    this.state.setValue(`Form:${path}`, value)
  }
}

describe("Conditional rendering on the web client", () => {
  const fake = new FakeDocument()
  const frames: (() => void)[] = []
  let application: FormApplication

  async function flush(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve))

    for (let frame = frames.shift(); frame; frame = frames.shift()) {
      frame()
    }
  }

  function collectTags(): string[] {
    return fake.body.childNodes
      .map((child) => (child instanceof FakeElement ? child.tagName : "#text"))
      .filter((tag) => tag !== "style")
  }

  function findChild(tag: string): FakeElement {
    return fake.body.childNodes.find((child) => child instanceof FakeElement && child.tagName === tag) as FakeElement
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
      application = new FormApplication()
    } finally {
      globals.document = original.document
      globals.window = original.window
    }

    await application.start()
    await flush()
  })

  afterEach(() => {
    application.stop()
  })

  it("then inserts the children between their siblings in the DOM once the condition holds", async () => {
    expect(collectTags()).toEqual(["span", "span"])

    application.write("name", "Ann")
    await flush()

    expect(collectTags()).toEqual(["span", "em", "strong", "span"])
  })

  it("then removes them from the DOM once it stops holding", async () => {
    application.write("name", "Ann")
    await flush()

    application.write("name", "")
    await flush()

    expect(collectTags()).toEqual(["span", "span"])
  })

  it("then gives the inserted roots the enclosing component's classes and its scoped rules", async () => {
    application.write("name", "Ann")
    await flush()

    const rootClasses = [...findChild("span").classes]

    expect(rootClasses.length).toBe(1)
    expect([...findChild("strong").classes]).toEqual(rootClasses)
    expect([...findChild("em").classes]).toEqual(jasmine.arrayContaining(rootClasses))
    expect(findChild("em").classes.size).toBe(2)
  })
})
