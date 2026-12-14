import { Application, ApplicationRuntime, DefinitionSource, PlatformComponent } from "@heleonix/hx-core"
import { findControl } from "./statementFakes"
import type {
  IComponentContext,
  IComponentDriver,
  IScheduler,
  IStyleDriver,
  IThemeDriver,
  SchedulerJob,
} from "@heleonix/hx-core"
import type {
  IBindingExpression,
  IComponentDefinition,
  IComponentProperty,
  IComponentUsage,
  IDimension,
} from "@heleonix/hx-language"

class FakeElement extends PlatformComponent {
  public static readonly hxName = "FakeElement"

  public static received: [string, unknown][] = []

  public static contents: [string, string][] = []

  public override mount(): void {}

  public override setProperty(property: string, value: unknown): void {
    FakeElement.received.push([`${this.usage.name ?? "?"}:${property}`, value])
  }

  public override setContent(text: string): void {
    FakeElement.contents.push([this.usage.name ?? "?", text])
  }
}

class TestScheduler implements IScheduler {
  private readonly jobs = new Set<SchedulerJob>()

  public scheduleCompute(job: SchedulerJob): void {
    if (this.jobs.size === 0) {
      queueMicrotask(this.flush)
    }

    this.jobs.add(job)
  }

  public scheduleCommit(job: SchedulerJob): void {
    void job()
  }

  public hold(): { dispose: () => void } {
    return { dispose: () => {} }
  }

  private readonly flush = (): void => {
    const jobs = [...this.jobs]

    this.jobs.clear()

    for (const job of jobs) {
      void Promise.resolve().then(job)
    }
  }
}

class StubRuntime extends ApplicationRuntime {
  private readonly testScheduler = new TestScheduler()

  public get componentDriver(): IComponentDriver {
    return { createRootHost: (_selector: string, context: IComponentContext) => new FakeElement(context) }
  }

  public get themeDriver(): IThemeDriver {
    return { apply: () => {} }
  }

  public get styleDriver(): IStyleDriver {
    return {
      insertRule: () => {},
      remove: () => {},
      createEffect: () => ({}) as ReturnType<IStyleDriver["createEffect"]>,
    }
  }

  public get scheduler(): IScheduler {
    return this.testScheduler
  }

  public stop(): void {}
}

const templates = new Map<string, IComponentDefinition[]>()

class TemplateSource extends DefinitionSource<IComponentDefinition> {
  public loadDefinitions(name: string): Promise<readonly IComponentDefinition[]> {
    return Promise.resolve(templates.get(name) ?? [])
  }
}

class TestApplication extends Application {
  public constructor() {
    super("TestApplication", {
      runtime: StubRuntime,
      componentDefinition: { sources: [TemplateSource] },
      dimensions: [{ name: "culture", values: ["en-US", "uk-UA"] }],
      components: [FakeElement],
    })
  }

  public write(path: string, value: unknown): void {
    this.state.setValue(`TestApplication:${path}`, value)
  }

  public read(path: string): unknown {
    return this.state.getValue(`TestApplication${path.startsWith(".") ? "" : ":"}${path}`)
  }

  public emit(fqEventName: string, payload: object): void {
    const separator = fqEventName.lastIndexOf(":")
    const control = findControl(this.rootComponent, fqEventName.slice(0, separator))

    control!["context"].components.raiseEvent(control!, fqEventName.slice(separator + 1), () => payload)
  }

  public changeDimension(diff: IDimension): Promise<void> {
    return this.dimensions.update(diff)
  }
}

function state(path: string): IBindingExpression {
  return { type: "state", value: path }
}

function literal(value: unknown): IBindingExpression {
  return { type: "literal", value: JSON.stringify(value) }
}

function property(name: string, binding: IBindingExpression): IComponentProperty {
  return { name, ...binding }
}

function use(tag: string, name: string | undefined, properties: IComponentProperty[] = []): IComponentUsage {
  const usage: IComponentUsage = { tag, properties }

  if (name !== undefined) {
    usage.name = name
  }

  return usage
}

function wrap(...children: IComponentUsage[]): IComponentUsage {
  return { tag: "box", children }
}

function setTemplate(tag: string, children: IComponentUsage[], dimension: IDimension = {}): void {
  const variants = (templates.get(tag) ?? []).filter(
    (variant) => JSON.stringify(variant.dimension) !== JSON.stringify(dimension),
  )

  templates.set(tag, [...variants, { tag, dimension, children }])
}

function collectReceived(control: string): unknown[] {
  return FakeElement.received.filter(([path]) => path.startsWith(`${control}:`)).map(([path, value]) => [path, value])
}

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve))

