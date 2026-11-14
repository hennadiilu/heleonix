import { WebThemeDriver } from "@heleonix/hx-platform-web"
import type { RootElement, StyleSheetElement } from "@heleonix/hx-platform-web"
import type { IScheduler, ITheme } from "@heleonix/hx-core"

const createTheme = (variables: ITheme["variables"]): ITheme => ({ variables, fontFaces: {}, counterStyles: {} })

const immediate: IScheduler = {
  scheduleCompute: (job) => void job(),
  scheduleCommit: (job) => void job(),
  hold: () => ({ dispose: () => {} }),
}

function createDriver(scheduler: IScheduler = immediate): {
  driver: WebThemeDriver
  published: Map<string, string>
  sheets: StyleSheetElement[]
} {
  const published = new Map<string, string>()
  const sheets: StyleSheetElement[] = []
  const rootElement = {
    publishVariable: (property: string, value: string): void => void published.set(property, value),
    unpublishVariable: (property: string): void => void published.delete(property),
    createSheet: (): StyleSheetElement => {
      const sheet = { textContent: null }

      sheets.push(sheet)

      return sheet
    },
  }

  return { driver: new WebThemeDriver(rootElement as unknown as RootElement, scheduler), published, sheets }
}

describe("WebThemeDriver", () => {
  it("then publishes in the commit phase, so a theme lands with the rest of its frame", () => {
    const commits: (() => unknown)[] = []
    const { driver, published, sheets } = createDriver({
      ...immediate,
      scheduleCommit: (job) => void commits.push(job),
    })

    driver.apply(createTheme({ "hx-blue": "#0f62fe" }))

    expect(published.size).toBe(0)
    expect(sheets.length).toBe(0)

    for (const job of commits) {
      job()
    }

    expect([...published]).toEqual([["--hx-blue", "#0f62fe"]])
  })

  it("then publishes each variable under the custom property its id names", () => {
    const { driver, published } = createDriver()

    driver.apply(createTheme({ "hx-blue": "#0f62fe" }))

    expect([...published]).toEqual([["--hx-blue", "#0f62fe"]])
  })

  it("then publishes an alias as a var() chain to the variable it refers to", () => {
    const { driver, published } = createDriver()

    driver.apply(createTheme({ "hx-primary": "{hx-blue}", "hx-surface": "light-dark({hx-n0}, {hx-n100})" }))

    expect(published.get("--hx-primary")).toBe("var(--hx-blue)")
    expect(published.get("--hx-surface")).toBe("light-dark(var(--hx-n0), var(--hx-n100))")
  })

  it("then publishes a plain value unchanged", () => {
    const { driver, published } = createDriver()

    driver.apply(createTheme({ "hx-body": "'Inter', sans-serif" }))

    expect(published.get("--hx-body")).toBe("'Inter', sans-serif")
  })

  it("then unpublishes a variable the next theme lacks, so a dimension switch leaves nothing of the old theme behind", () => {
    const { driver, published } = createDriver()

    driver.apply(createTheme({ "hx-primary": "#0f62fe", "hx-accent": "#ff00aa" }))
    driver.apply(createTheme({ "hx-primary": "#000000" }))

    expect([...published]).toEqual([["--hx-primary", "#000000"]])
  })

  it("then writes the theme's at-rules into one sheet, so the next theme's replace them", () => {
    const { driver, sheets } = createDriver()

    driver.apply({ ...createTheme({}), counterStyles: { thumbs: { system: "cyclic" } } })

    expect(sheets[0].textContent).toBe("@counter-style thumbs { system: cyclic; }")

    driver.apply(createTheme({}))

    expect(sheets.length).toBe(1)
    expect(sheets[0].textContent).toBe("")
  })
})
