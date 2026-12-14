import { Application, DefinitionSource } from "@heleonix/hx-core"
import type {
  IBindingExpression,
  IComponentDefinition,
  IComponentProperty,
  IComponentUsage,
} from "@heleonix/hx-language"
import { WebClientApplicationRuntime } from "@heleonix/hx-platform-web-client"
import { FakeDocument, FakeElement } from "./domFakes"

const state = (value: string): IBindingExpression => ({ type: "state", value })

const literal = (value: unknown): IBindingExpression => ({ type: "literal", value: JSON.stringify(value) })

const property = (name: string, binding: IBindingExpression): IComponentProperty => ({ name, ...binding })

const text = (binding: IBindingExpression): IComponentUsage => ({
  tag: "Content",
  properties: [property("value", binding)],
})

const update = (path: string, value: IBindingExpression): IComponentUsage => ({
  tag: "Update",
  properties: [property("property", literal(path)), property("value", value)],
})

const handler: IComponentUsage = {
  tag: "OnRaising",
  name: "log",
  properties: [property("event", literal("**.button:click"))],
  children: [update("clicked", state("log:payload.clientX")), update("from", state("log:source.path"))],
}

const rows: IComponentUsage = {
  tag: "ul",
  children: [
    {
      tag: "List",
      name: "rows",
      properties: [property("items", state("rows")), property("key", literal("id"))],
      overrides: [
        { target: "Item", children: [{ tag: "li", children: [{ tag: "button", children: [text(literal("x"))] }] }] },
      ],
    },
  ],
}

const labelHandler: IComponentUsage = {
  tag: "OnRaising",
  name: "picked",
  properties: [property("event", literal("**.label:click"))],
  children: [update("clicked", state("picked:payload.clientX")), update("from", state("picked:source.state.index"))],
}

const labelledRows: IComponentUsage = {
  tag: "ul",
  children: [
    {
      tag: "List",
      name: "rows",
      properties: [property("items", state("rows")), property("key", literal("id"))],
      overrides: [
        {
          target: "Item",
          children: [{ tag: "li", children: [{ tag: "a", name: "label", children: [text(literal("x"))] }] }],
        },
      ],
    },
  ],
}

const output: IComponentUsage = {
  tag: "p",
  children: [
    { tag: "span", children: [text(state("clicked"))] },
    { tag: "i", children: [text(state("from"))] },
  ],
}

let panel: IComponentDefinition

class PanelComponents extends DefinitionSource<IComponentDefinition> {
  public loadDefinitions(name: string): Promise<readonly IComponentDefinition[]> {
    return Promise.resolve(name === panel.tag ? [panel] : [])
  }
}

class PanelApplication extends Application {
  public constructor() {
    super("Panel", { runtime: WebClientApplicationRuntime, componentDefinition: { sources: [PanelComponents] } })
  }

  public write(path: string, value: unknown): void {
    this.state.setValue(`Panel:${path}`, value)
  }
}

function collect(element: FakeElement, tag: string, found: FakeElement[] = []): FakeElement[] {
  for (const child of element.children) {
    if (child.tagName === tag) {
      found.push(child)
    }

    collect(child, tag, found)
  }

  return found
}

describe("Handling the events of controls a pattern reaches on the web client", () => {
  const fake = new FakeDocument()
  const frames: (() => void)[] = []
  let application: PanelApplication

  async function flush(): Promise<void> {
    for (let i = 0; i < 5; i++) {
      await new Promise((resolve) => setTimeout(resolve))

      for (let frame = frames.shift(); frame; frame = frames.shift()) {
        frame()
      }
    }
  }

  async function start(children: IComponentUsage[]): Promise<void> {
    const globals = globalThis as unknown as { document?: unknown; window?: unknown }
    const original = { document: globals.document, window: globals.window }

    panel = { tag: "Panel", dimension: {}, children }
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

    application.write("rows", [{ id: 1 }, { id: 2 }, { id: 3 }])

    await application.start()
    await flush()
  }

  afterEach(() => {
    application.stop()
  })

  describe("given rows whose named nodes render as static content", () => {
    beforeEach(async () => {
      await start([labelledRows, output, labelHandler])
    })

    it("then handles a click on a node of any row, reading the state of the row it comes from", async () => {
      const labels = collect(fake.body, "a")

      labels[2].dispatch("click", { clientX: 30, clientY: 0 })
      await flush()

      expect(collect(fake.body, "span")[0].textContent).toBe("30")
      expect(collect(fake.body, "i")[0].textContent).toBe("2")

      application.write("rows", [{ id: 2 }, { id: 3 }])
      await flush()

      collect(fake.body, "a")[1].dispatch("click", { clientX: 20, clientY: 0 })
      await flush()

      expect(collect(fake.body, "span")[0].textContent).toBe("20")
      expect(collect(fake.body, "i")[0].textContent).toBe("1")
    })
  })

  for (const order of ["before", "after"]) {
    describe(`given the handler ${order} rows whose elements would render as static content`, () => {
      beforeEach(async () => {
        await start(order === "before" ? [handler, rows, output] : [rows, output, handler])
      })

      it("then handles a click on a button of any row, with the payload and source of the click", async () => {
        const buttons = collect(fake.body, "button")

        buttons[2].dispatch("click", { clientX: 30, clientY: 0 })
        await flush()

        expect(collect(fake.body, "span")[0].textContent).toBe("30")
        expect(collect(fake.body, "i")[0].textContent).toBe("rows.$3.button")

        buttons[1].dispatch("click", { clientX: 20, clientY: 0 })
        await flush()

        expect(collect(fake.body, "span")[0].textContent).toBe("20")
        expect(collect(fake.body, "i")[0].textContent).toBe("rows.$2.button")
      })
    })
  }
})
