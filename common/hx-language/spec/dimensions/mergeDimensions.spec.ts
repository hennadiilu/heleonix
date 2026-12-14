import { mergeDimensions } from "@heleonix/hx-language"
import type { DimensionUsage, IDimension, IDimensionDefinition } from "@heleonix/hx-language"

interface IEntries {
  dimension: IDimension
  usage?: DimensionUsage
  entries: Record<string, string>
}

const definitions: readonly IDimensionDefinition[] = [{ name: "culture", values: ["en-US", "uk-UA"] }]

const merge = (base: IEntries | undefined, extension: IEntries): IEntries => {
  const result = base ?? { dimension: { ...extension.dimension }, entries: {} }

  Object.assign(result.entries, extension.entries)

  return result
}

describe("mergeDimensions", () => {
  describe("given one matching definition", () => {
    it("then hands it back as it is", () => {
      const only: IEntries = { dimension: {}, entries: { a: "1" } }

      expect(mergeDimensions([only], { culture: "uk-UA" }, definitions, merge, "extend")).toBe(only)
    })
  })

  describe("given definitions extending one another", () => {
    it("then overlays the more specific on a copy, leaving every definition as written", () => {
      const general: IEntries = { dimension: {}, entries: { a: "1", b: "1" } }
      const specific: IEntries = { dimension: { culture: "uk-UA" }, entries: { b: "2" } }

      const merged = mergeDimensions([specific, general], { culture: "uk-UA" }, definitions, merge, "extend")

      expect(merged?.entries).toEqual({ a: "1", b: "2" })
      expect(general.entries).toEqual({ a: "1", b: "1" })
      expect(specific.entries).toEqual({ b: "2" })
    })
  })

  describe("given a base and a definition extending it", () => {
    it("then overlays it on a copy of the base", () => {
      const base: IEntries = { dimension: {}, entries: { a: "1" } }
      const extension: IEntries = { dimension: {}, entries: { a: "2" } }

      const merged = mergeDimensions([extension], { culture: "en-US" }, definitions, merge, "extend", base)

      expect(merged?.entries).toEqual({ a: "2" })
      expect(base.entries).toEqual({ a: "1" })
    })
  })

  describe("given a more specific definition overriding", () => {
    it("then hands that one back as it is", () => {
      const general: IEntries = { dimension: {}, entries: { a: "1" } }
      const specific: IEntries = { dimension: { culture: "uk-UA" }, usage: "override", entries: { b: "2" } }

      expect(mergeDimensions([general, specific], { culture: "uk-UA" }, definitions, merge, "extend")).toBe(specific)
    })
  })
})
