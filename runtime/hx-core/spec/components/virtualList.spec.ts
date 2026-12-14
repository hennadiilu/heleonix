import type { Component, IViewport, IViewportDriver, IViewportSpan, Orientation } from "@heleonix/hx-core"
import type { IComponentOverride, IComponentProperty, IComponentUsage } from "@heleonix/hx-language"
import {
  Step,
  TestApplication,
  literal,
  property,
  setTemplate,
  settle,
  state,
  templates,
  viewports,
} from "./statementFakes"

// A viewport a test lays out: what is in view, how big each position measures,
// and what the list asked of it. Like a platform measuring the last frame, it
// sizes each item by the position it held when the list last laid it out.
class FakeViewport implements IViewport {
  public readonly spacerTag = "spacer"

  public span: IViewportSpan | undefined

  public readonly layouts: { startSize: number; endSize: number; items: number }[] = []

  public readonly scrolls: number[] = []

  public isDisposed = false

  private readonly laidOut = new Map<Component, number>()

  public constructor(
    public readonly orientation: Orientation,
    private readonly onChange: () => void,
    private readonly readIndex: (item: Component) => unknown,
    private readonly readKey: (item: Component) => string | undefined,
  ) {}

  public sizeOf: (index: number, name: string | undefined) => number | undefined = () => undefined

  public readSpan(): IViewportSpan | undefined {
    return this.span
  }

  public readSize(item: Component): number | undefined {
    const index = this.laidOut.get(item)

    return index === undefined ? undefined : this.sizeOf(index, this.readKey(item))
  }

  public layOut(
    _start: Component,
    startSize: number,
    _end: Component,
    endSize: number,
    items: readonly Component[],
  ): void {
    this.layouts.push({ startSize, endSize, items: items.length })

    for (const item of items) {
      const index = this.readIndex(item)

      if (typeof index === "number") {
        this.laidOut.set(item, index)
      }
    }
  }

  public scrollTo(offset: number): void {
    this.scrolls.push(offset)

    if (this.span) {
      this.span = { start: offset, end: offset + this.span.end - this.span.start }
    }
  }

  public dispose(): void {
    this.isDisposed = true
  }

  public async show(span: IViewportSpan): Promise<void> {
    this.span = span
    this.onChange()
    await settle()
  }
}

class FakeViewportDriver implements IViewportDriver {
  public readonly viewports: FakeViewport[] = []

  public constructor(
    private readonly readIndex: (item: Component) => unknown,
    private readonly readKey: (item: Component) => string | undefined,
  ) {}

  public createViewport(_component: Component, orientation: Orientation, onChange: () => void): IViewport {
    const viewport = new FakeViewport(orientation, onChange, this.readIndex, this.readKey)

    this.viewports.push(viewport)

    return viewport
  }
}

function list(properties: IComponentProperty[], overrides: IComponentOverride[] = []): IComponentUsage {
  return { tag: "List", name: "rows", properties: [property("items", state("rows")), ...properties], overrides }
}

function filler(tag: string): IComponentOverride {
  return { target: tag, children: [{ tag: "Step", properties: [property("label", literal(tag))] }] }
}

function range(count: number): number[] {
  return Array.from({ length: count }, (_, index) => index)
}

function rows(prefix: string, count: number): { id: string }[] {
  return range(count).map((index) => ({ id: `${prefix}${index}` }))
}

