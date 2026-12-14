import { WebScheduler } from "../../src/WebScheduler"
import { WebGatePulses } from "../../src/styling/WebGatePulses"
import { WebGateRegistry } from "../../src/styling/WebGateRegistry"
import { WebClassChanges } from "../../src/styling/WebClassChanges"
import { WebStyleEffect } from "../../src/styling/WebStyleEffect"
import { FakeAnimation, FakeNode, FakeWebDocument, FrameLoop, createImmediateScheduler } from "../webDocumentFakes"

function createEffect(...roots: FakeNode[]): WebStyleEffect<FakeNode> {
  const document = new FakeWebDocument()
  const scheduler = createImmediateScheduler()

  return new WebStyleEffect(
    document,
    roots,
    scheduler,
    new WebGatePulses(document, scheduler, new WebGateRegistry()),
    new WebClassChanges(document, scheduler),
  )
}

const GATE = "g1"

const ATTRIBUTE = "data-hx-g1"

// One root behind a gate whose rule plays `hx-pop` and declares `border-color`,
// on frames a test runs; `restyle()` makes another effect on the same root, as a
// style re-applied does.
function createPulseSubject(): {
  root: FakeNode
  document: FakeWebDocument
  loop: FrameLoop
  effect: WebStyleEffect<FakeNode>
  restyle: () => WebStyleEffect<FakeNode>
  settle: () => Promise<void>
} {
  const root = new FakeNode("div")
  const document = new FakeWebDocument()
  const loop = new FrameLoop()
  const scheduler = new WebScheduler(loop)
  const gates = new WebGateRegistry()
  const pulses = new WebGatePulses(document, scheduler, gates)
  const classes = new WebClassChanges(document, scheduler)

  gates.add({
    id: "hx-rule",
    conditions: [{ gate: "g1" }],
    declarations: ["animation", "hx-pop 200ms ease", "border-color", "red"],
  })

  return {
    root,
    document,
    loop,
    effect: new WebStyleEffect(document, [root], scheduler, pulses, classes),
    restyle: () => new WebStyleEffect(document, [root], scheduler, pulses, classes),
    settle: () => new Promise((resolve) => setTimeout(resolve, 0)),
  }
}