describe("A named control", () => {
  let app: TestApplication

  beforeEach(() => {
    templates.clear()

    for (const tag of ["box", "item", "probe"]) {
      templates.set(tag, [{ tag, dimension: {}, type: "FakeElement" }])
    }

    setTemplate("Cmpnt1", [wrap(use("item", "c2", [property("p", literal(1))]))])
    setTemplate("Cmpnt", [wrap(use("Cmpnt1", "c1"))])
    setTemplate("MyForm", [use("Cmpnt", "c", [property("c1.c2:p", literal(2))])])
    FakeElement.received = []
    FakeElement.contents = []
    app = new TestApplication()
  })

  afterEach(() => {
    app.stop()
  })

  describe("given wrapped in unnamed elements of the templates defining it", () => {
    it("then is reached through those templates by its usage's names, its own value overridden", async () => {
      setTemplate("TestApplication", [use("Cmpnt", "c", [property("c1.c2:p", literal(2))])])

      await app.start()

      expect(collectReceived("c2")).toEqual([["c2:p", 2]])
    })

    it("then is reached from a template further out too, the outermost usage setting it", async () => {
      setTemplate("TestApplication", [use("MyForm", "form", [property("c.c1.c2:p", literal(3))])])

      await app.start()

      expect(collectReceived("c2")).toEqual([["c2:p", 3]])
    })

    it("then is read by the same path a binding names", async () => {
      setTemplate("TestApplication", [
        use("Cmpnt", "c"),
        use("probe", "probe", [property("value", state("c.c1.c2:p"))]),
      ])

      await app.start()

      expect(collectReceived("probe")).toEqual([["probe:value", 1]])
    })

    it("then receives a property only an enclosing usage sets", async () => {
      setTemplate("Cmpnt1", [wrap(use("item", "c2"))])
      setTemplate("TestApplication", [use("Cmpnt", "c", [property("c1.c2:p", literal(2))])])

      await app.start()

      expect(collectReceived("c2")).toEqual([["c2:p", 2]])
    })

    it("then gets its own value back once a dimension switch drops the enclosing usage's", async () => {
      setTemplate("TestApplication", [use("Cmpnt", "c", [property("c1.c2:p", literal(2))])])
      setTemplate("TestApplication", [use("Cmpnt", "c")], { culture: "uk-UA" })

      await app.start()
      await app.changeDimension({ culture: "uk-UA" })
      await settle()

      expect(collectReceived("c2")).toEqual([
        ["c2:p", 2],
        ["c2:p", 1],
      ])
    })

    it("then keeps its template's own capture of an event beside one an enclosing usage adds", async () => {
      setTemplate("Cmpnt1", [wrap(use("item", "c2", [property("clicked.x", state("innerX"))]))])
      setTemplate("TestApplication", [use("Cmpnt", "c", [property("c1.c2:clicked.x", state("outerX"))])])

      await app.start()

      app.emit("TestApplication.c.c1.c2:clicked", { x: 5 })

      expect(app.read("outerX")).toBe(5)
      expect(app.read(".c.c1:innerX")).toBe(5)
    })
  })

  describe("given inside a component used without a name", () => {
    beforeEach(() => {
      setTemplate("Cmpnt", [wrap({ tag: "Cmpnt1", properties: [] })])
    })

    it("then is not reached through it", async () => {
      setTemplate("TestApplication", [use("Cmpnt", "c", [property("c1.c2:p", literal(2))])])

      await app.start()

      expect(collectReceived("c2")).toEqual([["c2:p", 1]])
    })
  })

  describe("given passed as content into a component's slot", () => {
    beforeEach(() => {
      setTemplate("Panel", [wrap({ tag: "Children" }), use("item", "title", [property("p", literal("panel"))])])
    })

    it("then belongs to the template it is written in, binding there and reached by its name", async () => {
      setTemplate("TestApplication", [
        { tag: "Panel", name: "panel", children: [use("item", "title", [property("p", state("rowId"))])] },
        use("probe", "probe", [property("value", state("title:p"))]),
      ])

      app.write("rowId", 7)
      await app.start()

      expect(collectReceived("title")).toEqual(jasmine.arrayContaining([["title:p", 7]]))
      expect(collectReceived("probe")).toEqual([["probe:value", 7]])
    })

    it("then stays apart from a control of the same name in the component's own template", async () => {
      setTemplate("TestApplication", [
        { tag: "Panel", name: "panel", children: [use("item", "title", [property("p", literal("page"))])] },
      ])

      await app.start()

      expect(collectReceived("title")).toEqual(
        jasmine.arrayWithExactContents([
          ["title:p", "page"],
          ["title:p", "panel"],
        ]),
      )
    })
  })
})

describe("A named Content", () => {
  let app: TestApplication

  function setLabel(...properties: IComponentProperty[]): void {
    setTemplate("Cmpnt1", [{ tag: "box", name: "label", children: [use("Content", "t", properties)] }])
  }

  beforeEach(() => {
    templates.clear()
    templates.set("box", [{ tag: "box", dimension: {}, type: "FakeElement" }])
    setTemplate("Cmpnt", [wrap(use("Cmpnt1", "c1"))])
    FakeElement.contents = []
    app = new TestApplication()
  })

  afterEach(() => {
    app.stop()
  })

  describe("given a value only an enclosing usage sets", () => {
    it("then renders that value once built", async () => {
      setLabel()
      setTemplate("TestApplication", [use("Cmpnt", "c", [property("c1.t:value", literal("outer"))])])

      await app.start()

      expect(FakeElement.contents).toEqual([["label", "outer"]])
    })
  })

  describe("given its own value overridden by an enclosing usage", () => {
    beforeEach(() => {
      setLabel(property("value", literal("own")))
    })

    it("then renders the enclosing usage's value", async () => {
      setTemplate("TestApplication", [use("Cmpnt", "c", [property("c1.t:value", literal("outer"))])])

      await app.start()

      expect(FakeElement.contents).toEqual([["label", "outer"]])
    })

    it("then renders its own value back once a dimension switch drops the enclosing usage's", async () => {
      setTemplate("TestApplication", [use("Cmpnt", "c", [property("c1.t:value", literal("outer"))])])
      setTemplate("TestApplication", [use("Cmpnt", "c")], { culture: "uk-UA" })

      await app.start()
      await app.changeDimension({ culture: "uk-UA" })
      await settle()

      expect(FakeElement.contents).toEqual([
        ["label", "outer"],
        ["label", "own"],
      ])
    })

    it("then follows the enclosing usage's state binding as it changes", async () => {
      setTemplate("TestApplication", [use("Cmpnt", "c", [property("c1.t:value", state("caption"))])])

      app.write("caption", "first")
      await app.start()
      app.write("caption", "second")

      expect(FakeElement.contents).toEqual([
        ["label", "first"],
        ["label", "second"],
      ])
    })
  })
})
