import { DefinitionSource, StyleDefinitionLoader } from "@heleonix/hx-core"
import { DimensionManager } from "../../src/dimensions/DimensionManager"
import type { IStyleDefinition } from "@heleonix/hx-language"

const base: IStyleDefinition = { name: "Button", dimension: {}, rules: { "": { color: "red" } } }
const branded: IStyleDefinition = { name: "Button", dimension: { brand: "b" }, rules: { "": { color: "blue" } } }

class DeferredSource extends DefinitionSource<IStyleDefinition> {
  public readonly pending: { resolve(definitions: readonly IStyleDefinition[]): void; reject(error: Error): void }[] =
    []

  public loadDefinitions(): Promise<readonly IStyleDefinition[]> {
    return new Promise((resolve, reject) => this.pending.push({ resolve, reject }))
  }
}

function createSubject(): { loader: StyleDefinitionLoader; source: DeferredSource; dimensions: DimensionManager } {
  const dimensions = new DimensionManager([{ name: "brand", values: ["a", "b"] }])
  const source = new DeferredSource()

  return { loader: new StyleDefinitionLoader(dimensions, [source]), source, dimensions }
}

describe("DefinitionLoader", () => {
  describe("when the dimension changes while a source is still loading", () => {
    it("then resolves for the dimension current when the load started, and loads afresh for the new one", async () => {
      const { loader, source, dimensions } = createSubject()
      const started = loader.loadDefinition("Button")

      void dimensions.update({ brand: "b" })
      source.pending[0].resolve([base, branded])

      expect((await started)?.rules).toEqual({ "": { color: "red" } })

      const switched = loader.loadDefinition("Button")

      source.pending[1].resolve([base, branded])

      expect((await switched)?.rules).toEqual({ "": { color: "blue" } })
    })
  })

  describe("when warmed after a dimension change", () => {
    it("then loads every definition loaded so far for the new dimension, so the next load finds it cached", async () => {
      const { loader, source, dimensions } = createSubject()
      const before = loader.loadDefinition("Button")

      source.pending[0].resolve([base, branded])
      await before

      void dimensions.update({ brand: "b" })

      const warming = loader.warm()

      expect(source.pending.length).toBe(2)

      source.pending[1].resolve([base, branded])
      await warming

      const after = loader.loadDefinition("Button")

      expect(source.pending.length).toBe(2)
      expect((await after)?.rules).toEqual({ "": { color: "blue" } })
    })

    it("then settles even when a load fails, leaving the failure for the next load to retry", async () => {
      const { loader, source, dimensions } = createSubject()
      const before = loader.loadDefinition("Button")

      source.pending[0].resolve([base])
      await before

      void dimensions.update({ brand: "b" })

      const warming = loader.warm()

      source.pending[1].reject(new Error("offline"))

      await expectAsync(warming).toBeResolved()

      void loader.loadDefinition("Button")

      expect(source.pending.length).toBe(3)
    })
  })

  describe("when callers load the same definition concurrently", () => {
    it("then they share one load", async () => {
      const { loader, source } = createSubject()
      const first = loader.loadDefinition("Button")
      const second = loader.loadDefinition("Button")

      source.pending[0].resolve([base])

      expect(source.pending.length).toBe(1)
      expect(await first).toBe(await second)
    })
  })

  describe("when a load fails", () => {
    it("then does not cache the failure, so a later call loads again", async () => {
      const { loader, source } = createSubject()
      const failed = loader.loadDefinition("Button")

      source.pending[0].reject(new Error("offline"))

      await expectAsync(failed).toBeRejectedWithError("offline")

      const retried = loader.loadDefinition("Button")

      source.pending[1].resolve([base])

      expect((await retried)?.rules).toEqual({ "": { color: "red" } })
    })
  })
})