describe("WebStyleEffect", () => {
  it("then sets/removes a variable under the custom property its id names on every root", () => {
    const a = new FakeNode("div")
    const b = new FakeNode("div")
    const effect = createEffect(a, b)

    effect.setVariable({ id: "hx-p", text: false }, "5px")
    expect(a.styles.get("--hx-p")).toBe("5px")
    expect(b.styles.get("--hx-p")).toBe("5px")

    effect.removeVariable({ id: "hx-p", text: false })
    expect(a.styles.has("--hx-p")).toBeFalse()
  })

  it("then adds and removes a rule's class on every root", () => {
    const root = new FakeNode("div")
    const effect = createEffect(root)

    effect.addClass("hx-abc")
    expect(root.classes.has("hx-abc")).toBeTrue()

    effect.removeClass("hx-abc")
    expect(root.classes.has("hx-abc")).toBeFalse()
  })

  it("then opens and closes a gate (for @hx-if) as an attribute on every root", () => {
    const root = new FakeNode("div")
    const effect = createEffect(root)

    effect.setGate("is-saving", true)
    expect(root.attributes.get("data-hx-is-saving")).toBe("")

    effect.setGate("is-saving", false)
    expect(root.attributes.has("data-hx-is-saving")).toBeFalse()
  })

  it("then writes nothing for a component without roots of its own", () => {
    const effect = createEffect()

    expect(() => effect.addClass("hx-abc")).not.toThrow()
  })

  describe("pulseGate", () => {
    it("then sets the attribute in the next frame and drops it a frame later when its rules start no animation", () => {
      const { root, loop, effect } = createPulseSubject()

      effect.pulseGate(GATE)
      expect(root.attributes.has(ATTRIBUTE)).toBeFalse()

      loop.runFrame()
      expect(root.attributes.get(ATTRIBUTE)).toBe("")

      loop.runFrame()
      expect(root.attributes.has(ATTRIBUTE)).toBeFalse()
    })

    it("then makes one pulse of those asked for within a frame, reading the animations once", () => {
      const { root, document, loop, effect } = createPulseSubject()

      effect.pulseGate(GATE)
      effect.pulseGate(GATE)
      effect.pulseGate(GATE)
      loop.runFrame()

      expect(root.attributes.has(ATTRIBUTE)).toBeTrue()
      expect(document.animationReads).toBe(1)
    })

    it("then reads the animations in the same frame, after the frame's writes", () => {
      const { root, document, loop, effect } = createPulseSubject()
      let isSetWhenRead = false

      document.readAnimations = (node) => {
        isSetWhenRead = node.attributes.has(ATTRIBUTE) && node.classes.has("hx-later")

        return []
      }

      effect.pulseGate(GATE)
      effect.addClass("hx-later")
      loop.runFrame()

      expect(isSetWhenRead).toBeTrue()
      expect(root.attributes.has(ATTRIBUTE)).toBeTrue()
    })

    it("then holds the attribute until the gate's own animations end, whatever else runs on the root", async () => {
      const { root, document, loop, effect, settle } = createPulseSubject()
      const pop = new FakeAnimation("hx-pop")
      const border = new FakeAnimation(undefined, "border-top-color")

      document.animations.set(root, [pop, border, new FakeAnimation("hx-spin"), new FakeAnimation(undefined, "color")])
      effect.pulseGate(GATE)
      loop.runFrame()

      pop.end()
      await settle()
      loop.runFrame()
      expect(root.attributes.has(ATTRIBUTE)).toBeTrue()

      border.end()
      await settle()
      expect(root.attributes.has(ATTRIBUTE)).toBeTrue()

      loop.runFrame()
      expect(root.attributes.has(ATTRIBUTE)).toBeFalse()
    })

    it("then restarts the gate's animations for a pulse asked for while they play", async () => {
      const { root, document, loop, effect, settle } = createPulseSubject()
      const pop = new FakeAnimation("hx-pop")

      document.animations.set(root, [pop])
      effect.pulseGate(GATE)
      loop.runFrame()
      expect(pop.restarts).toBe(0)

      effect.pulseGate(GATE)
      loop.runFrame()
      expect(pop.restarts).toBe(1)

      pop.end()
      await settle()
      loop.runFrame()
      expect(root.attributes.has(ATTRIBUTE)).toBeFalse()
    })

    it("then restarts animations that ended when a pulse comes before the attribute drops", async () => {
      const { root, document, loop, effect, settle } = createPulseSubject()
      const pop = new FakeAnimation("hx-pop")

      document.animations.set(root, [pop])
      effect.pulseGate(GATE)
      loop.runFrame()

      pop.end()
      await settle()
      document.animations.set(root, [])
      effect.pulseGate(GATE)
      loop.runFrame()

      expect(root.attributes.has(ATTRIBUTE)).toBeTrue()
      expect(pop.restarts).toBe(1)
    })

    it("then goes on with a pulse asked for before the style is re-applied", async () => {
      const { root, document, loop, effect, restyle, settle } = createPulseSubject()
      const pop = new FakeAnimation("hx-pop")

      document.animations.set(root, [pop])
      effect.pulseGate(GATE)
      restyle()
      loop.runFrame()
      expect(root.attributes.has(ATTRIBUTE)).toBeTrue()

      restyle().pulseGate(GATE)
      loop.runFrame()
      expect(pop.restarts).toBe(1)

      pop.end()
      await settle()
      loop.runFrame()
      expect(root.attributes.has(ATTRIBUTE)).toBeFalse()
    })

    it("then pulses each root of an effect for as long as its own animations run", async () => {
      const document = new FakeWebDocument()
      const loop = new FrameLoop()
      const scheduler = new WebScheduler(loop)
      const gates = new WebGateRegistry()
      const [first, second] = [new FakeNode("li"), new FakeNode("li")]
      const pop = new FakeAnimation("hx-pop")

      gates.add({ id: "hx-rule", conditions: [{ gate: "g1" }], declarations: ["animation", "hx-pop 1s"] })
      document.animations.set(first, [pop])
      new WebStyleEffect(
        document,
        [first, second],
        scheduler,
        new WebGatePulses(document, scheduler, gates),
        new WebClassChanges(document, scheduler),
      ).pulseGate(GATE)
      loop.runFrame()
      loop.runFrame()

      expect(first.attributes.has(ATTRIBUTE)).toBeTrue()
      expect(second.attributes.has(ATTRIBUTE)).toBeFalse()

      pop.end()
      await new Promise((resolve) => setTimeout(resolve, 0))
      loop.runFrame()
      expect(first.attributes.has(ATTRIBUTE)).toBeFalse()
    })
  })
})
