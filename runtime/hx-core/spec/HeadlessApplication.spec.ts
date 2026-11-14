import { Application, ApplicationRuntime, DefinitionLoader, DefinitionSource } from "@heleonix/hx-core"
import { BindingEvaluator } from "../src/bindings/BindingEvaluator"
import { LiteralBindingValueSource } from "../src/bindings/LiteralBindingValueSource"
import { ConverterProvider } from "../src/converters/ConverterProvider"
import { StateBindingValueSource } from "../src/state/StateBindingValueSource"
import { StateManager } from "../src/state/StateManager"
import { StyleManager } from "../src/styling/StyleManager"
import type { IApplicationBootstrap, IComponentDriver, IScheduler, IStyleDriver, IThemeDriver } from "@heleonix/hx-core"
import type { IBindingExpression, IDimension, IThemeDefinition } from "@heleonix/hx-language"

const calls = { start: 0, stop: 0, rootHost: 0, themes: 0 }

class StubRuntime extends ApplicationRuntime {
  public get componentDriver(): IComponentDriver {
    return {
      createRootHost: () => {
        calls.rootHost += 1

        return undefined
      },
    }
  }

  public get themeDriver(): IThemeDriver {
    return {
      apply: () => {
        calls.themes += 1
      },
    }
  }

  public get styleDriver(): IStyleDriver {
    return {
      insertRule: () => {},
      remove: () => {},
      createEffect: () => ({}) as never,
    }
  }

  public get scheduler(): IScheduler {
    return { scheduleCompute: () => {}, scheduleCommit: () => {}, hold: () => ({ dispose: () => {} }) }
  }

  public override start(): void {
    calls.start += 1
  }

  public stop(): void {
    calls.stop += 1
  }
}

class TestApplication extends Application {
  public constructor(bootstrap?: Omit<IApplicationBootstrap, "runtime">) {
    super("TestApplication", { ...bootstrap, runtime: StubRuntime })
  }

  public switchDimension(diff: IDimension): Promise<void> {
    return this.dimensions.update(diff)
  }
}

class ThemeSource extends DefinitionSource<IThemeDefinition> {
  public loadDefinitions(): Promise<readonly IThemeDefinition[]> {
    return Promise.resolve([{ name: "", dimension: {}, tokens: { Spacing: { xs: "4px" } } }])
  }
}

const themeBootstrap = {
  themeDefinition: { sources: [ThemeSource] },
  dimensions: [{ name: "culture", values: ["en-US", "uk-UA"] }],
}

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve))

const collectDefinitionLoaders = (app: Application): readonly unknown[] =>
  (app as unknown as { clearables: readonly unknown[] }).clearables.filter(
    (clearable) => clearable instanceof DefinitionLoader,
  )

describe("application without component, dictionary and config definitions", () => {
  beforeEach(() => {
    calls.start = 0
    calls.stop = 0
    calls.rootHost = 0
    calls.themes = 0
  })

  it("then constructs, so the three definition sections are optional", () => {
    expect(() => new TestApplication()).not.toThrow()
  })

  it("then builds no definition providers, so it has no components, no dictionaries and no configs", () => {
    expect(collectDefinitionLoaders(new TestApplication())).toEqual([])
  })

  it("then builds one provider per bootstrapped section, so only what is asked for exists", () => {
    const app = new TestApplication({
      componentDefinition: { sources: [] },
      dictionaryDefinition: { sources: [] },
      configDefinition: { sources: [] },
    })

    expect(collectDefinitionLoaders(app).length).toBe(3)
  })

  it("then resolves a config or dictionary binding to undefined rather than demanding a definition", async () => {
    const evaluator = new BindingEvaluator(new ConverterProvider(new Map(), () => ({}) as never), [
      new StateBindingValueSource(new StateManager()),
      new LiteralBindingValueSource(),
    ])

    const config: IBindingExpression = { type: "config", value: "Sizes.width" }
    const dictionary: IBindingExpression = { type: "dictionary", value: "Labels.hello" }

    expect(await evaluator.resolve(config, "App")).toBeUndefined()
    expect(await evaluator.resolve(dictionary, "App")).toBeUndefined()
  })

  it("then starts without resolving a root host, so an application without UI runs", async () => {
    const app = new TestApplication()

    await app.start()

    expect(calls.start).toBe(1)
    expect(calls.rootHost).toBe(0)

    app.stop()

    expect(calls.stop).toBe(1)
  })

  it("then resolves a root host once component definitions are bootstrapped, so a missing host stays an error", async () => {
    const app = new TestApplication({ componentDefinition: { sources: [] } })

    await expectAsync(app.start()).toBeRejected()

    expect(calls.rootHost).toBe(1)
  })

  it("then builds no theme and no style manager even when their sections are bootstrapped, so it publishes nothing", async () => {
    const app = new TestApplication({ ...themeBootstrap, styleDefinition: { sources: [] } })
    const graph = app as unknown as { themes?: unknown; clearables: readonly unknown[] }

    expect(graph.themes).toBeUndefined()
    expect(graph.clearables.some((clearable) => clearable instanceof StyleManager)).toBeFalse()

    await app.start()

    await app.switchDimension({ culture: "en-US" })

    await settle()

    expect(calls.themes).toBe(0)

    app.stop()
  })
})
