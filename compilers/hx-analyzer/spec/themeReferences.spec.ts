import { Analyzer } from "@heleonix/hx-analyzer"
import type { IAnalyzerFile } from "@heleonix/hx-analyzer"
import { EXT_STYLE, EXT_THEME } from "@heleonix/hx-language"
import type { IDimension } from "@heleonix/hx-language"

function createAnalyzer(...files: IAnalyzerFile[]): Analyzer {
  const analyzer = new Analyzer()

  for (const file of files) {
    analyzer.setFile(file)
  }

  return analyzer
}

function createThemeFile(name: string, source: string, dimension: IDimension = {}, folder = "/src"): IAnalyzerFile {
  const segments = Object.values(dimension)
    .map((value) => `.${value}`)
    .join("")

  return { path: `${folder}/${name}${segments}.hxt`, ext: EXT_THEME, name, dimension, source }
}

const styleFile = (source: string): IAnalyzerFile => ({
  path: "/src/Button.hxs",
  ext: EXT_STYLE,
  name: "Button",
  dimension: {},
  source,
})

const foundation = createThemeFile(
  "Foundation",
  `Palette { Neutral { t90: #18181b; } Blue { t60: #0f62fe; } }
Colors { Text { default: {$Palette.Neutral.t90}; } }`,
)

const ocean = createThemeFile(
  "Ocean",
  `---\nbase: Foundation\n---\nPalette { Blue { t60: #0043ce; } Teal { t50: #009d9a; } }`,
)

const codes = (diagnostics: readonly { code: string }[]): string[] => diagnostics.map((found) => found.code)

describe("Analyzer theme references (0004/0005)", () => {
  describe("given a style referencing a defined token", () => {
    it("then reports no diagnostics", async () => {
      expect(await createAnalyzer(foundation, ocean, styleFile(`color: {$Colors.Text.default};`)).analyze()).toEqual([])
    })
  })

  describe("given a style referencing a token only some theme defines", () => {
    it("then resolves it, since a style does not know which theme will be active", async () => {
      expect(await createAnalyzer(foundation, ocean, styleFile(`color: {$Palette.Teal.t50};`)).analyze()).toEqual([])
    })
  })

  describe("given a style referencing an unknown token", () => {
    it("then reports the unresolved theme reference", async () => {
      const result = await createAnalyzer(foundation, styleFile(`color: {$Colors.Text.nope};`)).analyze()

      expect(result).toEqual([
        jasmine.objectContaining({ code: "HX_ANALYZER_0004", file: "/src/Button.hxs", subject: "{$Colors.Text.nope}" }),
      ])
    })
  })

  describe("given a theme alias to an unknown token", () => {
    const broken = createThemeFile("Foundation", `Colors { Text { default: {$Palette.Neutral.missing}; } }`)

    it("then reports the unresolved theme reference on the theme file", async () => {
      expect(await createAnalyzer(broken).analyze()).toEqual([
        jasmine.objectContaining({
          code: "HX_ANALYZER_0004",
          file: "/src/Foundation.hxt",
          subject: "{$Palette.Neutral.missing}",
        }),
      ])
    })
  })

  describe("given a theme aliasing a token of its base", () => {
    const shop = createThemeFile(
      "Shop",
      `---\nbase: Ocean\n---\nBrand { logo: {$Palette.Teal.t50}; text: {$Colors.Text.default}; }`,
    )

    it("then resolves it through the whole base chain", async () => {
      expect(await createAnalyzer(foundation, ocean, shop).analyze()).toEqual([])
    })
  })

  describe("given a theme aliasing a token only an unrelated theme defines", () => {
    const slate = createThemeFile("Slate", `---\nbase: Foundation\n---\nBrand { accent: {$Palette.Teal.t50}; }`)

    it("then reports it, since the theme cannot resolve against the other one", async () => {
      expect(await createAnalyzer(foundation, ocean, slate).analyze()).toEqual([
        jasmine.objectContaining({ code: "HX_ANALYZER_0004", file: "/src/Slate.hxt", subject: "{$Palette.Teal.t50}" }),
      ])
    })
  })

  describe("given a dimension overlay that picks another base", () => {
    const slate = createThemeFile("Slate", `---\nbase: Foundation\n---\nPalette { Blue { t60: #525252; } }`)
    const shop = createThemeFile("Shop", `---\nbase: Ocean\n---\nBrand { logo: {$Palette.Teal.t50}; }`)
    const shopSlate = createThemeFile("Shop", `---\nbase: Slate\n---\n`, { palette: "slate" })

    it("then checks the theme's aliases against that base too", async () => {
      expect(await createAnalyzer(foundation, ocean, slate, shop, shopSlate).analyze()).toEqual([
        jasmine.objectContaining({ code: "HX_ANALYZER_0004", file: "/src/Shop.hxt", subject: "{$Palette.Teal.t50}" }),
      ])
    })

    it("then leaves an alias alone where a more specific file replaces it", async () => {
      const replaced = createThemeFile("Shop", `---\nbase: Slate\n---\nBrand { logo: grey; }`, { palette: "slate" })

      expect(await createAnalyzer(foundation, ocean, slate, shop, replaced).analyze()).toEqual([])
    })
  })

  describe("given an alias cycle", () => {
    it("then reports both tokens on the cycle", async () => {
      const result = await createAnalyzer(createThemeFile("Cycle", `A { a: {$A.b}; b: {$A.a}; }`)).analyze()
      const cycles = result.filter((found) => found.code === "HX_ANALYZER_0005")

      expect(cycles.map((found) => found.subject).sort()).toEqual(["A.a", "A.b"])
    })

    it("then reports a cycle a theme closes over its base on the theme", async () => {
      const shop = createThemeFile(
        "Shop",
        `---\nbase: Foundation\n---\nPalette { Neutral { t90: {$Colors.Text.default}; } }`,
      )
      const result = await createAnalyzer(foundation, shop).analyze()

      expect(result).toEqual([
        jasmine.objectContaining({ code: "HX_ANALYZER_0005", file: "/src/Shop.hxt", subject: "Palette.Neutral.t90" }),
      ])
    })
  })

  describe("given tokens delivered by a dependency's meta", () => {
    const meta = {
      schemaVersion: 1,
      themes: [{ name: "Foundation", dimension: {}, tokens: { "Brand.accent": "#7c3aed" } }],
    }

    it("then resolves a style against them", async () => {
      const analyzer = createAnalyzer(styleFile(`background-color: {$Brand.accent};`))
      analyzer.addMeta(meta)

      expect(await analyzer.analyze()).toEqual([])
    })

    it("then lets a workspace theme build on a dependency's theme and alias its tokens", async () => {
      const analyzer = createAnalyzer(
        createThemeFile("Shop", `---\nbase: Foundation\n---\nBrand { logo: {$Brand.accent}; }`),
      )
      analyzer.addMeta(meta)

      expect(await analyzer.analyze()).toEqual([])
    })
  })

  describe("given the theme token accessor", () => {
    it("then merges every workspace theme and dependency meta", async () => {
      const analyzer = createAnalyzer(foundation, ocean)
      analyzer.addMeta({
        schemaVersion: 1,
        themes: [{ name: "Brand", dimension: {}, tokens: { "Brand.accent": "#7c3aed" } }],
      })

      await analyzer.analyze()

      const tokens = analyzer.getThemeTokens()

      expect(tokens.get("Palette.Teal.t50")).toBe("#009d9a")
      expect(tokens.get("Colors.Text.default")).toBe("{$Palette.Neutral.t90}")
      expect(tokens.get("Brand.accent")).toBe("#7c3aed")
    })
  })
})

