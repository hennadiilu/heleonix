import type { Component, IScheduler } from "@heleonix/hx-core"
import { WebStyleDriver, DomStyleSheet } from "@heleonix/hx-platform-web"

const immediate: IScheduler = {
  scheduleCompute: (job) => void job(),
  scheduleCommit: (job) => void job(),
  hold: () => ({ dispose: () => {} }),
}

class FakeStyle {
  public readonly props = new Map<string, string>()
  public setProperty(name: string, value: string): void {
    this.props.set(name, value)
  }
  public removeProperty(name: string): void {
    this.props.delete(name)
  }
}

class FakeElement {
  public readonly style = new FakeStyle()
  public readonly classes = new Set<string>()
  public readonly classList = {
    add: (name: string): void => void this.classes.add(name),
    remove: (name: string): void => void this.classes.delete(name),
  }
  public setAttribute(): void {}
  public removeAttribute(): void {}
}

function createComponent(fqName: string): Component {
  return { fqName } as unknown as Component
}

function createDriver(roots: ReadonlyMap<Component, FakeElement> = new Map()): {
  driver: WebStyleDriver
  sheet: { textContent: string | null }
} {
  const sheet = { textContent: null as string | null }
  const findRoots = (target: Component): HTMLElement[] => {
    const root = roots.get(target)

    return (root ? [root] : []) as unknown as HTMLElement[]
  }

  return { driver: new WebStyleDriver(new DomStyleSheet(sheet), findRoots, immediate), sheet }
}

describe("WebStyleDriver", () => {
  it("then inserts each rule under its id: {id} -> var(), pseudo condition -> :hover, {id}px -> calc(var())", () => {
    const { driver, sheet } = createDriver()

    driver.insertRule({ id: "hx-a", conditions: [], declarations: { color: "{hx-bg}" } })
    driver.insertRule({ id: "hx-b", conditions: [{ pseudo: "Hover" }], declarations: { padding: "{hx-p}px" } })

    expect(sheet.textContent).toBe(
      ".hx-a { color: var(--hx-bg); }\n" + ".hx-b:hover { padding: calc(var(--hx-p) * 1px); }",
    )
  })

  it("then writes classes and variables through the effect onto the component's own roots only", () => {
    const a = createComponent("A")
    const b = createComponent("B")
    const rootA = new FakeElement()
    const rootB = new FakeElement()
    const { driver } = createDriver(
      new Map([
        [a, rootA],
        [b, rootB],
      ]),
    )
    const effect = driver.createEffect(a)

    effect.addClass("hx-a")
    effect.addClass("hx-b")
    effect.setVariable({ id: "hx-p", text: false }, "5")

    expect([...rootA.classes]).toEqual(["hx-a", "hx-b"])
    expect(rootA.style.props.get("--hx-p")).toBe("5")
    expect(rootB.classes.size).toBe(0)
    expect(rootB.style.props.size).toBe(0)
  })

  it("then removes classes, variables and the sheet rule on teardown", () => {
    const b = createComponent("B")
    const root = new FakeElement()
    const { driver, sheet } = createDriver(new Map([[b, root]]))
    const effect = driver.createEffect(b)
    const variable = { id: "hx-p", text: false }

    driver.insertRule({ id: "hx-a", conditions: [], declarations: { width: "{hx-p}px" } })
    effect.addClass("hx-a")
    effect.setVariable(variable, "1")

    effect.removeClass("hx-a")
    effect.removeVariable(variable)
    driver.remove("hx-a")

    expect(root.classes.size).toBe(0)
    expect(root.style.props.has("--hx-p")).toBeFalse()
    expect(sheet.textContent).toBe("")
  })

  it("then writes the sheet in the commit phase, in order with class changes, so a rule re-inserted before the flush survives it", () => {
    const commits: (() => unknown)[] = []
    const sheet = { textContent: null as string | null }
    const driver = new WebStyleDriver(new DomStyleSheet(sheet), () => [], {
      ...immediate,
      scheduleCommit: (job) => void commits.push(job),
    })

    driver.insertRule({ id: "hx-a", conditions: [], declarations: { color: "red" } })
    driver.remove("hx-a")
    driver.insertRule({ id: "hx-a", conditions: [], declarations: { color: "red" } })

    expect(sheet.textContent).toBeNull()

    for (const job of commits) {
      job()
    }

    expect(sheet.textContent).toBe(".hx-a { color: red; }")
  })

  it("then inserts a keyframe under its id and removes it the same way", () => {
    const { driver, sheet } = createDriver()

    driver.insertKeyframes("hx-k1", { "50%": { transform: "scale(1.1)" } })
    expect(sheet.textContent).toBe("@keyframes hx-k1 { 50% { transform: scale(1.1); } }")

    driver.remove("hx-k1")
    expect(sheet.textContent).toBe("")
  })
})
