import { Application, DefinitionSource } from "@heleonix/hx-core"
import type { Component } from "@heleonix/hx-core"
import type {
  IComponentDefinition,
  IComponentOverride,
  IComponentProperty,
  IComponentUsage,
  IDictionaryDefinition,
  IDimension,
  IStyleDefinition,
} from "@heleonix/hx-language"
import { WebServerApplicationRuntime } from "@heleonix/hx-platform-web-server"
import type { ServerNode } from "@heleonix/hx-platform-web-server"

const literal = (name: string, value: unknown): IComponentProperty => ({
  name,
  type: "literal",
  value: JSON.stringify(value),
})

const state = (name: string, value: string): IComponentProperty => ({ name, type: "state", value })

const text = (property: IComponentProperty): IComponentUsage => ({ tag: "Content", properties: [property] })

const dictionary = (name: string, value: string): IComponentProperty => ({
  name,
  type: "dictionary",
  value,
})

const ROW: IComponentUsage = {
  tag: "tr",
  properties: [state("class", "item.cls")],
  children: [
    { tag: "td", properties: [literal("class", "id")], children: [text(state("value", "item.id"))] },
    {
      tag: "td",
      children: [{ tag: "a", properties: [literal("href", "#")], children: [text(literal("value", "x"))] }],
    },
  ],
}

const ROWS = [
  { id: 1, cls: "a" },
  { id: 2, cls: "b" },
  { id: 3, cls: "c" },
]

const templates = new Map<string, IComponentDefinition>()
const styles = new Map<string, IStyleDefinition>()
const dictionaries = new Map<string, IDictionaryDefinition[]>()

