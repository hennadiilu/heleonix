import { Application, ApplicationRuntime, DefinitionSource, PlatformComponent } from "@heleonix/hx-core"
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
  IComponentOverride,
  IComponentProperty,
  IComponentUsage,
  IDimension,
} from "@heleonix/hx-language"

class FakeElement extends PlatformComponent {
  public static readonly hxName = "FakeElement"

  public static built: string[] = []

  public static received: [string, unknown][] = []

  public override async build(...args: Parameters<PlatformComponent["build"]>): Promise<void> {
    await super.build(...args)

    FakeElement.built.push(args[2].name ?? "?")
  }

  public override mount(): void {}

  public override setProperty(property: string, value: unknown): void {
    FakeElement.received.push([`${this.usage.name ?? "?"}:${property}`, value])
  }

  public override setContent(): void {}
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

const templates = new Map<string, IComponentDefinition>()

class TemplateSource extends DefinitionSource<IComponentDefinition> {
  public loadDefinitions(name: string): Promise<readonly IComponentDefinition[]> {
    const template = templates.get(name)

    return Promise.resolve(template ? [template] : [])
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

  public record(fqEventName: string): unknown[] {
    const payloads: unknown[] = []

    this.state.changed.on(fqEventName, (_fq, payload) => payloads.push(structuredClone(payload)))

    return payloads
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

function raise(name: string | undefined, event: string, ...fields: IComponentProperty[]): IComponentUsage {
  const usage: IComponentUsage = { tag: "Raise", properties: [property("event", literal(event)), ...fields] }

  if (name !== undefined) {
    usage.name = name
  }

  return usage
}

function use(tag: string, name: string, properties: IComponentProperty[] = [], overrides?: IComponentOverride[]) {
  const usage: IComponentUsage = { tag, name, properties }

  if (overrides) {
    usage.overrides = overrides
  }

  return usage
}

function setTemplate(tag: string, children: IComponentUsage[]): void {
  templates.set(tag, { tag, dimension: {}, children })
}

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve))

describe("Raise", () => {
  let app: TestApplication

  beforeEach(() => {
    templates.clear()
    templates.set("probe", { tag: "probe", dimension: {}, type: "FakeElement" })
    templates.set("item", { tag: "item", dimension: {}, type: "FakeElement" })
    FakeElement.built = []
    FakeElement.received = []
    app = new TestApplication()
  })

  afterEach(() => {
    app.stop()
  })

  describe("given a name", () => {
    beforeEach(() => {
      setTemplate("TestApplication", [
        raise("saver", "saved", property("id", state("rowId")), property("source", literal("toolbar"))),
      ])
    })

    it("then raises its event once it is built on the component whose template it stands in, not as itself", async () => {
      const raised = app.record("TestApplication:saved")
      const raisedAsItself = app.record("TestApplication.saver:saved")

      app.write("rowId", 7)
      await app.start()

      expect(raised).toEqual([{ id: 7, source: "toolbar" }])
      expect(raisedAsItself).toEqual([])
    })

    it("then reaches a binding in that template that reads a field as `{event.field}`, keeping the payload for it", async () => {
      setTemplate("TestApplication", [
        use("probe", "probe", [property("value", state("saved.id"))]),
        raise("saver", "saved", property("id", state("rowId"))),
      ])

      app.write("rowId", 7)
      await app.start()

      expect(FakeElement.received).toEqual([["probe:value", 7]])
      expect(app.read("saved")).toEqual({ id: 7 })
    })

    it("then keeps no payload nothing is bound to", async () => {
      app.write("rowId", 7)
      await app.start()

      expect(app.read("saved")).toBeUndefined()
    })

    it("then lets a binding read one of its properties as `{name:property}`", async () => {
      setTemplate("TestApplication", [
        use("probe", "probe", [property("value", state("saver:id"))]),
        raise("saver", "saved", property("id", state("rowId"))),
      ])

      app.write("rowId", 7)
      await app.start()

      expect(FakeElement.received).toEqual([["probe:value", 7]])
    })

    it("then does not raise again when a dimension switch updates it", async () => {
      const raised = app.record("TestApplication:saved")

      await app.start()
      await app.changeDimension({ culture: "uk-UA" })
      await settle()

      expect(raised.length).toBe(1)
    })
  })

  describe("given inside an If", () => {
    beforeEach(() => {
      setTemplate("TestApplication", [
        {
          tag: "If",
          properties: [property("value", state("isOpen"))],
          children: [raise("opener", "opened", property("id", state("rowId")))],
        },
      ])
    })

    it("then raises each time the condition starts to hold, with the values current at that moment", async () => {
      const raised = app.record("TestApplication:opened")

      await app.start()

      app.write("rowId", 1)
      app.write("isOpen", true)
      await settle()

      app.write("isOpen", false)
      await settle()

      app.write("rowId", 2)
      app.write("isOpen", true)
      await settle()

      expect(raised).toEqual([{ id: 1 }, { id: 2 }])
    })
  })

  for (const name of [undefined, "greeter"]) {
    describe(`given ${name === undefined ? "no name" : "a name"}, in the template of a component`, () => {
      beforeEach(() => {
        setTemplate("Form", [raise(name, "greeted", property("variant", state("variant")))])
      })

      it("then raises the event on the component it stands in", async () => {
        setTemplate("TestApplication", [use("Form", "form", [property("variant", literal("primary"))])])

        const raised = app.record("TestApplication.form:greeted")

        await app.start()

        expect(raised).toEqual([{ variant: "primary" }])
      })

      it("then reaches a capture where that component is used, resolved in the scope of that usage", async () => {
        setTemplate("TestApplication", [
          use("Form", "form", [
            property("variant", literal("primary")),
            property("greeted.variant", state("greetedVariant")),
          ]),
        ])

        await app.start()

        expect(app.read("greetedVariant")).toBe("primary")
      })

      it("then notifies a subscriber of the event once, though a capture writes a field of it back", async () => {
        setTemplate("TestApplication", [
          use("Form", "form", [
            property("variant", literal("primary")),
            property("greeted.variant", state("greetedVariant")),
          ]),
        ])

        const raised = app.record("TestApplication.form:greeted")

        await app.start()

        expect(raised).toEqual([{ variant: "primary" }])
      })
    })
  }

  describe("given a by-name override of it", () => {
    beforeEach(() => {
      setTemplate("Form", [raise("saver", "saved", property("id", literal(1)))])
      setTemplate("TestApplication", [use("Form", "form", [], [{ target: "saver" }])])
    })

    it("then is replaced like any named control, raising nothing", async () => {
      const raised = app.record("TestApplication.form:saved")

      await app.start()

      expect(raised).toEqual([])
    })
  })

  describe("given an event name that is not an identifier", () => {
    beforeEach(() => {
      setTemplate("TestApplication", [raise("saver", "saved.now")])
    })

    it("then fails to build", async () => {
      await expectAsync(app.start()).toBeRejectedWith(jasmine.objectContaining({ code: "HX_CORE_0206" }))
    })
  })
})

describe("A template used with a by-name override of a template", () => {
  let app: TestApplication

  beforeEach(() => {
    templates.clear()
    templates.set("item", { tag: "item", dimension: {}, type: "FakeElement" })
    setTemplate("Panel", [use("item", "plain")])
    setTemplate("FancyPanel", [use("item", "fancy")])
    setTemplate("Form", [use("Panel", "panel")])
    setTemplate("TestApplication", [use("Form", "form", [], [{ target: "panel", binding: literal("FancyPanel") }])])
    FakeElement.built = []
    app = new TestApplication()
  })

  afterEach(() => {
    app.stop()
  })

  it("then keeps the replacement across a dimension switch", async () => {
    await app.start()
    await app.changeDimension({ culture: "uk-UA" })
    await settle()

    expect(FakeElement.built).toEqual(["fancy"])
  })
})
