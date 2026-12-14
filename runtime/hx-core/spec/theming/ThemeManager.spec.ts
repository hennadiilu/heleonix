import { ThemeManager } from "../../src/theming/ThemeManager"
import { createCounterStyleIds } from "../../src/theming/createCounterStyleIds"
import { createThemeVariableId } from "../../src/theming/createThemeVariableId"
import type { ITheme, IThemeDriver } from "@heleonix/hx-core"
import type { IThemeDefinition } from "@heleonix/hx-language"

class FakeThemeDriver implements IThemeDriver {
  public theme?: ITheme

  public apply(theme: ITheme): void {
    this.theme = theme
  }
}

const loaded: IThemeDefinition = {
  name: "",
  dimension: {},
  tokens: { Palette: { Blue: { t60: "#0f62fe" } }, Colors: { primary: "{$Palette.Blue.t60}", label: "'{$Text.x}'" } },
  keyframes: { pulse: { "50%": ["transform", "scale(1.1)"] } },
  fontFaces: { "font-family: inter": ["font-family", '"Inter"', "src", "url(/inter.woff2)"] },
  counterStyles: { thumbs: ["system", "cyclic", "symbols", "{$Symbols.thumb}"] },
}

class FakeThemeProvider {
  public readonly names: string[] = []

  public constructor(private readonly theme = loaded) {}

  public loadTheme(name: string): Promise<IThemeDefinition> {
    this.names.push(name)

    return Promise.resolve(this.theme)
  }
}

class DeferredThemeProvider {
  public readonly pending: ((theme: IThemeDefinition | undefined) => void)[] = []

  public loadTheme(): Promise<IThemeDefinition | undefined> {
    return new Promise((resolve) => this.pending.push(resolve))
  }
}

const createTheme = (blue: string): IThemeDefinition => ({
  name: "",
  dimension: {},
  tokens: { Palette: { Blue: { t60: blue } } },
})

describe("ThemeManager", () => {
  it("then loads its theme by name, both to publish it and for styles to read", async () => {
    const themes = new FakeThemeProvider()
    const manager = new ThemeManager("Shop", themes as never, () => new FakeThemeDriver())

    await manager.apply()
    await manager.loadTheme()

    expect(themes.names).toEqual(["Shop", "Shop"])
  })

  it("then publishes each token under its id, an alias as a reference to the id it names", async () => {
    const driver = new FakeThemeDriver()
    const manager = new ThemeManager("App", new FakeThemeProvider() as never, () => driver)

    await manager.apply()

    expect(driver.theme).toEqual({
      variables: {
        [createThemeVariableId("Palette.Blue.t60")]: "#0f62fe",
        [createThemeVariableId("Colors.primary")]: `{${createThemeVariableId("Palette.Blue.t60")}}`,
        [createThemeVariableId("Colors.label")]: "'{$Text.x}'",
      },
      fontFaces: { "font-family: inter": ["font-family", '"Inter"', "src", "url(/inter.woff2)"] },
      counterStyles: {
        [createCounterStyleIds(loaded.counterStyles).get("thumbs")!]: [
          "system",
          "cyclic",
          "symbols",
          `{${createThemeVariableId("Symbols.thumb")}}`,
        ],
      },
    })
  })

  it("then publishes each counter style under its id, referring to another one by its id", async () => {
    const driver = new FakeThemeDriver()
    const counterStyles = {
      base: ["system", "cyclic", "symbols", '"*"'],
      thumbs: ["system", "extends base", "fallback", "base", "speak-as", "base", "suffix", '" base "'],
    }
    const ids = createCounterStyleIds(counterStyles)
    const base = ids.get("base")!
    const manager = new ThemeManager(
      "App",
      new FakeThemeProvider({ name: "", dimension: {}, tokens: {}, counterStyles }) as never,
      () => driver,
    )

    await manager.apply()

    expect(driver.theme?.counterStyles).toEqual({
      [base]: ["system", "cyclic", "symbols", '"*"'],
      [ids.get("thumbs")!]: ["system", `extends ${base}`, "fallback", base, "speak-as", base, "suffix", '" base "'],
    })
  })

  it("then applies only the newest theme when an older one finishes loading later", async () => {
    const driver = new FakeThemeDriver()
    const themes = new DeferredThemeProvider()
    const manager = new ThemeManager("App", themes as never, () => driver)
    const older = manager.apply()
    const newer = manager.apply()

    themes.pending[1](createTheme("#000000"))
    await newer
    themes.pending[0](createTheme("#ffffff"))
    await older

    expect(driver.theme?.variables).toEqual({ [createThemeVariableId("Palette.Blue.t60")]: "#000000" })
  })

  it("then publishes nothing for a theme that finishes loading after it is cleared", async () => {
    const driver = new FakeThemeDriver()
    const themes = new DeferredThemeProvider()
    const manager = new ThemeManager("App", themes as never, () => driver)
    const pending = manager.apply()

    manager.clear()
    themes.pending[0](createTheme("#000000"))
    await pending

    expect(driver.theme).toBeUndefined()
  })

  it("then applies again after it is cleared, so a restarted application publishes its theme", async () => {
    const driver = new FakeThemeDriver()
    const themes = new DeferredThemeProvider()
    const manager = new ThemeManager("App", themes as never, () => driver)

    manager.clear()

    const next = manager.apply()

    themes.pending[0](createTheme("#000000"))
    await next

    expect(driver.theme?.variables).toEqual({ [createThemeVariableId("Palette.Blue.t60")]: "#000000" })
  })

  it("then publishes an empty theme for a dimension without one, so nothing of the previous theme lingers", async () => {
    const driver = new FakeThemeDriver()
    const themes = new DeferredThemeProvider()
    const manager = new ThemeManager("App", themes as never, () => driver)
    const first = manager.apply()

    themes.pending[0](createTheme("#000000"))
    await first

    const second = manager.apply()

    themes.pending[1](undefined)
    await second

    expect(driver.theme).toEqual({ variables: {}, fontFaces: {}, counterStyles: {} })
  })
})