describe("Analyzer theme bases (0019/0020/0021)", () => {
  describe("given a base nothing provides", () => {
    it("then reports the unknown base on the file declaring it", async () => {
      const result = await createAnalyzer(
        createThemeFile("Shop", `---\nbase: Coral\n---\nBrand { logo: red; }`),
      ).analyze()

      expect(result).toEqual([
        jasmine.objectContaining({ code: "HX_ANALYZER_0019", file: "/src/Shop.hxt", subject: "Coral" }),
      ])
    })
  })

  describe("given themes built on each other in a cycle", () => {
    it("then reports the cycle on each file declaring a base on it", async () => {
      const result = await createAnalyzer(
        createThemeFile("A", `---\nbase: B\n---\nx { y: 1; }`),
        createThemeFile("B", `---\nbase: A\n---\nx { y: 2; }`),
      ).analyze()

      expect(codes(result)).toEqual(["HX_ANALYZER_0020", "HX_ANALYZER_0020"])
      expect(result.map((found) => found.file).sort()).toEqual(["/src/A.hxt", "/src/B.hxt"])
    })

    it("then reports a theme built on itself", async () => {
      const result = await createAnalyzer(createThemeFile("C", `---\nbase: C\n---\nx { y: 1; }`)).analyze()

      expect(result).toEqual([jasmine.objectContaining({ code: "HX_ANALYZER_0020", file: "/src/C.hxt" })])
    })
  })

  describe("given two files of one theme for the same dimension", () => {
    it("then reports both, while files for other dimensions stay fine", async () => {
      const result = await createAnalyzer(
        createThemeFile("Ocean", `Palette { a: 1; }`, {}, "/src/palette"),
        createThemeFile("Ocean", `Colors { b: 2; }`, {}, "/src/colors"),
        createThemeFile("Ocean", `Palette { a: 3; }`, { customer: "b" }),
      ).analyze()

      expect(codes(result)).toEqual(["HX_ANALYZER_0021", "HX_ANALYZER_0021"])
      expect(result.map((found) => found.file).sort()).toEqual(["/src/colors/Ocean.hxt", "/src/palette/Ocean.hxt"])
    })
  })
})
