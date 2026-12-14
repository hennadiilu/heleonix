import { Application, DefinitionSource } from "@heleonix/hx-core"
import type { IBindingExpression, IComponentDefinition, IComponentProperty } from "@heleonix/hx-language"
import { WebClientApplicationRuntime } from "@heleonix/hx-platform-web-client"
import { FakeDocument, FakeElement } from "./domFakes"

const state = (value: string): IBindingExpression => ({ type: "state", value })

const literal = (value: unknown): IBindingExpression => ({ type: "literal", value: JSON.stringify(value) })

const property = (name: string, binding: IBindingExpression): IComponentProperty => ({ name, ...binding })

const panel: IComponentDefinition = {
  tag: "Panel",
  dimension: {},
  children: [
    { tag: "button", name: "press", children: [{ tag: "b", name: "icon" }] },
    {
      tag: "OnRaising",
      properties: [property("event", literal("press:click"))],
      children: [
        {
          tag: "Raise",
          properties: [property("event", literal("pressed")), property("x", state("press:click.clientX"))],
        },
      ],
    },
    { tag: "span", name: "x", children: [{ tag: "Content", properties: [property("value", state("pressed.x"))] }] },
  ],
}

class PanelComponents extends DefinitionSource<IComponentDefinition> {
  public loadDefinitions(name: string): Promise<readonly IComponentDefinition[]> {
    return Promise.resolve(name === panel.tag ? [panel] : [])
  }
}

class PanelApplication extends Application {
  public constructor() {
    super("Panel", { runtime: WebClientApplicationRuntime, componentDefinition: { sources: [PanelComponents] } })
  }
}

describe("Handling events on the web client", () => {
  const fake = new FakeDocument()
  const frames: (() => void)[] = []
  let application: PanelApplication

  async function flush(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve))

    for (let frame = frames.shift(); frame; frame = frames.shift()) {
      frame()
    }
  }

  function findChild(tag: string): FakeElement {
    return fake.body.childNodes.find((child) => child instanceof FakeElement && child.tagName === tag) as FakeElement
  }

  async function click(clientX: number): Promise<void> {
    findChild("button").dispatch("click", { clientX, clientY: 0 })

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
      application = new PanelApplication()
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

  it("then hears the events of its elements once, at the root of the application", () => {
    expect(fake.body.listeners.get("click")?.size).toBe(1)
    expect(findChild("button").listeners.size).toBe(0)
  })

  it("then handles each event with the fields its statements read", async () => {
    await click(12)

    expect(findChild("span").textContent).toBe("12")

    await click(30)

    expect(findChild("span").textContent).toBe("30")
  })

  it("then handles an event dispatched inside the element as an event of the element", async () => {
    ;(findChild("button").childNodes[0] as FakeElement).dispatch("click", { clientX: 7 })
    await flush()

    expect(findChild("span").textContent).toBe("7")
  })
})
