import { Application, ApplicationRuntime, DefinitionSource, PlatformComponent } from "@heleonix/hx-core"
import type {
  Component,
  IComponentContext,
  IComponentDriver,
  IScheduler,
  IStyleDriver,
  IStyleEffect,
  IThemeDriver,
  SchedulerJob,
} from "@heleonix/hx-core"
import { stringifyRuleKey } from "@heleonix/hx-language"
import type {
  IBindingExpression,
  IComponentDefinition,
  IComponentProperty,
  IComponentUsage,
  IDimension,
  IStyleDefinition,
  IThemeDefinition,
} from "@heleonix/hx-language"

class FakeElement extends PlatformComponent {
  public static readonly hxName = "FakeElement"

  public static built: string[] = []

  public static destroyed: string[] = []

  public static received: [string, unknown][] = []

  public readonly slots: FakeElement[] = []

  public readonly classes = new Set<string>()

  public override async build(...args: Parameters<PlatformComponent["build"]>): Promise<void> {
    await super.build(...args)

    FakeElement.built.push(args[2].name ?? "?")
  }

  public override mount(anchor?: PlatformComponent): void {
    const host = this.platformParent as FakeElement | undefined

    if (!host) {
      return
    }

    const at = host.slots.indexOf(this)

    if (at >= 0) {
      host.slots.splice(at, 1)
    }

    const target = anchor instanceof FakeElement ? host.slots.indexOf(anchor) : -1

    if (target >= 0) {
      host.slots.splice(target, 0, this)
    } else {
      host.slots.push(this)
    }
  }

  public override unmount(): void {
    const host = this.platformParent as FakeElement | undefined
    const at = host ? host.slots.indexOf(this) : -1

    if (host && at >= 0) {
      host.slots.splice(at, 1)
    }
  }

  public override destroy(): void {
    FakeElement.destroyed.push(this.usage.name ?? "?")

    super.destroy()
  }

  public override setProperty(property: string, value: unknown): void {
    FakeElement.received.push([`${this.usage.name ?? "?"}:${property}`, value])
  }

  public override setContent(): void {}
}

function collectRoots(component: Component): FakeElement[] {
  return component instanceof FakeElement ? [component] : component.children.flatMap(collectRoots)
}

class RecordingEffect implements IStyleEffect {
  public constructor(private readonly roots: readonly FakeElement[]) {}

  public addClass(id: string): void {
    this.roots.forEach((root) => root.classes.add(id))
  }

  public removeClass(id: string): void {
    this.roots.forEach((root) => root.classes.delete(id))
  }

  public setGate(): void {}

  public pulseGate(): void {}

  public setVariable(): void {}

  public removeVariable(): void {}
}

class TestScheduler implements IScheduler {
  public readonly errors: unknown[] = []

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
      Promise.resolve()
        .then(job)
        .catch((e: unknown) => this.errors.push(e))
    }
  }
}

let host: FakeElement
let scheduler: TestScheduler

class StubRuntime extends ApplicationRuntime {
  public get componentDriver(): IComponentDriver {
    return {
      createRootHost: (_selector: string, context: IComponentContext) => (host = new FakeElement(context)),
    }
  }

  public get themeDriver(): IThemeDriver {
    return { apply: () => {} }
  }

  public get styleDriver(): IStyleDriver {
    return {
      insertRule: () => {},
      remove: () => {},
      createEffect: (component) => new RecordingEffect(collectRoots(component)),
    }
  }

  public get scheduler(): IScheduler {
    return scheduler
  }

  public stop(): void {}
}

const templates = new Map<string, IComponentDefinition>()

const styles = new Map<string, IStyleDefinition>()

let gate: Promise<void> | undefined

class TemplateSource extends DefinitionSource<IComponentDefinition> {
  public async loadDefinitions(name: string): Promise<readonly IComponentDefinition[]> {
    if (name === "slow") {
      await gate
    }

    const template = templates.get(name)

    return template ? [template] : []
  }
}

class StyleSource extends DefinitionSource<IStyleDefinition> {
  public loadDefinitions(name: string): Promise<readonly IStyleDefinition[]> {
    const style = styles.get(name)

    return Promise.resolve(style ? [style] : [])
  }
}

class ThemeSource extends DefinitionSource<IThemeDefinition> {
  public loadDefinitions(): Promise<readonly IThemeDefinition[]> {
    return Promise.resolve([{ name: "", dimension: {}, tokens: {} }])
  }
}