describe("a List given its items' size", () => {
  let app: TestApplication
  let driver: FakeViewportDriver

  beforeEach(() => {
    templates.clear()
    Step.gate = undefined
    templates.set("Step", { tag: "Step", dimension: {}, type: "Step" })
    templates.set("spacer", { tag: "spacer", dimension: {}, type: "FakeElement" })
    driver = new FakeViewportDriver((item) => readItem(item, "index"), readKey)
    viewports.driver = driver
    app = new TestApplication()
  })

  afterEach(() => {
    app.stop()
    viewports.driver = undefined
  })

  function findList(): Component {
    return app.getRoot()!.children[0]
  }

  function readItem(item: Component, property: string): unknown {
    return app.read(`${item.fqName.slice("TestApplication.".length)}:${property}`)
  }

  // What tells the item an item component shows apart: its key, or its position.
  function readKey(item: Component): string | undefined {
    const value = readItem(item, "item")

    return value === undefined
      ? undefined
      : String(value !== null && typeof value === "object" ? (value as { id: unknown }).id : value)
  }

  // What the list renders between its spacers: item names, and `#` for a placeholder.
  function readRendered(): string[] {
    return findList()
      .children.filter((child) => child.usage.tag !== "spacer")
      .map((child) => (child.usage.tag === "Item" ? readKey(child)! : `#${child.usage.tag}`))
  }

  function findViewport(): FakeViewport {
    return driver.viewports[driver.viewports.length - 1]
  }

  async function start(properties: IComponentProperty[], rows: unknown[], overrides: IComponentOverride[] = []) {
    setTemplate("TestApplication", [list(properties, overrides)])
    app.write("rows", rows)
    await app.start()
    await settle()
  }

  describe("given no platform measuring layout", () => {
    it("then renders every item", async () => {
      app.stop()
      viewports.driver = undefined
      app = new TestApplication()
      await start([property("itemSize", literal(50))], range(30))

      expect(readRendered().length).toBe(30)
    })
  })

  describe("given none, without itemSize or estimatedItemSize", () => {
    it("then renders every item, asking for no viewport", async () => {
      await start([], range(30))

      expect(readRendered().length).toBe(30)
      expect(driver.viewports).toEqual([])
    })
  })

  describe("before it knows what is in view", () => {
    it("then renders the first initialCount items, a spacer keeping the room of the rest", async () => {
      await start([property("itemSize", literal(50))], range(100))

      expect(readRendered()).toEqual(range(10).map(String))
      expect(findViewport().layouts.at(-1)).toEqual({ startSize: 0, endSize: 90 * 50, items: 10 })
    })
  })

  describe("once it knows what is in view", () => {
    it("then renders only those items and overscan more on each side", async () => {
      await start([property("itemSize", literal(50)), property("overscan", literal(2))], range(100))
      await findViewport().show({ start: 500, end: 800 })

      expect(readRendered()).toEqual(range(18).slice(8).map(String))
      expect(findViewport().layouts.at(-1)).toEqual({ startSize: 8 * 50, endSize: 82 * 50, items: 10 })
    })

    for (const [sizing, isRendered] of [
      ["itemSize", false],
      ["estimatedItemSize", true],
    ] as const) {
      it(`then ${isRendered ? "renders again" : "renders nothing"} when told of a change with the view where it was, given ${sizing}`, async () => {
        await start([property(sizing, literal(50)), property("overscan", literal(0))], range(100))
        await findViewport().show({ start: 500, end: 800 })

        const layouts = findViewport().layouts.length

        await findViewport().show({ start: 500, end: 800 })

        expect(findViewport().layouts.length > layouts).toBe(isRendered)
      })
    }

    it("then keeps the components of the items still in view as it scrolls", async () => {
      await start([property("itemSize", literal(50)), property("overscan", literal(0))], range(100))
      await findViewport().show({ start: 500, end: 800 })

      const kept = findList().children.find((child) => readKey(child) === "12")

      await findViewport().show({ start: 550, end: 850 })

      expect(readRendered()).toEqual(range(17).slice(11).map(String))
      expect(findList().children.find((child) => readKey(child) === "12")).toBe(kept)
    })

    it("then lends the component of each item scrolled out of view to one scrolled in, building none", async () => {
      await start([property("itemSize", literal(50)), property("overscan", literal(0))], range(100))
      await findViewport().show({ start: 500, end: 800 })

      const components = new Set(findList().children)

      await findViewport().show({ start: 800, end: 1100 })

      expect(readRendered()).toEqual(range(22).slice(16).map(String))
      expect(new Set(findList().children)).toEqual(components)
      expect(findList().children.map((child) => readItem(child, "index"))).toEqual([
        undefined,
        ...range(22).slice(16),
        undefined,
      ])
    })

    it("then builds a component for each item scrolled in when each is measured, keeping none of those gone", async () => {
      await start([property("estimatedItemSize", literal(50)), property("overscan", literal(0))], range(100))
      await findViewport().show({ start: 500, end: 800 })

      const components = findList().children.filter((child) => child.usage.tag === "Item")

      await findViewport().show({ start: 800, end: 1100 })

      expect(readRendered()).toEqual(range(22).slice(16).map(String))
      expect(findList().children.some((child) => components.includes(child))).toBeFalse()
    })

    it("then follows the items as measured, scrolling by what those above the view grew", async () => {
      await start([property("estimatedItemSize", literal(50)), property("overscan", literal(2))], range(100))

      const viewport = findViewport()

      viewport.sizeOf = (index) => (index === 5 ? 80 : 50)
      await viewport.show({ start: 0, end: 600 })
      await viewport.show({ start: 500, end: 600 })

      expect(readRendered()).toEqual(range(14).slice(7).map(String))
      expect(viewport.layouts.at(-1)?.startSize).toBe(7 * 50 + 30)
      expect(viewport.scrolls).toEqual([])

      viewport.sizeOf = (index) => (index === 5 ? 80 : index === 7 ? 100 : 50)
      await viewport.show({ start: 500, end: 600 })

      expect(viewport.scrolls).toEqual([550])
    })
  })

  describe("given key", () => {
    const key = property("key", literal("id"))

    it("then keeps each item's measured size with it as the items move, following a reordering where it leads", async () => {
      await start([key, property("estimatedItemSize", literal(50)), property("overscan", literal(0))], rows("r", 20))

      const viewport = findViewport()

      viewport.sizeOf = (_, name) => (name === "r1" ? 80 : 50)
      await viewport.show({ start: 0, end: 300 })
      viewport.sizeOf = () => undefined
      app.write("rows", rows("r", 20).reverse())
      await settle()

      expect(readRendered()).toEqual(["r19", "r18", "r17", "r16", "r15", "r14"])
      expect(viewport.layouts.at(-1)).toEqual({ startSize: 0, endSize: 14 * 50 + 30, items: 6 })
      expect(viewport.scrolls).toEqual([])
    })

    it("then leaves the items in view where they are as items are added before them", async () => {
      await start([key, property("itemSize", literal(50)), property("overscan", literal(0))], rows("r", 20))
      await findViewport().show({ start: 110, end: 310 })

      app.write("rows", [...rows("n", 10), ...rows("r", 20)])
      await settle()

      expect(findViewport().scrolls).toEqual([610])
      expect(readRendered()).toEqual(["r2", "r3", "r4", "r5", "r6"])
    })

    it("then leaves the items in view where they are as more are added before them than it looks around them for", async () => {
      await start([key, property("itemSize", literal(50)), property("overscan", literal(0))], rows("r", 20))
      await findViewport().show({ start: 110, end: 310 })

      app.write("rows", [...rows("n", 50), ...rows("r", 20)])
      await settle()

      expect(findViewport().scrolls).toEqual([2610])
      expect(readRendered()).toEqual(["r2", "r3", "r4", "r5", "r6"])
    })

    it("then keeps a measured size with its item as it moves farther than it looks around it for", async () => {
      await start([key, property("estimatedItemSize", literal(50)), property("overscan", literal(0))], rows("r", 100))

      const viewport = findViewport()

      viewport.sizeOf = (_, name) => (name === "r1" ? 80 : 50)
      await viewport.show({ start: 0, end: 300 })
      viewport.sizeOf = () => undefined
      app.write("rows", rows("r", 100).reverse())
      await settle()

      expect(readRendered()).toEqual(["r99", "r98", "r97", "r96", "r95", "r94"])
      expect(viewport.layouts.at(-1)).toEqual({ startSize: 0, endSize: 94 * 50 + 30, items: 6 })
    })

    it("then keeps the item in view where it was as those added before it measure, wherever the view starts", async () => {
      await start([key, property("estimatedItemSize", literal(50)), property("overscan", literal(2))], rows("m", 20))

      const viewport = findViewport()

      viewport.sizeOf = () => 40
      await viewport.show({ start: -16, end: 184 })
      app.write("rows", [...rows("o", 10), ...rows("m", 20)])
      await settle()

      expect(viewport.scrolls).toEqual([484])

      await viewport.show({ start: 484, end: 684 })

      expect(viewport.scrolls).toEqual([484, 454])
    })

    for (const [moved, move] of [
      ["scrolled", (_app: TestApplication, viewport: FakeViewport) => viewport.show({ start: 550, end: 750 })],
      [
        "scrolled to",
        async (application: TestApplication) => {
          application.write("target", 11)
          await settle()
        },
      ],
    ] as const) {
      it(`then lets an item it kept go once ${moved} away, an item resizing in view moving no other`, async () => {
        await start(
          [
            key,
            property("estimatedItemSize", literal(50)),
            property("overscan", literal(3)),
            property("scrollTo", state("target")),
          ],
          rows("m", 20),
        )

        const viewport = findViewport()

        viewport.sizeOf = () => 50
        await viewport.show({ start: 100, end: 300 })
        app.write("rows", [...rows("o", 10), ...rows("m", 20)])
        await settle()
        await viewport.show({ start: 600, end: 800 })
        await move(app, viewport)

        const scrolls = [...viewport.scrolls]

        viewport.sizeOf = (_, name) => (name === "m1" ? 90 : 50)
        await viewport.show({ start: 550, end: 750 })

        expect(viewport.scrolls).toEqual(scrolls)
      })
    }

    it("then keeps each item's component as it moves in view, one of all the same size", async () => {
      await start([key, property("itemSize", literal(50)), property("overscan", literal(0))], rows("r", 20))
      await findViewport().show({ start: 0, end: 200 })

      const findItems = (): Component[] => findList().children.filter((child) => child.usage.tag === "Item")
      const byKey = new Map(findItems().map((child) => [readKey(child), child]))

      app.write("rows", [...rows("r", 4).reverse(), ...rows("r", 20).slice(4)])
      await settle()

      expect(readRendered()).toEqual(["r3", "r2", "r1", "r0"])

      for (const child of findItems()) {
        expect(child).toBe(byKey.get(readKey(child))!)
      }
    })

    it("then leaves them where they are as items before them are removed", async () => {
      await start([key, property("itemSize", literal(50)), property("overscan", literal(0))], rows("r", 20))
      await findViewport().show({ start: 500, end: 700 })

      app.write("rows", rows("r", 20).slice(5))
      await settle()

      expect(findViewport().scrolls).toEqual([250])
      expect(readRendered()).toEqual(["r10", "r11", "r12", "r13"])
    })
  })

  describe("given stickToEnd", () => {
    const stickToEnd = property("stickToEnd", literal(true))

    it("then starts at its end, rendering the last items until it knows what is in view", async () => {
      await start([property("itemSize", literal(50)), stickToEnd], range(100))

      expect(readRendered()).toEqual(range(100).slice(90).map(String))
      expect(findViewport().layouts.at(-1)).toEqual({ startSize: 4500, endSize: 0, items: 10 })

      await findViewport().show({ start: 0, end: 300 })

      expect(findViewport().scrolls).toEqual([4700])
      expect(readRendered()).toEqual(range(100).slice(91).map(String))

      await findViewport().show({ start: 4716, end: 5016 })

      expect(findViewport().scrolls).toEqual([4700])
    })

    it("then stays at its end as the items rendered above the view measure smaller than estimated", async () => {
      await start(
        [property("estimatedItemSize", literal(50)), property("overscan", literal(4)), stickToEnd],
        range(100),
      )

      const viewport = findViewport()

      viewport.sizeOf = () => 40
      await viewport.show({ start: 0, end: 300 })

      expect(viewport.scrolls).toEqual([4600])

      await viewport.show({ start: 4580, end: 4880 })

      expect(viewport.scrolls).toEqual([4600])
    })

    it("then keeps its end in view as items are added while there, not once scrolled back from it", async () => {
      await start([property("itemSize", literal(50)), stickToEnd], range(100))

      const viewport = findViewport()

      await viewport.show({ start: 0, end: 300 })
      app.write("rows", range(102))
      await settle()

      expect(viewport.scrolls).toEqual([4700, 4800])

      await viewport.show({ start: 4000, end: 4300 })
      app.write("rows", range(105))
      await settle()

      expect(viewport.scrolls).toEqual([4700, 4800])

      await viewport.show({ start: 4950, end: 5250 })
      app.write("rows", range(110))
      await settle()

      expect(viewport.scrolls).toEqual([4700, 4800, 5200])
    })

    it("then leaves the items in view where they are as older ones load before them, scrolled back", async () => {
      await start(
        [
          property("key", literal("id")),
          property("itemSize", literal(50)),
          property("overscan", literal(0)),
          stickToEnd,
        ],
        rows("m", 20),
      )

      const viewport = findViewport()

      await viewport.show({ start: 0, end: 200 })
      await viewport.show({ start: 0, end: 200 })
      app.write("rows", [...rows("o", 10), ...rows("m", 20)])
      await settle()

      expect(viewport.scrolls).toEqual([800, 500])
      expect(readRendered()).toEqual(["m0", "m1", "m2", "m3"])
    })
  })

  describe("given more positions than items loaded", () => {
    it("then shows a placeholder for each position in view whose item is missing", async () => {
      await start(
        [property("itemSize", literal(50)), property("total", literal(100)), property("overscan", literal(0))],
        range(5),
        [filler("Placeholder")],
      )
      await findViewport().show({ start: 150, end: 400 })

      expect(readRendered()).toEqual(["3", "4", "#Placeholder", "#Placeholder", "#Placeholder"])
      expect(findViewport().layouts.at(-1)).toEqual({ startSize: 150, endSize: 92 * 50, items: 5 })
    })

    it("then stops at the first missing item without a Placeholder, the spacer keeping the room of the rest", async () => {
      await start(
        [property("itemSize", literal(50)), property("total", literal(100)), property("overscan", literal(0))],
        range(5),
      )
      await findViewport().show({ start: 150, end: 400 })

      expect(readRendered()).toEqual(["3", "4"])
      expect(findViewport().layouts.at(-1)).toEqual({ startSize: 150, endSize: 95 * 50, items: 2 })
    })
  })

  describe("given its view nearing an edge", () => {
    it("then raises endReached once, again only once there are more positions", async () => {
      await start([property("itemSize", literal(50)), property("threshold", literal(2))], range(20))

      const reached = app.record("rows:endReached")
      const ranges = app.record("rows:rangeChanged")

      await findViewport().show({ start: 0, end: 300 })
      await findViewport().show({ start: 700, end: 900 })
      await findViewport().show({ start: 750, end: 950 })

      expect(reached).toEqual([{ count: 20 }])
      expect(ranges).toEqual([
        { first: 0, last: 5 },
        { first: 14, last: 17 },
        { first: 15, last: 18 },
      ])

      app.write("rows", range(30))
      await settle()
      await findViewport().show({ start: 1250, end: 1450 })

      expect(reached).toEqual([{ count: 20 }, { count: 30 }])
    })

    it("then raises endReached again once the view left the end and came back, the count unchanged", async () => {
      await start([property("itemSize", literal(50)), property("threshold", literal(2))], range(20))

      const reached = app.record("rows:endReached")

      await findViewport().show({ start: 750, end: 950 })
      await findViewport().show({ start: 0, end: 200 })
      await findViewport().show({ start: 750, end: 950 })

      expect(reached).toEqual([{ count: 20 }, { count: 20 }])
    })

    it("then raises endReached once in view with no items, so the first page loads", async () => {
      await start([property("itemSize", literal(50))], [])

      const reached = app.record("rows:endReached")
      const started = app.record("rows:startReached")

      await findViewport().show({ start: 0, end: 300 })
      await findViewport().show({ start: 0, end: 310 })

      expect(reached).toEqual([{ count: 0 }])
      expect(started).toEqual([])
    })

    it("then waits while loading", async () => {
      await start(
        [property("itemSize", literal(50)), property("threshold", literal(2)), property("loading", state("busy"))],
        range(20),
      )

      const reached = app.record("rows:endReached")

      app.write("busy", true)
      await findViewport().show({ start: 750, end: 950 })

      expect(reached).toEqual([])

      app.write("busy", false)
      await settle()
      await findViewport().show({ start: 760, end: 960 })

      expect(reached).toEqual([{ count: 20 }])
    })

    it("then raises startReached near the start", async () => {
      await start([property("itemSize", literal(50)), property("threshold", literal(1))], range(20))

      const reached = app.record("rows:startReached")

      await findViewport().show({ start: 300, end: 500 })
      await findViewport().show({ start: 0, end: 200 })

      expect(reached).toEqual([{ count: 20 }])
    })
  })

  describe("given scrollTo", () => {
    it("then scrolls to that position's offset once it knows what is in view", async () => {
      await start([property("itemSize", literal(50)), property("scrollTo", state("target"))], range(100))
      await findViewport().show({ start: 0, end: 300 })

      app.write("target", 40)
      await settle()

      expect(findViewport().scrolls).toEqual([2000])
      expect(readRendered()).toEqual(range(49).slice(37).map(String))
    })

    it("then places that position at the start, center or end of the view as scrollAlign says, or nearest", async () => {
      await start(
        [
          property("itemSize", literal(50)),
          property("scrollTo", state("target")),
          property("scrollAlign", state("align")),
        ],
        range(100),
      )
      await findViewport().show({ start: 0, end: 300 })

      for (const [align, target] of [
        ["end", 40],
        ["center", 41],
        ["nearest", 42],
        ["nearest", 50],
        ["nearest", 44],
      ] as const) {
        app.write("align", align)
        app.write("target", target)
        await settle()
      }

      expect(findViewport().scrolls).toEqual([1750, 1925, 2250, 2200])
    })
  })

  describe("when destroyed", () => {
    it("then lets its viewport go", async () => {
      await start([property("itemSize", literal(50))], range(100))

      const viewport = findViewport()

      app.stop()

      expect(viewport.isDisposed).toBeTrue()
    })
  })
})

