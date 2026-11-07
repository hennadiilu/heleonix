import { DimensionManager } from "../../src/dimensions/DimensionManager"
import { HeleonixError } from "../../src/errors/HeleonixError"
import { Errors } from "../../src/errors/Errors"
import type { IDimension, IDimensionDefinition } from "@heleonix/hx-language"

const definitions: readonly IDimensionDefinition[] = [
  { name: "culture", values: ["en-US", "uk-UA"] },
  { name: "env", values: ["dev", "prod"] },
]

function createManager(): { manager: DimensionManager; changes: IDimension[] } {
  const manager = new DimensionManager(definitions)
  const changes: IDimension[] = []

  manager.changed.on((dimension) => void changes.push({ ...dimension }))

  return { manager, changes }
}

describe("DimensionManager.update", () => {
  it("then applies a declared diff and emits the new dimension", () => {
    const { manager, changes } = createManager()

    void manager.update({ culture: "en-US" })

    expect(manager.current).toEqual({ culture: "en-US" })
    expect(manager.currentKey).toBe('["en-US",null]')
    expect(changes).toEqual([{ culture: "en-US" }])
  })

  it("then rejects a dimension no definition declares", () => {
    const { manager, changes } = createManager()

    expect(() => manager.update({ theme: "dark" })).toThrowMatching(
      (e: HeleonixError) => e.code === Errors.unknownDimension.code,
    )

    expect(manager.current).toEqual({})
    expect(changes).toEqual([])
  })

  it("then rejects a value its dimension does not declare", () => {
    const { manager, changes } = createManager()

    expect(() => manager.update({ culture: "de-DE" })).toThrowMatching(
      (e: HeleonixError) => e.code === Errors.invalidDimensionValue.code,
    )

    expect(manager.current).toEqual({})
    expect(changes).toEqual([])
  })

  it("then rejects the whole diff when one of its dimensions is invalid", () => {
    const { manager, changes } = createManager()

    expect(() => manager.update({ culture: "en-US", env: "staging" })).toThrow()

    expect(manager.current).toEqual({})
    expect(changes).toEqual([])
  })

  it("then stays silent when the diff changes nothing, so no theme, style or root reconcile is triggered", () => {
    const { manager, changes } = createManager()

    void manager.update({ culture: "en-US", env: "dev" })
    void manager.update({ culture: "en-US" })
    void manager.update({})

    expect(changes.length).toBe(1)
  })

  it("then emits when a diff changes one of several dimensions", () => {
    const { manager, changes } = createManager()

    void manager.update({ culture: "en-US", env: "dev" })
    void manager.update({ culture: "en-US", env: "prod" })

    expect(manager.current).toEqual({ culture: "en-US", env: "prod" })
    expect(changes.length).toBe(2)
  })

  it("then makes the dimension current at once, and settles once every subscriber has, one after another", async () => {
    const manager = new DimensionManager(definitions)
    const log: string[] = []
    let releaseFirst = (): void => {}

    manager.changed.on(() => {
      log.push("first started")

      return new Promise<void>((resolve) => (releaseFirst = resolve)).then(() => void log.push("first done"))
    })
    manager.changed.on(() => void log.push("second"))

    const updating = manager.update({ culture: "en-US" })

    expect(manager.current).toEqual({ culture: "en-US" })
    expect(log).toEqual(["first started"])

    releaseFirst()
    await updating

    expect(log).toEqual(["first started", "first done", "second"])
  })
})

describe("DimensionManager.currentKey", () => {
  it("then matches the encoding of the empty dimension before any update", () => {
    expect(new DimensionManager(definitions).currentKey).toBe("[null,null]")
  })

  it("then keys apart dimensions that set the same value on different names", () => {
    const shared: readonly IDimensionDefinition[] = [
      { name: "brand", values: ["x"] },
      { name: "region", values: ["x"] },
    ]

    const byBrand = new DimensionManager(shared)
    const byRegion = new DimensionManager(shared)

    void byBrand.update({ brand: "x" })
    void byRegion.update({ region: "x" })

    expect(byBrand.currentKey).not.toBe(byRegion.currentKey)
  })
})
