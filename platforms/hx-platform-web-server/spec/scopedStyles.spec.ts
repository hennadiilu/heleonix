import { Application, DefinitionSource } from "@heleonix/hx-core"
import type { IComponentDefinition, IComponentUsage, IStyleDefinition } from "@heleonix/hx-language"
import { WebServerApplicationRuntime } from "@heleonix/hx-platform-web-server"

const text = (value: string): IComponentUsage => ({
  tag: "Content",
  properties: [{ name: "value", type: "literal", value: JSON.stringify(value) }],
})

const page: IComponentDefinition = {
  tag: "Page",
  dimension: {},
  children: [
    {
      tag: "Panel",
      name: "panel",
      children: [
        { tag: "em", name: "note", children: [text("note")] },
        { tag: "strong", children: [text("strong")] },
      ],
    },
    { tag: "p", name: "lead", children: [text("lead")] },
  ],
}

const panel: IComponentDefinition = {
  tag: "Panel",
  dimension: {},
  children: [{ tag: "div", name: "frame", children: [{ tag: "Children" }] }],
}

const styles = new Map<string, IStyleDefinition>()

class PageComponents extends DefinitionSource<IComponentDefinition> {
  public loadDefinitions(name: string): Promise<readonly IComponentDefinition[]> {
    return Promise.resolve([page, panel].filter((definition) => definition.tag === name))
  }
}

class PageStyles extends DefinitionSource<IStyleDefinition> {
  public loadDefinitions(name: string): Promise<readonly IStyleDefinition[]> {
    const definition = styles.get(name)

    return Promise.resolve(definition ? [definition] : [])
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
  public constructor() {
    super("Page", {
      runtime: CapturedRuntime,
      componentDefinition: { sources: [PageComponents] },
      styleDefinition: { sources: [PageStyles] },
    })
  }
}

// Which of the page's elements carry the class of its one scoped rule.
async function renderStyled(path: string): Promise<string[]> {
  styles.set("Page", { name: "Page", dimension: {}, rules: [`Style(for:${path})`, ["color", "red"]] })

  const application = new Page()

  await application.start()

  const content = CapturedRuntime.last!.renderContent()
  const rule = /\.(hx-[\w-]+) \{ color: red; \}/.exec(content)

  application.stop()

  if (!rule) {
    return []
  }

  return [...content.matchAll(/<(\w+)([^>]*)>/g)]
    .filter(([, , attributes]) => new RegExp(String.raw`class="[^"]*\b${rule[1]}\b`).test(attributes))
    .map(([, tag]) => tag)
}

describe("scoped styles", () => {
  afterEach(() => {
    styles.clear()
  })

  describe("given a name", () => {
    it("then reaches the control of the name in the styled template alone", async () => {
      expect(await renderStyled("lead")).toEqual(["p"])
      expect(await renderStyled("frame")).toEqual([])
    })

    it("then reaches into the template of the control before it, one level a segment", async () => {
      expect(await renderStyled("panel.frame")).toEqual(["div"])
    })
  })

  describe("given the slot of a control", () => {
    it("then styles the content projected into it, on that content's roots", async () => {
      expect(await renderStyled("panel.Children")).toEqual(["em", "strong"])
    })

    it("then reaches a control of that content by its name", async () => {
      expect(await renderStyled("panel.Children.note")).toEqual(["em"])
    })
  })

  describe("given a component type", () => {
    it("then matches every component of the level deriving from it - is-a - and no other", async () => {
      expect(await renderStyled("WebPlatformComponent")).toEqual(["em", "strong", "p"])
    })
  })
})
