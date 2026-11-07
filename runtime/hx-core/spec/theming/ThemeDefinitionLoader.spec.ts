import { DefinitionSelectionStrategy, DefinitionSource, ThemeDefinitionLoader } from "@heleonix/hx-core"
import { DimensionManager } from "../../src/dimensions/DimensionManager"
import type { IThemeDefinition, IThemeTokenGroup } from "@heleonix/hx-language"

class ThemeSource extends DefinitionSource<IThemeDefinition> {
  public loads = 0

  public gate: Promise<void> = Promise.resolve()

  public constructor(private readonly themes: readonly IThemeDefinition[]) {
    super()
  }

  public async loadDefinitions(name: string): Promise<readonly IThemeDefinition[]> {
    this.loads++

    await this.gate

    return this.themes.filter((theme) => theme.name === name)
  }
}

const createTheme = (
  name: string,
  tokens: IThemeTokenGroup,
  more: Partial<Omit<IThemeDefinition, "name" | "tokens">> = {},
): IThemeDefinition => ({ name, dimension: {}, tokens, ...more })

const dimensions = (): DimensionManager => {
  const manager = new DimensionManager([
    { name: "customer", values: ["a", "b"] },
    { name: "palette", values: ["ocean", "slate"] },
  ])

  manager.update({ customer: "a" })

  return manager
}

function createLoader(
  sources: readonly ThemeSource[],
  selectionStrategy?: DefinitionSelectionStrategy,
  manager = dimensions(),
): ThemeDefinitionLoader {
  return new ThemeDefinitionLoader(manager, sources, selectionStrategy)
}

