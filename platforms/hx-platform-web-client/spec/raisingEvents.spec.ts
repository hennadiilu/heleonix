import { Application, DefinitionSource } from "@heleonix/hx-core"
import type { IComponentDefinition, IComponentProperty } from "@heleonix/hx-language"
import { WebClientApplicationRuntime } from "@heleonix/hx-platform-web-client"
import { FakeDocument, FakeElement } from "./domFakes"

const state = (name: string, value: string): IComponentProperty => ({ name, type: "state", value })

const form: IComponentDefinition = {
  tag: "Form",
  dimension: {},
  children: [
    { tag: "input", name: "field", properties: [state("value", "name"), state("input.target.value", "name")] },
    {
      tag: "If",
      properties: [state("value", "name")],
      children: [
        {
          tag: "Raise",
          name: "starter",
          properties: [{ name: "event", type: "literal", value: '"started"' }, state("initial", "name")],
        },
      ],
    },
    {
      tag: "span",
      name: "initial",
      children: [{ tag: "Content", properties: [state("value", "started.initial")] }],
    },
  ],
}

class FormComponents extends DefinitionSource<IComponentDefinition> {
  public loadDefinitions(name: string): Promise<readonly IComponentDefinition[]> {
    return Promise.resolve(name === form.tag ? [form] : [])
  }
}

class FormApplication extends Application {
  public constructor() {
    super("Form", { runtime: WebClientApplicationRuntime, componentDefinition: { sources: [FormComponents] } })
  }
}

describe("Raising events on the web client", () => {
  const fake = new FakeDocument()
  const frames: (() => void)[] = []
  let application: FormApplication

  async function flush(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve))

    for (let frame = frames.shift(); frame; frame = frames.shift()) {
      frame()
    }
  }

  function findChild(tag: string): FakeElement {
    return fake.body.childNodes.find((child) => child instanceof FakeElement && child.tagName === tag) as FakeElement
  }

  async function type(value: string): Promise<void> {
    findChild("input").dispatch("input", { target: { value } })

    await flush()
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

  it("then renders a payload field a Raise in an If raised when the condition started to hold", async () => {
    await type("A")
    await type("An")

    expect(findChild("span").textContent).toBe("A")
  })

  it("then raises again once the condition holds anew", async () => {
    await type("A")
    await type("")
    await type("Z")

    expect(findChild("span").textContent).toBe("Z")
  })
})
