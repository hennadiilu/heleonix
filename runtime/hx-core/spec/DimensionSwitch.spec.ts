import { Application, ApplicationRuntime, CustomComponent, DefinitionSource } from "@heleonix/hx-core"
import type { IComponentDriver, IScheduler, IStyleDriver, IThemeDriver } from "@heleonix/hx-core"
import type { IComponentDefinition, IComponentUsage, IDimension, IThemeDefinition } from "@heleonix/hx-language"

const log: string[] = []

const scheduler: IScheduler = {
  scheduleCompute: () => {},
  scheduleCommit: () => {},
  hold: () => {
    log.push("hold")

    return { dispose: () => void log.push("release") }
  },
}

class StubRuntime extends ApplicationRuntime {
  public get componentDriver(): IComponentDriver {
    return { createRootHost: () => ({}) as never }
  }

  public get themeDriver(): IThemeDriver {
    return { apply: () => void log.push("theme") }
  }

  public get styleDriver(): IStyleDriver {
    return { insertRule: () => {}, remove: () => {}, createEffect: () => ({}) as never }
  }

  public get scheduler(): IScheduler {
    return scheduler
  }

  public stop(): void {}
}

// Records which dimension each definition it receives was written for, and can
// hold an update open to see what happens around a switch still in flight.
class RootComponent extends CustomComponent {
  public static readonly hxName = "Root"

  public static seen: IDimension[] = []

  public static gate: Promise<void> | undefined

  public static active = 0

  public static maxActive = 0

  public override async build(...args: Parameters<CustomComponent["build"]>): Promise<void> {
    await super.build(...args)

    RootComponent.seen.push(args[1].dimension)
  }

  public override async update(newDefinition: IComponentDefinition, newUsage: IComponentUsage): Promise<void> {
    RootComponent.active += 1
    RootComponent.maxActive = Math.max(RootComponent.maxActive, RootComponent.active)

    await RootComponent.gate

    RootComponent.active -= 1
    RootComponent.seen.push(newDefinition.dimension)

    await super.update(newDefinition, newUsage)
  }
}

class RootSource extends DefinitionSource<IComponentDefinition> {
  public static gate: Promise<void> | undefined

  public async loadDefinitions(name: string): Promise<readonly IComponentDefinition[]> {
    await RootSource.gate

    return name === "TestApplication"
      ? [
          { tag: name, dimension: {}, type: "Root" },
          { tag: name, dimension: { culture: "uk-UA" }, type: "Root" },
        ]
      : []
  }
}

class ThemeSource extends DefinitionSource<IThemeDefinition> {
  public static gate: Promise<void> | undefined

  public async loadDefinitions(): Promise<readonly IThemeDefinition[]> {
    await ThemeSource.gate

    return [{ name: "", dimension: {}, tokens: { Spacing: { xs: "4px" } } }]
  }
}

class TestApplication extends Application {
  public constructor() {
    super("TestApplication", {
      runtime: StubRuntime,
      componentDefinition: { sources: [RootSource] },
      themeDefinition: { sources: [ThemeSource] },
      dimensions: [
        { name: "culture", values: ["en-US", "uk-UA"] },
        { name: "brand", values: ["a", "b"] },
      ],
      components: [RootComponent],
    })
  }

  public changeDimension(diff: IDimension): Promise<void> {
    return this.dimensions.update(diff)
  }
}

function createGate(): { gate: Promise<void>; open: () => void } {
  let open = (): void => {}
  const gate = new Promise<void>((resolve) => (open = resolve))

  return { gate, open }
}

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve))

describe("dimension switch", () => {
  beforeEach(() => {
    log.length = 0
    RootComponent.seen = []
    RootComponent.gate = undefined
    RootComponent.active = 0
    RootComponent.maxActive = 0
    RootSource.gate = undefined
    ThemeSource.gate = undefined
  })

  it("then loads the new dimension's definitions before it holds commits, so the page stays live meanwhile", async () => {
    const app = new TestApplication()
    const loading = createGate()

    await app.start()

    log.length = 0
    ThemeSource.gate = loading.gate

    const switching = app.changeDimension({ culture: "uk-UA" })

    await settle()

    expect(log).toEqual([])

    loading.open()
    await switching

    expect(log).toEqual(["hold", "theme", "release"])

    app.stop()
  })

  it("then re-resolves the root's own definition, and settles once the application has switched", async () => {
    const app = new TestApplication()

    await app.start()
    await app.changeDimension({ culture: "uk-UA" })

    expect(RootComponent.seen).toEqual([{}, { culture: "uk-UA" }])

    app.stop()
  })

  it("then reconciles the finished tree when a switch arrives while the root still builds", async () => {
    const app = new TestApplication()
    const loading = createGate()

    RootSource.gate = loading.gate

    const starting = app.start()

    await settle()

    const switching = app.changeDimension({ culture: "uk-UA" })

    loading.open()
    await starting
    await switching

    expect(RootComponent.seen).toEqual([{}, { culture: "uk-UA" }])

    app.stop()
  })

  it("then walks the tree for one switch at a time, skipping a switch a newer one overtook", async () => {
    const app = new TestApplication()
    const updating = createGate()

    await app.start()

    RootComponent.gate = updating.gate

    const first = app.changeDimension({ culture: "uk-UA" })

    await settle()

    void app.changeDimension({ culture: "en-US" })
    const last = app.changeDimension({ brand: "a" })

    updating.open()
    await Promise.all([first, last])

    expect(RootComponent.maxActive).toBe(1)
    expect(RootComponent.seen).toEqual([{}, { culture: "uk-UA" }, {}])

    app.stop()
  })

  it("then holds commits through the switch, leaving the hold to a newer switch that overtook it", async () => {
    const app = new TestApplication()
    const updating = createGate()

    await app.start()

    log.length = 0
    RootComponent.gate = updating.gate

    const first = app.changeDimension({ culture: "uk-UA" })

    await settle()

    const second = app.changeDimension({ culture: "en-US" })

    updating.open()
    await Promise.all([first, second])

    expect(log).toEqual(["hold", "theme", "theme", "release"])

    app.stop()
  })

  it("then releases the hold when it stops mid-switch, and the abandoned switch holds nothing more", async () => {
    const app = new TestApplication()
    const updating = createGate()

    await app.start()

    log.length = 0
    RootComponent.gate = updating.gate

    const switching = app.changeDimension({ culture: "uk-UA" })

    await settle()

    app.stop()

    expect(log).toEqual(["hold", "theme", "release"])

    updating.open()
    await switching
    await settle()

    expect(log).toEqual(["hold", "theme", "release"])
  })
})
