import type { Component } from "@heleonix/hx-core"
import { WebScheduler } from "../../src/WebScheduler"
import { WebStyleDriver } from "../../src/styling/WebStyleDriver"
import { WebStyleSheet } from "../../src/styling/WebStyleSheet"
import {
  FakeAnimation,
  FakeNode,
  FakeSheet,
  FakeWebDocument,
  FrameLoop,
  createImmediateScheduler,
} from "../webDocumentFakes"

function createComponent(fqName: string): Component {
  return { fqName } as unknown as Component
}

function createDriver(
  roots: ReadonlyMap<Component, FakeNode> = new Map(),
  scheduler: WebScheduler = createImmediateScheduler(),
  document = new FakeWebDocument(),
): {
  driver: WebStyleDriver<FakeNode>
  sheet: FakeSheet
} {
  const sheet = new FakeSheet()
  const findRoots = (target: Component): FakeNode[] => {
    const root = roots.get(target)

    return root ? [root] : []
  }

  return {
    driver: new WebStyleDriver(new WebStyleSheet(sheet), document, findRoots, scheduler),
    sheet,
  }
}

describe("WebStyleDriver", () => {
  it("then inserts each rule under its id: {id} -> var(), pseudo condition -> :hover, {id}px -> calc(var())", () => {
    const { driver, sheet } = createDriver()

    driver.insertRule({ id: "hx-a", conditions: [], declarations: ["color", "{hx-bg}"] })
    driver.insertRule({ id: "hx-b", conditions: [{ pseudo: "Hover" }], declarations: ["padding", "{hx-p}px"] })

    expect(sheet.rules).toEqual([".hx-a { color: var(--hx-bg); }", ".hx-b:hover { padding: calc(var(--hx-p) * 1px); }"])
  })

  it("then writes classes and variables through the effect onto the component's own roots only", () => {
    const a = createComponent("A")
    const b = createComponent("B")
    const rootA = new FakeNode("div")
    const rootB = new FakeNode("div")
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
    expect(rootA.styles.get("--hx-p")).toBe("5")
    expect(rootB.classes.size).toBe(0)
    expect(rootB.styles.size).toBe(0)
  })

  it("then removes classes, variables and the sheet rule on teardown", () => {
    const b = createComponent("B")
    const root = new FakeNode("div")
    const { driver, sheet } = createDriver(new Map([[b, root]]))
    const effect = driver.createEffect(b)
    const variable = { id: "hx-p", text: false }

    driver.insertRule({ id: "hx-a", conditions: [], declarations: ["width", "{hx-p}px"] })
    effect.addClass("hx-a")
    effect.setVariable(variable, "1")

    effect.removeClass("hx-a")
    effect.removeVariable(variable)
    driver.remove("hx-a")

    expect(root.classes.size).toBe(0)
    expect(root.styles.has("--hx-p")).toBeFalse()
    expect(sheet.rules).toEqual([])
  })

  it("then writes the sheet in the commit phase, in order with class changes, so a rule re-inserted before the flush survives it", () => {
    const loop = new FrameLoop()
    const { driver, sheet } = createDriver(new Map(), new WebScheduler(loop))

    driver.insertRule({ id: "hx-a", conditions: [], declarations: ["color", "red"] })
    driver.remove("hx-a")
    driver.insertRule({ id: "hx-a", conditions: [], declarations: ["color", "red"] })

    expect(sheet.rules).toEqual([])

    loop.runFrame()

    expect(sheet.rules).toEqual([".hx-a { color: red; }"])
  })

  it("then writes the rules a commit appends together, and the classes a root gains in a commit at once", () => {
    const a = createComponent("A")
    const root = new FakeNode("div")
    const loop = new FrameLoop()
    const { driver, sheet } = createDriver(new Map([[a, root]]), new WebScheduler(loop))
    const effect = driver.createEffect(a)
    const other = driver.createEffect(a)

    driver.insertRule({ id: "hx-a", conditions: [], declarations: ["color", "red"] })
    effect.addClass("hx-a")
    driver.insertRule({ id: "hx-b", conditions: [], declarations: ["color", "blue"] })
    other.addClass("hx-b")
    effect.addClass("hx-c")
    effect.removeClass("hx-c")

    loop.runFrame()

    expect(sheet.rules).toEqual([".hx-a { color: red; }", ".hx-b { color: blue; }"])
    expect(sheet.writes).toEqual([2])
    expect([...root.classes]).toEqual(["hx-a", "hx-b"])
    expect(root.classWrites).toBe(1)
  })

  it("then keeps the last change a commit makes to a class of a root, whichever effect makes it", () => {
    const a = createComponent("A")
    const root = new FakeNode("div")
    const loop = new FrameLoop()
    const { driver } = createDriver(new Map([[a, root]]), new WebScheduler(loop))
    const effect = driver.createEffect(a)
    const restyled = driver.createEffect(a)

    effect.addClass("hx-a")
    loop.runFrame()

    effect.removeClass("hx-a")
    restyled.addClass("hx-a")
    loop.runFrame()

    expect([...root.classes]).toEqual(["hx-a"])
  })

  describe("a pulse of an effect it creates", () => {
    function createSubject(): {
      root: FakeNode
      loop: FrameLoop
      driver: WebStyleDriver<FakeNode>
      pulse: () => void
    } {
      const component = createComponent("A")
      const root = new FakeNode("div")
      const document = new FakeWebDocument()
      const loop = new FrameLoop()
      const { driver } = createDriver(new Map([[component, root]]), new WebScheduler(loop), document)

      document.animations.set(root, [new FakeAnimation("hx-pop")])

      return { root, loop, driver, pulse: () => driver.createEffect(component).pulseGate("g1") }
    }

    it("then waits for the animations of the rules inserted behind the gate", () => {
      const { root, loop, driver, pulse } = createSubject()

      driver.insertRule({ id: "hx-a", conditions: [{ gate: "g1" }], declarations: ["animation", "hx-pop 1s"] })
      pulse()
      loop.runFrame()
      loop.runFrame()

      expect(root.attributes.has("data-hx-g1")).toBeTrue()
    })

    it("then no longer waits for them once their rule is removed", () => {
      const { root, loop, driver, pulse } = createSubject()

      driver.insertRule({ id: "hx-a", conditions: [{ gate: "g1" }], declarations: ["animation", "hx-pop 1s"] })
      driver.remove("hx-a")
      pulse()
      loop.runFrame()
      loop.runFrame()

      expect(root.attributes.has("data-hx-g1")).toBeFalse()
    })
  })

  it("then inserts a keyframe under its id and removes it the same way", () => {
    const { driver, sheet } = createDriver()

    driver.insertKeyframes("hx-k1", { "50%": ["transform", "scale(1.1)"] })
    expect(sheet.rules).toEqual(["@keyframes hx-k1 { 50% { transform: scale(1.1); } }"])

    driver.remove("hx-k1")
    expect(sheet.rules).toEqual([])
  })
})
