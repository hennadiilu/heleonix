import { Application, ApplicationRuntime, CustomComponent, DefinitionSource } from "@heleonix/hx-core"
import type { IComponentDriver, IScheduler, IStyleDriver, IThemeDriver } from "@heleonix/hx-core"
import type { IComponentDefinition, IDimension, IThemeDefinition } from "@heleonix/hx-language"

const calls = { themes: 0 }

class StubRuntime extends ApplicationRuntime {
  public get componentDriver(): IComponentDriver {
    return { createRootHost: () => ({}) as never }
  }

  public get themeDriver(): IThemeDriver {
    return {
      apply: () => {
        calls.themes += 1
      },
    }
  }

  public get styleDriver(): IStyleDriver {
    return { insertRule: () => {}, remove: () => {}, createEffect: () => ({}) as never }
  }

  public get scheduler(): IScheduler {
    return { scheduleCompute: () => {}, scheduleCommit: () => {}, hold: () => ({ dispose: () => {} }) }
  }

  public stop(): void {}
}

class RootComponent extends CustomComponent {
  public static readonly hxName = "Root"
}

class RootSource extends DefinitionSource<IComponentDefinition> {
  public loadDefinitions(name: string): Promise<readonly IComponentDefinition[]> {
    return Promise.resolve(name === "TestApplication" ? [{ tag: name, dimension: {}, type: "Root" }] : [])
  }
}

const theme: IThemeDefinition = { name: "", dimension: {}, tokens: { Spacing: { xs: "4px" } } }

class ThemeSource extends DefinitionSource<IThemeDefinition> {
  public static pending: ((themes: readonly IThemeDefinition[]) => void) | undefined

  public static isDeferred = false

  public loadDefinitions(): Promise<readonly IThemeDefinition[]> {
    if (!ThemeSource.isDeferred) {
      return Promise.resolve([theme])
    }

    return new Promise((resolve) => {
      ThemeSource.pending = resolve
    })
  }
}

class TestApplication extends Application {
  public constructor() {
    super("TestApplication", {
      runtime: StubRuntime,
      componentDefinition: { sources: [RootSource] },
      themeDefinition: { sources: [ThemeSource] },
      dimensions: [{ name: "culture", values: ["en-US", "uk-UA"] }],
      components: [RootComponent],
    })
  }

  public switchDimension(diff: IDimension): Promise<void> {
    return this.dimensions.update(diff)
  }
}

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve))

describe("application theming", () => {
  beforeEach(() => {
    calls.themes = 0
    ThemeSource.pending = undefined
    ThemeSource.isDeferred = false
  })

  it("then applies the theme once it starts", async () => {
    const app = new TestApplication()

    await app.start()

    expect(calls.themes).toBe(1)

    app.stop()
  })

  it("then re-applies the theme on a dimension change while it runs", async () => {
    const app = new TestApplication()

    await app.start()

    await app.switchDimension({ culture: "en-US" })

    await settle()

    expect(calls.themes).toBe(2)

    app.stop()
  })

  it("then leaves the theme alone on a dimension change while stopped, so nothing is published into a host it no longer owns", async () => {
    const app = new TestApplication()

    await app.start()

    app.stop()

    await app.switchDimension({ culture: "en-US" })

    await settle()

    expect(calls.themes).toBe(1)
  })

  it("then drops a theme still loading when it stops, so nothing is published into a host it no longer owns", async () => {
    const app = new TestApplication()

    await app.start()

    ThemeSource.isDeferred = true

    void app.switchDimension({ culture: "en-US" })

    await settle()

    expect(ThemeSource.pending).toBeDefined()

    app.stop()

    ThemeSource.pending?.([theme])

    await settle()

    expect(calls.themes).toBe(1)
  })
})
