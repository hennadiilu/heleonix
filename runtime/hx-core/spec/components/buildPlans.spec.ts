import { CustomComponent, Errors } from "@heleonix/hx-core"
import { ComponentManager } from "../../src/components/ComponentManager"
import type { IComponentDefinition, IComponentUsage } from "@heleonix/hx-language"

class PlannedComponent extends CustomComponent {
  public static readonly hxName = "Planned"

  public static built: IComponentDefinition[] = []

  public override build(...args: Parameters<CustomComponent["build"]>): ReturnType<CustomComponent["build"]> {
    PlannedComponent.built.push(args[1])

    return super.build(...args)
  }
}

// Loads each tag once per dimension, at once or when the spec settles it, and
// keeps what it loaded for that dimension as a real loader does.
class CachingLoader {
  public readonly loads: string[] = []

  public readonly pending: (() => void)[] = []

  public lookups = 0

  public isDeferred = false

  private readonly resolved = new Map<string, Map<string, IComponentDefinition>>()

  public constructor(private readonly dimensions: { currentKey: string }) {}

  public findLoadedDefinition(tag: string): IComponentDefinition | undefined {
    this.lookups++

    return this.resolved.get(this.dimensions.currentKey)?.get(tag)
  }

  public loadDefinition(tag: string): Promise<IComponentDefinition> {
    const key = this.dimensions.currentKey
    const definition: IComponentDefinition = { tag, dimension: { key }, type: "Planned" }
    const keep = (): IComponentDefinition => {
      let byTag = this.resolved.get(key)

      if (!byTag) {
        byTag = new Map()
        this.resolved.set(key, byTag)
      }

      byTag.set(tag, definition)

      return definition
    }

    this.loads.push(`${tag}@${key}`)

    return this.isDeferred
      ? new Promise((resolve) => this.pending.push(() => resolve(keep())))
      : Promise.resolve(keep())
  }
}

function createManager(): {
  manager: ComponentManager
  loader: CachingLoader
  dimensions: { current: object; currentKey: string }
} {
  const dimensions = { current: {}, currentKey: "en" }
  const loader = new CachingLoader(dimensions)
  const manager = new ComponentManager(
    loader as never,
    dimensions as never,
    {} as never,
    new Map<string, never>([["Planned", PlannedComponent as never]]),
    () => ({}) as never,
    undefined,
  )

  return { manager, loader, dimensions }
}

const isPromise = (value: unknown): boolean => value instanceof Promise

describe("ComponentManager build plans", () => {
  beforeEach(() => {
    PlannedComponent.built = []
  })

  it("then builds later instances of a usage at once from its plan, without looking its definition up again", async () => {
    const { manager, loader } = createManager()
    const usage: IComponentUsage = { tag: "row" }

    await manager.build(usage, undefined, undefined, undefined)

    loader.lookups = 0

    const second = manager.build(usage, undefined, undefined, undefined)

    expect(isPromise(second)).toBeFalse()
    expect(loader.lookups).toBe(0)
    expect(loader.loads).toEqual(["row@en"])
    expect(PlannedComponent.built[1]).toBe(PlannedComponent.built[0])
  })

  it("then an instance started while the definition still loads waits for it too", async () => {
    const { manager, loader } = createManager()
    const usage: IComponentUsage = { tag: "row" }

    loader.isDeferred = true

    const first = manager.build(usage, undefined, undefined, undefined)
    const second = manager.build(usage, undefined, undefined, undefined)

    expect(isPromise(second)).toBeTrue()

    for (const settle of loader.pending) {
      settle()
    }

    await Promise.all([first, second])

    expect(PlannedComponent.built.length).toBe(2)
  })

  it("then a dimension switch loads the definition of the new dimension rather than building from the old plan", async () => {
    const { manager, loader, dimensions } = createManager()
    const usage: IComponentUsage = { tag: "row" }

    await manager.build(usage, undefined, undefined, undefined)

    dimensions.currentKey = "de"

    await manager.build(usage, undefined, undefined, undefined)

    expect(loader.loads).toEqual(["row@en", "row@de"])
    expect(PlannedComponent.built[1].dimension).toEqual({ key: "de" })
  })

  it("then a definition that loads after a dimension switch makes no plan for the new dimension", async () => {
    const { manager, loader, dimensions } = createManager()
    const usage: IComponentUsage = { tag: "row" }

    loader.isDeferred = true

    const first = manager.build(usage, undefined, undefined, undefined)

    dimensions.currentKey = "de"
    loader.pending[0]()

    await first

    loader.isDeferred = false

    await manager.build(usage, undefined, undefined, undefined)

    expect(loader.loads).toEqual(["row@en", "row@de"])
    expect(PlannedComponent.built.map((definition) => definition.dimension)).toEqual([{ key: "en" }, { key: "de" }])
  })

  it("then a stop refuses a planned build in the stopped run, and the next run looks its definition up again", async () => {
    const { manager, loader } = createManager()
    const usage: IComponentUsage = { tag: "row" }
    const parent = await manager.build({ tag: "page" }, undefined, undefined, undefined)

    await manager.build(usage, parent, parent, undefined)

    manager.clear()

    await expectAsync(manager.build(usage, parent, parent, undefined)).toBeRejectedWith(
      jasmine.objectContaining({ code: Errors.staleComponent.code }),
    )

    loader.lookups = 0

    await manager.build(usage, undefined, undefined, undefined)

    expect(loader.lookups).toBeGreaterThan(0)
  })
})
