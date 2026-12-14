import { CustomComponent, Errors, PlatformComponent } from "@heleonix/hx-core"
import { ComponentManager } from "../../src/components/ComponentManager"
import { DeclarativeComponent } from "../../src/components/DeclarativeComponent"
import type { IComponentDefinition, IComponentProperty } from "@heleonix/hx-language"

class GatedComponent extends CustomComponent {
  public static readonly hxName = "Gated"

  public static gate: Promise<void> | undefined

  public static log: string[] = []

  public override async build(...args: Parameters<CustomComponent["build"]>): Promise<void> {
    await super.build(...args)

    await GatedComponent.gate
  }

  public override mount(): void {
    GatedComponent.log.push("mount")
  }

  public override destroy(): void {
    GatedComponent.log.push("destroy")

    super.destroy()
  }
}

class DeferredLoader {
  public readonly tags: string[] = []

  public readonly pending: (() => void)[] = []

  public isDeferred = false

  public findLoadedDefinition(): undefined {
    return undefined
  }

  public loadDefinition(tag: string): Promise<IComponentDefinition> {
    const definition: IComponentDefinition = { tag, dimension: {}, type: "Gated" }

    this.tags.push(tag)

    return this.isDeferred
      ? new Promise((resolve) => this.pending.push(() => resolve(definition)))
      : Promise.resolve(definition)
  }
}

function createManager(): {
  manager: ComponentManager
  loader: DeferredLoader
  styles: { apply: jasmine.Spy; remove: jasmine.Spy; preload: jasmine.Spy }
} {
  const loader = new DeferredLoader()
  const styles = {
    apply: jasmine.createSpy("apply").and.resolveTo(),
    remove: jasmine.createSpy("remove"),
    preload: jasmine.createSpy("preload"),
  }

  const manager = new ComponentManager(
    loader as never,
    { current: {} } as never,
    {} as never,
    new Map<string, never>([["Gated", GatedComponent as never]]),
    () => ({}) as never,
    styles as never,
  )

  return { manager, loader, styles }
}

class FakeElement extends PlatformComponent {
  public static readonly hxName = "FakeElement"

  public override mount(): void {}

  public override setProperty(): void {}

  public override setContent(): void {}
}

const emitter = { on: (): void => {}, off: (): void => {} }

const literal = (name: string): IComponentProperty => ({ name, type: "literal", value: `"${name}"` })

// Binding `a` stays pending until released, so a stop can land between it and
// the bindings after it.
function createBindingHarness(type: string): {
  manager: ComponentManager
  bound: string[]
  rebound: string[]
  release: () => void
} {
  const bound: string[] = []
  const rebound: string[] = []
  let release = (): void => {}

  const context = {
    state: { changed: emitter },
    binder: {
      bind: (target: string): Promise<void> | undefined => {
        bound.push(target)

        return target.endsWith("a") ? new Promise((resolve) => (release = resolve)) : undefined
      },
      unbind: (): void => {},
      rebind: (target: string): void => void rebound.push(target),
    },
    get components(): ComponentManager {
      return manager
    },
  }

  const manager = new ComponentManager(
    {
      loadDefinition: (tag: string) => Promise.resolve({ tag, dimension: {}, type }),
      findLoadedDefinition: () => undefined,
    } as never,
    { current: {} } as never,
    {} as never,
    new Map<string, never>([
      ["DeclarativeComponent", DeclarativeComponent as never],
      ["FakeElement", FakeElement as never],
    ]),
    () => context as never,
    undefined,
  )

  return { manager, bound, rebound, release: () => release() }
}

const stale = jasmine.objectContaining({ code: Errors.staleComponent.code })

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve))

describe("ComponentManager runs", () => {
  beforeEach(() => {
    GatedComponent.gate = undefined
    GatedComponent.log = []
  })

  it("then abandons a build whose definition loads after a stop, so it is neither styled nor mounted", async () => {
    const { manager, loader, styles } = createManager()

    loader.isDeferred = true

    const building = manager.build({ tag: "el" }, undefined, undefined, undefined)

    manager.clear()
    loader.pending[0]()

    await expectAsync(building).toBeRejectedWith(stale)

    expect(styles.apply).not.toHaveBeenCalled()
    expect(GatedComponent.log).toEqual([])
  })

  it("then refuses a child of a component from a stopped run, so work resumed after the stop builds nothing", async () => {
    const { manager, loader } = createManager()
    const parent = await manager.build({ tag: "page" }, undefined, undefined, undefined)

    manager.clear()

    await expectAsync(manager.build({ tag: "el" }, parent, parent, undefined)).toBeRejectedWith(stale)

    expect(loader.tags).toEqual(["page"])
  })

  it("then destroys an instance whose build a stop interrupted, so nothing it bound outlives the run", async () => {
    const { manager, styles } = createManager()
    let open!: () => void

    GatedComponent.gate = new Promise((resolve) => (open = resolve))

    const building = manager.build({ tag: "el" }, undefined, undefined, undefined)

    await settle()

    manager.clear()
    open()

    await expectAsync(building).toBeRejectedWith(stale)

    expect(styles.apply).not.toHaveBeenCalled()
    expect(GatedComponent.log).toEqual(["destroy"])
  })

  it("then refuses to update a component from a stopped run", async () => {
    const { manager } = createManager()
    const component = await manager.build({ tag: "el" }, undefined, undefined, undefined)

    manager.clear()

    await expectAsync(manager.update(component, { tag: "el" })).toBeRejectedWith(stale)
  })

  for (const type of ["DeclarativeComponent", "FakeElement"]) {
    it(`then binds nothing more on a ${type} destroyed by a stop while its update was in flight, so no binding leaks into the next run`, async () => {
      const { manager, bound, rebound, release } = createBindingHarness(type)
      const component = await manager.build(
        { tag: "Card", name: "Card", properties: [literal("b")] },
        undefined,
        undefined,
        undefined,
      )
      const boundA = manager.getTargetFQPropertyName(component, "a")

      bound.length = 0

      const updating = manager.update(component, {
        tag: "Card",
        name: "Card",
        properties: [literal("a"), literal("b"), literal("c")],
      })

      await settle()

      manager.destroy(component)
      manager.clear()
      release()

      await expectAsync(updating).toBeRejectedWith(stale)

      expect(bound).toEqual([boundA])
      expect(rebound).toEqual([])
    })
  }

  it("then builds as usual after a stop, so a restarted run is current", async () => {
    const { manager, styles } = createManager()

    manager.clear()

    const component = await manager.build({ tag: "el" }, undefined, undefined, undefined)

    expect(styles.apply).toHaveBeenCalledOnceWith(component)
    expect(GatedComponent.log).toEqual(["mount"])
  })
})
