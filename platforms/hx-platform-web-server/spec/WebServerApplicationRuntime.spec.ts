import { Application, DefinitionSource } from "@heleonix/hx-core"
import type { IComponentDefinition, IStyleDefinition, IThemeDefinition } from "@heleonix/hx-language"
import { WebServerApplicationRuntime } from "@heleonix/hx-platform-web-server"

const page: IComponentDefinition = {
  tag: "Page",
  dimension: {},
  children: [
    {
      tag: "h1",
      name: "title",
      properties: [{ name: "class", binding: { type: "literal", value: '"lead"' } }],
      children: [
        {
          tag: "Content",
          name: "content",
          properties: [{ name: "value", binding: { type: "literal", value: '"Fish & <Chips>"' } }],
        },
      ],
    },
    {
      tag: "input",
      name: "field",
      properties: [
        { name: "value", binding: { type: "literal", value: '"Ann"' } },
        { name: "disabled", binding: { type: "literal", value: "true" } },
        { name: "onclick", binding: { type: "literal", value: '"alert(1)"' } },
        { name: "input.target.value", binding: { type: "state", value: "name" } },
      ],
    },
  ],
}

const style: IStyleDefinition = {
  name: "Page",
  dimension: {},
  rules: { "": { color: "{$Colors.text}" }, "Style(for:title)": { "font-weight": "700" } },
}

const theme: IThemeDefinition = {
  name: "Page",
  dimension: {},
  tokens: { Colors: { text: "#123456", accent: "{$Colors.text}" } },
}

class PageComponents extends DefinitionSource<IComponentDefinition> {
  public loadDefinitions(name: string): Promise<readonly IComponentDefinition[]> {
    return Promise.resolve(name === page.tag ? [page] : [])
  }
}

class PageStyles extends DefinitionSource<IStyleDefinition> {
  public loadDefinitions(name: string): Promise<readonly IStyleDefinition[]> {
    return Promise.resolve(name === style.name ? [style] : [])
  }
}

class PageThemes extends DefinitionSource<IThemeDefinition> {
  public loadDefinitions(name: string): Promise<readonly IThemeDefinition[]> {
    return Promise.resolve(name === theme.name ? [theme] : [])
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
      themeDefinition: { sources: [PageThemes] },
    })
  }
}

async function render(): Promise<{ attributes: string; content: string; application: Page }> {
  const application = new Page()
  const runtime = CapturedRuntime.last!

  await application.start()

  return { attributes: runtime.renderAttributes(), content: runtime.renderContent(), application }
}

describe("WebServerApplicationRuntime", () => {
  it("then renders the theme's variables onto the root element, an alias as a var() chain", async () => {
    const { attributes, application } = await render()

    expect(attributes).toMatch(/^style="--hx-[\w-]+: #123456; --hx-[\w-]+: var\(--hx-[\w-]+\)"$/)

    application.stop()
  })

  it("then renders the components with escaped content, the classes of their rules and the sheet holding them", async () => {
    const { content, application } = await render()

    expect(content).toMatch(
      new RegExp(
        String.raw`^<style>\.(hx-[\w-]+) \{ color: var\(--hx-[\w-]+\); \}\n\.(hx-[\w-]+) \{ font-weight: 700; \}<\/style>` +
          String.raw`<h1 class="lead \1 \2">Fish &amp; &lt;Chips&gt;<\/h1><input class="\1" value="Ann" disabled="">$`,
      ),
    )
    expect(content).not.toContain("</input>")

    application.stop()
  })

  it("then puts the page's own rule on every element the page renders at its top level, having none of its own", async () => {
    const { content, application } = await render()
    const [, own] = /^<style>\.(hx-[\w-]+) \{ color:/.exec(content)!

    expect(content.match(new RegExp(String.raw`class="[^"]*\b${own}\b`, "g"))?.length).toBe(2)

    application.stop()
  })

  it("then leaves events, paths into them and handler properties out of the markup", async () => {
    const { content, application } = await render()

    expect(content).not.toContain("onclick")
    expect(content).not.toContain("input.target")
    expect(content).not.toContain("alert")

    application.stop()
  })

  it("then renders the same markup for every run, so a client built from it finds what it would build", async () => {
    const first = await render()
    const second = await render()

    expect(second.attributes).toBe(first.attributes)
    expect(second.content).toBe(first.content)

    first.application.stop()
    second.application.stop()
  })

  it("then takes its theme and sheets back off the root element on stop", async () => {
    const { application } = await render()
    const runtime = CapturedRuntime.last!

    application.stop()

    expect(runtime.renderAttributes()).toBe("")
    expect(runtime.renderContent()).not.toContain("<style>")
  })
})