describe("ThemeDefinitionLoader", () => {
  describe("given themes of several names", () => {
    it("then loads only the files of the named theme", async () => {
      const source = new ThemeSource([
        createTheme("Ocean", { accent: "blue" }),
        createTheme("Slate", { accent: "grey" }),
      ])

      expect((await createLoader([source]).loadTheme("Slate"))?.tokens).toEqual({ accent: "grey" })
    })

    it("then resolves no theme for a name nothing provides", async () => {
      expect(await createLoader([new ThemeSource([createTheme("Ocean", {})])]).loadTheme("Shop")).toBeUndefined()
    })
  })

  describe("given one theme across dimension overlays and sources", () => {
    it("then merges a dimension overlay per token", async () => {
      const source = new ThemeSource([
        createTheme("Ocean", { Palette: { Blue: { t60: "#0f62fe", t70: "#0043ce" } } }),
        createTheme("Ocean", { Palette: { Blue: { t60: "#7c3aed" } } }, { dimension: { customer: "a" } }),
      ])

      expect((await createLoader([source]).loadTheme("Ocean"))?.tokens).toEqual({
        Palette: { Blue: { t60: "#7c3aed", t70: "#0043ce" } },
      })
    })

    it("then lets the later-registered source win per leaf", async () => {
      const library = new ThemeSource([createTheme("Ocean", { Palette: { Blue: { t60: "#0f62fe", t70: "#0043ce" } } })])
      const app = new ThemeSource([createTheme("Ocean", { Palette: { Blue: { t60: "#001d6c" } } })])

      expect((await createLoader([library, app]).loadTheme("Ocean"))?.tokens).toEqual({
        Palette: { Blue: { t60: "#001d6c", t70: "#0043ce" } },
      })
    })

    it("then honours the selection strategy, so the last source's theme can replace the others", async () => {
      const library = new ThemeSource([createTheme("Ocean", { Palette: { Blue: { t60: "#0f62fe" } } })])
      const app = new ThemeSource([createTheme("Ocean", { Spacing: { xs: "2px" } })])

      const resolved = await createLoader([library, app], DefinitionSelectionStrategy.Last).loadTheme("Ocean")

      expect(resolved?.tokens).toEqual({ Spacing: { xs: "2px" } })
    })

    it("then stops at a source whose matching file overrides, so the sources below it are never loaded", async () => {
      const library = new ThemeSource([createTheme("Ocean", { Palette: { Blue: { t60: "#0f62fe" } } })])
      const app = new ThemeSource([
        createTheme("Ocean", { Spacing: { xs: "2px" } }, { dimension: { customer: "a" }, usage: "override" }),
      ])

      expect((await createLoader([library, app]).loadTheme("Ocean"))?.tokens).toEqual({ Spacing: { xs: "2px" } })
      expect(library.loads).toBe(0)
    })

    it("then keeps loading below an overriding file that does not match the current dimension", async () => {
      const library = new ThemeSource([createTheme("Ocean", { Palette: { Blue: { t60: "#0f62fe" } } })])
      const app = new ThemeSource([
        createTheme("Ocean", { Spacing: { xs: "2px" } }, { dimension: { customer: "b" }, usage: "override" }),
      ])

      expect((await createLoader([library, app]).loadTheme("Ocean"))?.tokens).toEqual({
        Palette: { Blue: { t60: "#0f62fe" } },
      })
      expect(library.loads).toBe(1)
    })

    it("then never picks up a variant for a dimension the application does not declare", async () => {
      const library = new ThemeSource([
        createTheme("Ocean", { gap: "8px" }),
        createTheme("Ocean", { gap: "4px" }, { dimension: { density: "compact" } }),
      ])

      expect((await createLoader([library]).loadTheme("Ocean"))?.tokens).toEqual({ gap: "8px" })
    })

    it("then merges a font face per descriptor across a dimension overlay and adds a face of another identity", async () => {
      const source = new ThemeSource([
        createTheme(
          "Ocean",
          {},
          { fontFaces: { "font-family: inter": { "font-family": '"Inter"', src: "url(/inter.woff2)" } } },
        ),
        createTheme(
          "Ocean",
          {},
          {
            dimension: { customer: "a" },
            fontFaces: {
              "font-family: inter": { "font-display": "swap" },
              "font-family: brand": { "font-family": "Brand", src: "url(/brand.woff2)" },
            },
          },
        ),
      ])

      expect((await createLoader([source]).loadTheme("Ocean"))?.fontFaces).toEqual({
        "font-family: inter": { "font-family": '"Inter"', src: "url(/inter.woff2)", "font-display": "swap" },
        "font-family: brand": { "font-family": "Brand", src: "url(/brand.woff2)" },
      })
    })
  })

  describe("given a theme built on a base", () => {
    const library = (): ThemeSource =>
      new ThemeSource([
        createTheme("Foundation", {
          Colors: { primary: "{$Palette.accent}" },
          Palette: { accent: "black" },
          gap: "8px",
        }),
        createTheme("Ocean", { Palette: { accent: "blue" } }, { base: "Foundation" }),
        createTheme("Ocean", { Palette: { accent: "navy" }, gap: "6px" }, { dimension: { customer: "a" } }),
        createTheme("Slate", { Palette: { accent: "grey" } }, { base: "Foundation" }),
      ])

    it("then lays the theme over the whole of its base chain", async () => {
      const app = new ThemeSource([createTheme("Shop", { Brand: { logo: "{$Palette.accent}" } }, { base: "Ocean" })])

      expect((await createLoader([library(), app]).loadTheme("Shop"))?.tokens).toEqual({
        Colors: { primary: "{$Palette.accent}" },
        Palette: { accent: "navy" },
        gap: "6px",
        Brand: { logo: "{$Palette.accent}" },
      })
    })

    it("then lets the theme's own token win over a dimension overlay of its base", async () => {
      const app = new ThemeSource([createTheme("Shop", { gap: "10px" }, { base: "Ocean" })])

      expect((await createLoader([library(), app]).loadTheme("Shop"))?.tokens["gap"]).toBe("10px")
    })

    it("then lets a dimension overlay pick another base", async () => {
      const manager = dimensions()
      const app = new ThemeSource([
        createTheme("Shop", { gap: "10px" }, { base: "Ocean" }),
        createTheme("Shop", {}, { dimension: { palette: "slate" }, base: "Slate" }),
      ])
      const loader = createLoader([library(), app], undefined, manager)

      expect((await loader.loadTheme("Shop"))?.tokens["Palette"]).toEqual({ accent: "navy" })

      manager.update({ palette: "slate" })

      expect((await loader.loadTheme("Shop"))?.tokens).toEqual({
        Colors: { primary: "{$Palette.accent}" },
        Palette: { accent: "grey" },
        gap: "10px",
      })
    })

    it("then restarts the theme at an overriding overlay, its base included unless restated", async () => {
      const manager = dimensions()
      const app = new ThemeSource([
        createTheme("Shop", { gap: "10px" }, { base: "Ocean" }),
        createTheme("Shop", { gap: "12px" }, { dimension: { palette: "ocean" }, usage: "override" }),
        createTheme("Shop", {}, { dimension: { palette: "slate" }, usage: "override", base: "Slate" }),
      ])
      const loader = createLoader([library(), app], undefined, manager)

      manager.update({ palette: "ocean" })

      expect((await loader.loadTheme("Shop"))?.tokens).toEqual({ gap: "12px" })

      manager.update({ palette: "slate" })

      expect((await loader.loadTheme("Shop"))?.tokens).toEqual({
        Colors: { primary: "{$Palette.accent}" },
        Palette: { accent: "grey" },
        gap: "8px",
      })
    })

    it("then resolves the whole chain for the dimension current when the load started", async () => {
      const manager = dimensions()
      const app = new ThemeSource([createTheme("Shop", {}, { base: "Ocean" })])
      let open = (): void => {}

      app.gate = new Promise((resolve) => (open = resolve))

      const loading = createLoader([library(), app], undefined, manager).loadTheme("Shop")

      manager.update({ customer: "b" })
      open()

      expect((await loading)?.tokens["Palette"]).toEqual({ accent: "navy" })
    })

    it("then leaves the cached definitions of the chain as they were", async () => {
      const loader = createLoader([
        library(),
        new ThemeSource([createTheme("Shop", { Palette: { accent: "red" } }, { base: "Ocean" })]),
      ])

      await loader.loadTheme("Shop")

      expect((await loader.loadTheme("Ocean"))?.tokens["Palette"]).toEqual({ accent: "navy" })
      expect((await loader.loadDefinition("Ocean"))?.tokens).toEqual({ Palette: { accent: "navy" }, gap: "6px" })
    })

    it("then shares one load between concurrent callers, until cleared", async () => {
      const app = new ThemeSource([createTheme("Shop", {}, { base: "Ocean" })])
      const loader = createLoader([library(), app])

      const [first, second] = await Promise.all([loader.loadTheme("Shop"), loader.loadTheme("Shop")])

      expect(first).toBe(second)

      loader.clear()

      expect(await loader.loadTheme("Shop")).not.toBe(first)
    })

    it("then rejects a base nothing provides", async () => {
      const app = new ThemeSource([createTheme("Shop", {}, { base: "Coral" })])

      await expectAsync(createLoader([library(), app]).loadTheme("Shop")).toBeRejectedWith(
        jasmine.objectContaining({ code: "HX_CORE_1000" }),
      )
    })

    it("then rejects themes built on each other in a cycle", async () => {
      const cycle = new ThemeSource([createTheme("A", {}, { base: "B" }), createTheme("B", {}, { base: "A" })])
      const self = new ThemeSource([createTheme("C", {}, { base: "C" })])

      await expectAsync(createLoader([cycle]).loadTheme("A")).toBeRejectedWith(
        jasmine.objectContaining({ code: "HX_CORE_1001" }),
      )
      await expectAsync(createLoader([self]).loadTheme("C")).toBeRejectedWith(
        jasmine.objectContaining({ code: "HX_CORE_1001" }),
      )
    })
  })
})