describe("a List's Empty and Loading parts", () => {
  let app: TestApplication

  beforeEach(() => {
    templates.clear()
    Step.gate = undefined
    templates.set("Step", { tag: "Step", dimension: {}, type: "Step" })
    viewports.driver = undefined
    app = new TestApplication()
  })

  afterEach(() => {
    app.stop()
  })

  function readTags(): string[] {
    return app.getRoot()!.children[0].children.map((child) => (child.usage.tag === "Item" ? "Item" : child.usage.tag))
  }

  async function start(rows: unknown[], overrides: IComponentOverride[]): Promise<void> {
    setTemplate("TestApplication", [list([property("loading", state("busy"))], overrides)])
    app.write("rows", rows)
    await app.start()
    await settle()
  }

  it("then renders Empty while there are no items and none load", async () => {
    await start([], [filler("Empty"), filler("Loading")])

    expect(readTags()).toEqual(["Empty"])

    app.write("busy", true)
    await settle()

    expect(readTags()).toEqual(["Loading"])

    app.write("rows", [1, 2])
    await settle()

    expect(readTags()).toEqual(["Item", "Item", "Loading"])
  })

  it("then renders neither without a component given for it, whatever the application's components are named", async () => {
    templates.set("Empty", {
      tag: "Empty",
      dimension: {},
      children: [{ tag: "Step", properties: [property("label", literal("app"))] }],
    })
    await start([], [])

    expect(readTags()).toEqual([])
  })
})
