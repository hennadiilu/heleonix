import { Application, Converter, DefinitionSource } from "@heleonix/hx-core"
import type { Component } from "@heleonix/hx-core"
import type { IComponentDefinition, IComponentProperty, IComponentUsage, IStyleDefinition } from "@heleonix/hx-language"
import { WebServerApplicationRuntime } from "@heleonix/hx-platform-web-server"

const literal = (name: string, value: unknown): IComponentProperty => ({
  name,
  type: "literal",
  value: JSON.stringify(value),
})

const state = (name: string, value: string, converters?: string[]): IComponentProperty =>
  converters ? { name, type: "state", value, converters } : { name, type: "state", value }

// An element showing `label` as its title and `kind`, marked, as its class.
const panel = (name?: string): IComponentUsage => ({
  tag: "div",
  ...(name === undefined ? {} : { name }),
  properties: [state("title", "label"), state("class", "kind", ["Mark"])],
})

// Writes the class each change of a `div`'s class gives it into `seen`.
const FOLLOWER: IComponentUsage = {
  tag: "OnUpdating",
  name: "watch",
  properties: [literal("property", "div:class")],
  children: [{ tag: "Update", properties: [literal("property", "seen"), state("value", "watch:value")] }],
}

const templates = new Map<string, IComponentDefinition>()
const styles = new Map<string, IStyleDefinition>()

// A bare element of the tag first, so the tag's style is known by the time the
// ones given are built, once `isShown`.
function setPage(children: IComponentUsage[]): void {
  templates.set("Page", {
    tag: "Page",
    dimension: {},
    children: [{ tag: "div" }, { tag: "If", properties: [state("value", "isShown")], children }],
  })
}

class PageComponents extends DefinitionSource<IComponentDefinition> {
  public loadDefinitions(name: string): Promise<readonly IComponentDefinition[]> {
    const definition = templates.get(name)

    return Promise.resolve(definition ? [definition] : [])
  }
}

class PageStyles extends DefinitionSource<IStyleDefinition> {
  public loadDefinitions(name: string): Promise<readonly IStyleDefinition[]> {
    const definition = styles.get(name)

    return Promise.resolve(definition ? [definition] : [])
  }
}

class MarkConverter extends Converter<string, string> {
  public static readonly hxName = "Mark"

  public format(value: string): string {
    return `[${value}]`
  }

  public parse(value: string): string {
    return value.slice(1, -1)
  }
}

class CapturedRuntime extends WebServerApplicationRuntime {
  public static last: CapturedRuntime | undefined

  public constructor() {
    super()

    CapturedRuntime.last = this
  }
}

class Page extends Application {
  public readonly server: CapturedRuntime

  public constructor() {
    super("Page", {
      runtime: CapturedRuntime,
      componentDefinition: { sources: [PageComponents] },
      styleDefinition: { sources: [PageStyles] },
      converters: [MarkConverter],
    })

    this.server = CapturedRuntime.last!
  }

  public write(path: string, value: unknown): void {
    this.state.setValue(`Page:${path}`, value)
  }

  public read(path: string): unknown {
    return this.state.getValue(`Page:${path}`)
  }

  // Whether a node of state is kept for a property of the element.
  public hasProperty(element: Component, property: string): boolean {
    return (
      (this.state as unknown as { findInterestNode(name: string): unknown }).findInterestNode(
        `${element.fqName}:${property}`,
      ) !== undefined
    )
  }

  public readProperty(element: Component, property: string): unknown {
    return this.state.getValue(`${element.fqName}:${property}`)
  }

  public findPanel(): Component {
    const find = (component: Component): Component | undefined =>
      component.usage?.properties?.some((property) => property.name === "title")
        ? component
        : component.children.map(find).find((found) => found !== undefined)

    return find(this.rootComponent!)!
  }
}

const settle = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

describe("properties of an element", () => {
  let app: Page

  const start = async (): Promise<void> => {
    await app.start()
    app.write("isShown", true)
    await settle()
  }

  beforeEach(() => {
    templates.clear()
    styles.clear()
    app = new Page()
    app.write("label", "Hello")
    app.write("kind", "info")
  })

  afterEach(() => {
    app.stop()
  })

  describe("given an unnamed element nothing else reads", () => {
    beforeEach(() => {
      setPage([panel()])
    })

    it("then writes its bound properties straight to it as they change, keeping none of them in state", async () => {
      await start()

      expect(app.server.renderContent()).toBe(`<div></div><div class="[info]" title="Hello"></div>`)

      app.write("label", "Bye")
      app.write("kind", "warn")
      await settle()

      const element = app.findPanel()

      expect(app.server.renderContent()).toBe(`<div></div><div class="[warn]" title="Bye"></div>`)
      expect(app.hasProperty(element, "title")).toBeFalse()
      expect(app.hasProperty(element, "class")).toBeFalse()
    })
  })

  describe("given a handler of changes following the element by its tag", () => {
    beforeEach(() => {
      setPage([FOLLOWER, panel()])
    })

    it("then keeps its properties in state, where the handler hears each change", async () => {
      await start()

      app.write("kind", "warn")
      await settle()

      expect(app.hasProperty(app.findPanel(), "class")).toBeTrue()
      expect(app.read("seen")).toBe("[warn]")
      expect(app.server.renderContent()).toBe(`<div></div><div class="[warn]" title="Hello"></div>`)
    })
  })

  describe("given a handler of changes starting to follow the element once it is built", () => {
    beforeEach(() => {
      setPage([panel(), { tag: "If", properties: [state("value", "isFollowed")], children: [FOLLOWER] }])
    })

    it("then moves its properties into state from then on, so the handler hears each later change", async () => {
      await start()

      const element = app.findPanel()

      expect(app.hasProperty(element, "class")).toBeFalse()

      app.write("isFollowed", true)
      await settle()
      app.write("kind", "warn")
      await settle()

      expect(app.hasProperty(element, "class")).toBeTrue()
      expect(app.read("seen")).toBe("[warn]")
      expect(app.server.renderContent()).toBe(`<div></div><div class="[warn]" title="Hello"></div>`)
    })
  })

  describe("given a style of the element's tag", () => {
    beforeEach(() => {
      styles.set("div", { name: "div", dimension: {}, rules: ["", ["color", "red"]] })
      setPage([panel()])
    })

    it("then keeps its properties in state, where the style reads them", async () => {
      await start()

      expect(app.hasProperty(app.findPanel(), "class")).toBeTrue()
    })
  })

  describe("given a named element", () => {
    beforeEach(() => {
      setPage([panel("panel")])
    })

    it("then keeps its properties at its own paths, as a named control's", async () => {
      await start()

      const element = app.findPanel()

      expect(app.hasProperty(element, "title")).toBeTrue()
      expect(app.readProperty(element, "title")).toBe("Hello")
    })
  })
})