function setPage(row: IComponentUsage, overrides: IComponentOverride[] = []): void {
  templates.set("Page", {
    tag: "Page",
    dimension: {},
    children: [
      {
        tag: "table",
        children: [
          {
            tag: "tbody",
            children: [
              {
                tag: "List",
                name: "rows",
                properties: [state("items", "rows"), literal("key", "id")],
                overrides: [{ target: "Item", children: [row] }, ...overrides],
              },
            ],
          },
        ],
      },
    ],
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

class PageDictionaries extends DefinitionSource<IDictionaryDefinition> {
  public loadDefinitions(name: string): Promise<readonly IDictionaryDefinition[]> {
    return Promise.resolve(dictionaries.get(name) ?? [])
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
      dictionaryDefinition: { sources: [PageDictionaries] },
      dimensions: [{ name: "culture", values: ["en-US", "uk-UA"] }],
    })

    this.server = CapturedRuntime.last!
  }

  public write(path: string, value: unknown): void {
    this.state.setValue(`Page:${path}`, value)
  }

  public readAt(fqPropertyName: string): unknown {
    return this.state.getValue(fqPropertyName)
  }

  public writeAt(fqPropertyName: string, value: unknown): void {
    this.state.setValue(fqPropertyName, value)
  }

  // Whether a node of state is kept for the path.
  public hasNode(fqPropertyName: string): boolean {
    return (
      (this.state as unknown as { findInterestNode(name: string): unknown }).findInterestNode(fqPropertyName) !==
      undefined
    )
  }

  public switchDimension(diff: IDimension): Promise<void> {
    return this.dimensions.update(diff)
  }

  // Each row's `tr`, as the component rendering it.
  public collectRows(): Component[] {
    const rows: Component[] = []
    const visit = (component: Component): void => {
      if (component.usage.tag === "Item") {
        rows.push(component.children[0])
      } else {
        component.children.forEach(visit)
      }
    }

    visit(this.rootComponent!)

    return rows
  }

  // The nodes the rows render, in order.
  public collectRowNodes(): ServerNode[] {
    const find = (node: ServerNode, tag: string): ServerNode =>
      node.children.find((child): child is ServerNode => typeof child !== "string" && child.tag === tag)!

    this.server.renderContent()

    const root = (this.server as unknown as { serverDocument: { root: ServerNode } }).serverDocument.root

    return [...find(find(root, "table"), "tbody").children] as ServerNode[]
  }
}

const settle = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

const markup = (cls: string, id: number, cell = ""): string =>
  `<tr class="${cls}"><td class="id">${id}</td><td><a href="#">x</a></td>${cell}</tr>`

// A row whose last cell is named, its title bound.
const NAMED_ROW: IComponentUsage = {
  ...ROW,
  children: [...ROW.children!, { tag: "td", name: "cell", properties: [state("title", "item.cls")] }],
}

const cell = (title: string): string => `<td title="${title}"></td>`

// A row of texts reading dictionary entries, the first one reading none of state.
const LABELED_ROW: IComponentUsage = {
  tag: "tr",
  children: [
    { tag: "td", children: [text(dictionary("value", "Labels.cell"))] },
    { tag: "td", children: [text(dictionary("value", "Labels.row"))] },
  ],
}

describe("static content", () => {
  let app: Page

  beforeEach(() => {
    templates.clear()
    styles.clear()
    dictionaries.clear()
    setPage(ROW)
    app = new Page()
    app.write("rows", ROWS)
  })

  afterEach(() => {
    app.stop()
  })

  describe("given rows of unnamed elements with literal and bound properties and texts", () => {
    it("then renders each row after the first as static content, with no component for its elements", async () => {
      await app.start()

      expect(app.collectRows().map((row) => row.children.length)).toEqual([2, 0, 0])
    })

    it("then renders static rows exactly as rows of components", async () => {
      await app.start()

      expect(app.server.renderContent()).toBe(
        `<table><tbody>${markup("a", 1)}${markup("b", 2)}${markup("c", 3)}</tbody></table>`,
      )
    })

    it("then writes a bound property and a bound text through as their bindings change", async () => {
      await app.start()

      app.write("rows", [ROWS[0], ROWS[1], { id: 3, cls: "changed" }])
      app.write("rows.1.id", 7)
      await settle()

      expect(app.server.renderContent()).toBe(
        `<table><tbody>${markup("a", 1)}${markup("b", 7)}${markup("changed", 3)}</tbody></table>`,
      )
    })

    it("then moves static rows with their nodes and removes a departed one", async () => {
      await app.start()
      const nodes = app.collectRowNodes()

      app.write("rows", [ROWS[2], ROWS[0]])
      await settle()

      const moved = app.collectRowNodes()

      expect(app.server.renderContent()).toBe(`<table><tbody>${markup("c", 3)}${markup("a", 1)}</tbody></table>`)
      expect(moved.length).toBe(2)
      expect(moved[0] === nodes[2] && moved[1] === nodes[0]).toBeTrue()
    })

    it("then keeps every row's nodes across a dimension switch, static or not", async () => {
      await app.start()
      const cells = app.collectRowNodes().map((row) => row.children[0])

      await app.switchDimension({ culture: "uk-UA" })

      const switched = app.collectRowNodes().map((row) => row.children[0])

      expect(switched.every((cell, index) => cell === cells[index])).toBeTrue()
      expect(app.collectRows().map((row) => row.children.length)).toEqual([2, 0, 0])
    })
  })

  describe("given rows whose texts carry their bindings themselves", () => {
    beforeEach(() => {
      setPage({
        ...ROW,
        children: [
          {
            tag: "td",
            properties: [literal("class", "id")],
            children: [{ tag: "Content", type: "state", value: "item.id" }],
          },
          {
            tag: "td",
            children: [
              {
                tag: "a",
                properties: [literal("href", "#")],
                children: [{ tag: "Content", type: "literal", value: '"x"' }],
              },
            ],
          },
        ],
      })
    })

    it("then renders them as texts given by a value property, the first row as components and the rest as static content", async () => {
      await app.start()

      app.write("rows.1.id", 7)
      await settle()

      expect(app.collectRows().map((row) => row.children.length)).toEqual([2, 0, 0])
      expect(app.server.renderContent()).toBe(
        `<table><tbody>${markup("a", 1)}${markup("b", 7)}${markup("c", 3)}</tbody></table>`,
      )
    })
  })

  describe("given rows of texts reading dictionary entries", () => {
    const labels = (row: number, cell: string, text: string): string =>
      `<tr><td>${cell}</td><td>${text} ${row}</td></tr>`

    beforeEach(() => {
      setPage(LABELED_ROW)
      dictionaries.set("Labels", [
        { name: "Labels", dimension: {}, entries: { cell: "Cell", row: "Row {item.id}" } },
        { name: "Labels", dimension: { culture: "uk-UA" }, entries: { cell: "Cell {item.id}", row: "Ряд {item.id}" } },
      ])
    })

    it("then writes a text whose entry reads no state as its value, and one reading state straight to its node, keeping no state for either", async () => {
      await app.start()

      const [, second] = app.collectRows()

      expect(app.server.renderContent()).toBe(
        `<table><tbody>${labels(1, "Cell", "Row")}${labels(2, "Cell", "Row")}${labels(3, "Cell", "Row")}</tbody></table>`,
      )
      expect(app.hasNode(`${second.fqName}:#0`)).toBeFalse()
      expect(app.hasNode(`${second.fqName}:#1`)).toBeFalse()
    })

    it("then resolves it again as the dimension switches, written straight to its node once its entry reads state", async () => {
      await app.start()
      await app.switchDimension({ culture: "uk-UA" })

      app.write("rows.1.id", 7)
      await settle()

      const [, second] = app.collectRows()

      expect(app.server.renderContent()).toBe(
        `<table><tbody><tr><td>Cell 1</td><td>Ряд 1</td></tr><tr><td>Cell 7</td><td>Ряд 7</td></tr><tr><td>Cell 3</td><td>Ряд 3</td></tr></tbody></table>`,
      )
      expect(app.hasNode(`${second.fqName}:#0`)).toBeFalse()
    })
  })

  describe("given a row with a named element nothing else reaches", () => {
    beforeEach(() => {
      setPage(NAMED_ROW)
    })

    it("then renders it as static content too, in each row after the first", async () => {
      await app.start()

      expect(app.collectRows().map((row) => row.children.length)).toEqual([3, 0, 0])
      expect(app.server.renderContent()).toBe(
        `<table><tbody>${markup("a", 1, cell("a"))}${markup("b", 2, cell("b"))}${markup("c", 3, cell("c"))}</tbody></table>`,
      )
    })

    it("then keeps its properties at its own paths, bound both ways as a named control's", async () => {
      await app.start()

      expect(app.readAt("Page.rows.$2.cell:title")).toBe("b")

      app.writeAt("Page.rows.$2.cell:title", "changed")
      await settle()

      expect(app.server.renderContent()).toBe(
        `<table><tbody>${markup("a", 1, cell("a"))}${markup("changed", 2, cell("changed"))}${markup("c", 3, cell("c"))}</tbody></table>`,
      )
    })
  })

  describe("given a row with a named element a style scopes a rule to", () => {
    it("then renders every row as components, so the rule styles the element", async () => {
      styles.set("Page", { name: "Page", dimension: {}, rules: ["Style(for:rows.Item.cell)", ["color", "red"]] })
      setPage(NAMED_ROW)

      await app.start()

      expect(app.collectRows().map((row) => row.children.length)).toEqual([3, 3, 3])
    })
  })

  describe("given a row with a named element its scope addresses a property to", () => {
    it("then renders every row as components, so the property reaches the element", async () => {
      templates.set("Row", { tag: "Row", dimension: {}, children: [NAMED_ROW] })
      setPage({ tag: "Row", properties: [literal("cell:title", "addressed")] })

      await app.start()

      expect(app.collectRows().map((row) => row.children[0].children.length)).toEqual([3, 3, 3])
    })
  })

  describe("given a style for a tag of the row", () => {
    it("then renders every row as components, so each element of the tag is styled", async () => {
      styles.set("td", { name: "td", dimension: {}, rules: ["", ["color", "red"]] })

      await app.start()

      expect(app.collectRows().map((row) => row.children.length)).toEqual([2, 2, 2])
    })
  })

  describe("given a style scoping a rule to every control of a level, `*`", () => {
    it("then styles each control the page's template builds - the list on its rows' roots - leaving the rows static", async () => {
      styles.set("Page", { name: "Page", dimension: {}, rules: ["Style(for:*)", ["color", "red"]] })

      await app.start()

      expect(app.collectRows().map((row) => row.children.length)).toEqual([2, 0, 0])
      expect(app.server.renderContent()).toMatch(
        /^<style>\.(hx-[\w-]+) \{ color: red; \}<\/style><table class="\1"><tbody class="\1"><tr class="a \1"><td class="id">1<\/td>/,
      )
    })

    it("then renders every row as components when its path reaches the rows' level, styling each of their controls", async () => {
      styles.set("Page", { name: "Page", dimension: {}, rules: ["Style(for:rows.*.*)", ["color", "red"]] })

      await app.start()

      const content = app.server.renderContent()
      const [, cls] = /\.(hx-[\w-]+) \{ color: red; \}/.exec(content)!

      expect(app.collectRows().map((row) => row.children.length)).toEqual([2, 2, 2])
      expect(content.match(new RegExp(`<tr class="[^"]*\\b${cls}\\b`, "g"))?.length).toBe(3)
      expect(content.match(new RegExp(`<td class="[^"]*\\b${cls}\\b`, "g"))?.length).toBe(6)
    })
  })

  describe("given an override reaching into the rows", () => {
    it("then renders every row as components, so the override applies to each", async () => {
      setPage(ROW, [{ target: "Item.Content", children: [] }])

      await app.start()

      expect(app.collectRows().map((row) => row.children.length)).toEqual([2, 2, 2])
    })
  })

  describe("given a handler following controls among the rows", () => {
    const addHandler = (event: string, isFirst: boolean): void => {
      const page = templates.get("Page")!
      const handler: IComponentUsage = { tag: "OnRaising", properties: [literal("event", event)] }

      templates.set("Page", {
        ...page,
        children: isFirst ? [handler, ...page.children!] : [...page.children!, handler],
      })
    }

    for (const isFirst of [true, false]) {
      it(`then renders every row as components when it stands ${isFirst ? "before" : "after"} them`, async () => {
        addHandler("**.a:click", isFirst)

        await app.start()
        await settle()

        expect(app.collectRows().map((row) => row.children.length)).toEqual([2, 2, 2])
        expect(app.server.renderContent()).toBe(
          `<table><tbody>${markup("a", 1)}${markup("b", 2)}${markup("c", 3)}</tbody></table>`,
        )
      })
    }

    it("then renders static content it reaches nothing in as before", async () => {
      addHandler("**.span:click", false)

      await app.start()
      await settle()

      expect(app.collectRows().map((row) => row.children.length)).toEqual([2, 0, 0])
    })
  })
})