class TestApplication extends Application {
  public constructor() {
    super("TestApplication", {
      runtime: StubRuntime,
      componentDefinition: { sources: [TemplateSource] },
      styleDefinition: { sources: [StyleSource] },
      themeDefinition: { sources: [ThemeSource] },
      dimensions: [{ name: "culture", values: ["en-US", "uk-UA"] }],
      components: [FakeElement],
    })
  }

  public write(path: string, value: unknown): void {
    this.state.setValue(`TestApplication:${path}`, value)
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

function item(name: string, tag = "item"): IComponentUsage {
  return { tag, name }
}

function createIf(properties: IComponentProperty[], children: IComponentUsage[]): IComponentUsage {
  return { tag: "If", properties, children }
}

function setRoot(children: IComponentUsage[]): void {
  templates.set("TestApplication", { tag: "TestApplication", dimension: {}, children })
}

function collectSlotNames(): string[] {
  return host.slots.map((slot) => slot.usage.name ?? "?")
}

function createGate(): () => void {
  let open = (): void => {}

  gate = new Promise<void>((resolve) => (open = resolve))

  return open
}

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve))

async function start(): Promise<TestApplication> {
  const app = new TestApplication()

  await app.start()

  return app
}

describe("If", () => {
  beforeEach(() => {
    templates.clear()
    styles.clear()
    templates.set("item", { tag: "item", dimension: {}, type: "FakeElement" })
    templates.set("slow", { tag: "slow", dimension: {}, type: "FakeElement" })
    scheduler = new TestScheduler()
    gate = undefined
    FakeElement.built = []
    FakeElement.destroyed = []
    FakeElement.received = []
  })

  describe("given only a subject", () => {
    beforeEach(() => {
      setRoot([item("before"), createIf([property("value", state("isShown"))], [item("a"), item("b")]), item("after")])
    })

    it("then renders nothing while the subject is unset, and its children between its siblings once it is truthy", async () => {
      const app = await start()

      expect(collectSlotNames()).toEqual(["before", "after"])

      app.write("isShown", "yes")
      await settle()

      expect(collectSlotNames()).toEqual(["before", "a", "b", "after"])

      app.stop()
    })

    it("then removes its children once the subject turns falsy, leaving its siblings in place", async () => {
      const app = await start()

      app.write("isShown", true)
      await settle()

      app.write("isShown", 0)
      await settle()

      expect(collectSlotNames()).toEqual(["before", "after"])
      expect(FakeElement.destroyed).toEqual(["a", "b"])

      app.stop()
    })

    it("then names its children in the enclosing scope, adding no name level of its own", async () => {
      const app = await start()

      app.write("isShown", true)
      await settle()

      expect(host.slots.map((slot) => slot.fqName)).toEqual([
        "TestApplication.before",
        "TestApplication.a",
        "TestApplication.b",
        "TestApplication.after",
      ])

      app.stop()
    })

    it("then coalesces the flips written in one turn into one render", async () => {
      const app = await start()

      FakeElement.built = []

      app.write("isShown", true)
      app.write("isShown", false)
      app.write("isShown", true)
      await settle()

      expect(collectSlotNames()).toEqual(["before", "a", "b", "after"])
      expect(FakeElement.built).toEqual(["a", "b"])

      app.stop()
    })

    it("then keeps the same children through a dimension switch while the condition holds", async () => {
      const app = await start()

      app.write("isShown", true)
      await settle()

      const before = [...host.slots]

      await app.changeDimension({ culture: "uk-UA" })

      expect(host.slots).toEqual(before)
      expect(host.slots.every((slot, i) => slot === before[i])).toBe(true)

      app.stop()
    })
  })

  it("then renders on its first build when the condition already holds", async () => {
    setRoot([item("before"), createIf([property("value", literal(true))], [item("a")]), item("after")])

    const app = await start()

    expect(collectSlotNames()).toEqual(["before", "a", "after"])

    app.stop()
  })

  it("then compares the subject strictly against a non-boolean operand", async () => {
    setRoot([createIf([property("value", state("variant")), property("is", literal("primary"))], [item("a")])])

    const app = await start()

    app.write("variant", "primary")
    await settle()

    expect(collectSlotNames()).toEqual(["a"])

    app.write("variant", "secondary")
    await settle()

    expect(collectSlotNames()).toEqual([])

    app.stop()
  })

  it("then does not match a falsy subject against a zero operand, as equality stays strict", async () => {
    setRoot([createIf([property("value", state("count")), property("is", literal(0))], [item("a")])])

    const app = await start()

    app.write("count", false)
    await settle()

    expect(collectSlotNames()).toEqual([])

    app.write("count", 0)
    await settle()

    expect(collectSlotNames()).toEqual(["a"])

    app.stop()
  })

  it("then tests the truthiness of any subject against a boolean operand, so a bare isNot negates it", async () => {
    setRoot([createIf([property("value", state("count")), property("isNot", literal(true))], [item("empty")])])

    const app = await start()

    expect(collectSlotNames()).toEqual(["empty"])

    app.write("count", 5)
    await settle()

    expect(collectSlotNames()).toEqual([])

    app.write("count", 0)
    await settle()

    expect(collectSlotNames()).toEqual(["empty"])

    app.stop()
  })

  it("then compares against an unset operand rather than falling back to truthiness", async () => {
    setRoot([createIf([property("value", state("selected")), property("is", state("current"))], [item("a")])])

    const app = await start()

    app.write("selected", "x")
    await settle()

    expect(collectSlotNames()).toEqual([])

    app.write("current", "x")
    await settle()

    expect(collectSlotNames()).toEqual(["a"])

    app.write("current", "y")
    await settle()

    expect(collectSlotNames()).toEqual([])

    app.stop()
  })

  it("then abandons a flip a stop interrupts, without reporting it", async () => {
    setRoot([createIf([property("value", state("isShown"))], [item("a", "slow")])])

    const app = await start()
    const open = createGate()

    app.write("isShown", true)
    await settle()

    app.stop()
    open()
    await settle()

    expect(scheduler.errors).toEqual([])
    expect(FakeElement.built).toEqual([])
    expect(collectSlotNames()).toEqual([])
  })

  it("then releases the children it finished building after its owner destroyed it", async () => {
    setRoot([
      item("before"),
      createIf(
        [property("value", state("outer"))],
        [createIf([property("value", state("inner"))], [item("a", "slow")])],
      ),
      item("after"),
    ])

    const app = await start()

    app.write("outer", true)
    await settle()

    FakeElement.built = []

    const open = createGate()

    app.write("inner", true)
    await settle()

    app.write("outer", false)
    await settle()

    open()
    await settle()

    expect(FakeElement.built).toEqual(["a"])
    expect(FakeElement.destroyed).toEqual(["a"])
    expect(collectSlotNames()).toEqual(["before", "after"])
    expect(scheduler.errors).toEqual([])

    app.stop()
  })

  describe("given an enclosing component with a style", () => {
    const scoped = stringifyRuleKey([{ name: "Style", args: { for: "a" } }])

    beforeEach(() => {
      setRoot([createIf([property("value", state("isShown"))], [item("a"), item("b")])])
      styles.set("TestApplication", {
        name: "TestApplication",
        dimension: {},
        rules: ["", ["color", "red"], scoped, ["color", "blue"]],
      })
    })

    it("then styles the roots it adds and lets a scoped rule reach its children", async () => {
      const app = await start()

      app.write("isShown", true)
      await settle()

      const [a, b] = host.slots

      expect(a.classes.size).toBe(2)
      expect(b.classes.size).toBe(1)

      app.stop()
    })

    it("then styles the roots it adds again once it shows them a second time", async () => {
      const app = await start()

      app.write("isShown", true)
      await settle()

      app.write("isShown", false)
      await settle()

      app.write("isShown", true)
      await settle()

      const [a, b] = host.slots

      expect(a.classes.size).toBe(2)
      expect(b.classes.size).toBe(1)

      app.stop()
    })
  })

  describe("given a child reading a property its enclosing usage sets", () => {
    beforeEach(() => {
      templates.set("Greeting", {
        tag: "Greeting",
        dimension: {},
        children: [
          createIf(
            [property("value", state("isShown"))],
            [{ tag: "item", name: "label", properties: [property("text", state("variant"))] }],
          ),
        ],
      })
    })

    for (const [kind, binding] of [
      ["a literal", literal("flashy")],
      ["a state", state("variant")],
    ] as const) {
      it(`then reads ${kind} value again once shown a second time`, async () => {
        setRoot([
          {
            tag: "Greeting",
            name: "greeting",
            properties: [property("variant", binding), property("isShown", state("isShown"))],
          },
        ])

        const app = await start()

        app.write("variant", "flashy")
        app.write("isShown", true)
        await settle()

        app.write("isShown", false)
        await settle()

        app.write("isShown", true)
        await settle()

        expect(FakeElement.received).toEqual([
          ["label:text", "flashy"],
          ["label:text", "flashy"],
        ])

        app.stop()
      })
    }
  })
})
