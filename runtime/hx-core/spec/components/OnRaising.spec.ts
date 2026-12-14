import type { IComponentUsage } from "@heleonix/hx-language"
import type { Component } from "@heleonix/hx-core"
import {
  Step,
  TestApplication,
  templates,
  state,
  literal,
  property,
  step,
  createIf,
  use,
  setTemplate,
  createGate,
  settle,
} from "./statementFakes"
import { OnRaising } from "../../src/components/OnRaising"
import { StateManager } from "../../src/state/StateManager"
import { Binder } from "../../src/bindings/Binder"

function onRaising(event: string, children: IComponentUsage[], name?: string): IComponentUsage {
  const usage: IComponentUsage = { tag: "OnRaising", properties: [property("event", literal(event))], children }

  if (name !== undefined) {
    usage.name = name
  }

  return usage
}

describe("OnRaising", () => {
  let app: TestApplication

  beforeEach(() => {
    templates.clear()
    templates.set("button", { tag: "button", dimension: {}, type: "FakeElement" })
    templates.set("Step", { tag: "Step", dimension: {}, type: "Step" })
    Step.log = []
    Step.gate = undefined
    app = new TestApplication()
  })

  afterEach(() => {
    app.stop()
  })

  describe("given the template's own event", () => {
    beforeEach(() => {
      setTemplate("TestApplication", [onRaising("saved", [step("first", state("saved.id")), step("second")])])
    })

    it("then builds nothing until the event is raised", async () => {
      await app.start()
      await settle()

      expect(Step.log).toEqual([])
    })

    it("then builds its children one after another once raised, and destroys them after the last", async () => {
      await app.start()

      app.emit("saved", { id: 7 })
      await settle()

      expect(Step.log).toEqual(["first=7", 'second="second"', "first destroyed", "second destroyed"])
    })

    it("then builds them again on each raise, reading the payload raised", async () => {
      await app.start()

      app.emit("saved", { id: 1 })
      await settle()
      app.emit("saved", { id: 2 })
      await settle()

      expect(Step.log.filter((entry) => entry.startsWith("first="))).toEqual(["first=1", "first=2"])
    })

    it("then handles a raise repeating the last payload", async () => {
      const payload = { id: 1 }

      await app.start()

      app.emit("saved", payload)
      await settle()
      app.emit("saved", payload)
      await settle()

      expect(Step.log.filter((entry) => entry.startsWith("first="))).toEqual(["first=1", "first=1"])
    })

    it("then holds the payload while it handles the event, letting it go once nothing reads it", async () => {
      await app.start()

      app.emit("saved", { id: 7 })
      await settle()

      expect(Step.log.filter((entry) => entry.startsWith("first="))).toEqual(["first=7"])
      expect(app.read("saved")).toBeUndefined()
    })

    it("then does not handle anything when a dimension switch updates it", async () => {
      await app.start()
      await app.changeDimension({ culture: "uk-UA" })
      await settle()

      expect(Step.log).toEqual([])
    })
  })

  describe("given an event raised again while its children still run", () => {
    beforeEach(() => {
      setTemplate("TestApplication", [onRaising("saved", [step("first", state("saved.id"))])])
    })

    it("then handles it once they are done, each child reading the payload current then", async () => {
      const gate = createGate()

      Step.gate = gate.promise

      await app.start()

      app.emit("saved", { id: 1 })
      await settle()
      app.emit("saved", { id: 2 })
      await settle()
      gate.open()
      await settle()

      expect(Step.log).toEqual([
        "first waits",
        "first=2",
        "first destroyed",
        "first waits",
        "first=2",
        "first destroyed",
      ])
    })
  })

  describe("given statements inside an If", () => {
    beforeEach(() => {
      setTemplate("TestApplication", [
        onRaising("saved", [step("a"), createIf(state("saved.ok"), [step("b")]), step("c")]),
      ])
    })

    it("then runs them in their place in the order, while the condition holds", async () => {
      await app.start()

      app.emit("saved", { ok: true })
      await settle()
      app.emit("saved", { ok: false })
      await settle()

      expect(Step.log.filter((entry) => !entry.endsWith("destroyed"))).toEqual([
        'a="a"',
        'b="b"',
        'c="c"',
        'a="a"',
        'c="c"',
      ])
    })
  })

  describe("given the event of an element", () => {
    it("then handles each event the element raises, holding nothing at its path meanwhile", async () => {
      setTemplate("TestApplication", [
        onRaising("button:click", [step("x", state("button:click.x"))]),
        use("button", "button"),
      ])

      await app.start()

      expect(app.isInterested("button:click")).toBeFalse()

      app.emit("button:click", { x: 5 })
      await settle()

      expect(Step.log).toEqual(["x=5", "x destroyed"])
      expect(app.isInterested("button:click")).toBeFalse()
    })

    it("then has the application hear events of its name, planned before any is raised, and no other", async () => {
      setTemplate("TestApplication", [onRaising("button:click", [step("x")]), use("button", "button")])

      await app.start()

      const components = app.getRoot()!["context"].components

      expect(components.isHeard("click")).toBeTrue()
      expect(components.isHeard("mousemove")).toBeFalse()

      app.watch("button:mousemove")

      expect(components.isHeard("mousemove")).toBeTrue()
    })

    it("then is built only once an event it handles is raised", async () => {
      setTemplate("TestApplication", [use("button", "button"), onRaising("button:click", [step("x")])])

      await app.start()

      expect(app.getRoot()!.children.map((child) => child.usage.tag)).toEqual(["button"])

      app.emit("button:click", {})
      await settle()

      expect(Step.log).toEqual(['x="x"', "x destroyed"])
    })

    it("then raises a Raise inside it on each event, with the fields of that event", async () => {
      setTemplate("TestApplication", [
        use("button", "button"),
        onRaising("button:click", [
          { tag: "Raise", properties: [property("event", literal("pressed")), property("x", state("button:click.x"))] },
        ]),
      ])

      const pressed = app.record("pressed")

      await app.start()

      app.emit("button:click", { x: 1 })
      await settle()
      app.emit("button:click", { x: 2 })
      await settle()

      expect(pressed).toEqual([{ x: 1 }, { x: 2 }])
    })
  })

  describe("given inside an If", () => {
    beforeEach(() => {
      setTemplate("TestApplication", [
        use("button", "button"),
        createIf(state("isOn"), [onRaising("button:click", [step("x", state("button:click.x"))])]),
      ])
    })

    it("then lets go of the event once the condition stops holding", async () => {
      app.write("isOn", true)
      await app.start()

      app.emit("button:click", { x: 1 })
      await settle()

      app.write("isOn", false)
      await settle()

      app.emit("button:click", { x: 2 })
      await settle()

      expect(app.isInterested("button:click")).toBeFalse()
      expect(Step.log).toEqual(["x=1", "x destroyed"])
      expect(app.read("button:click")).toBeUndefined()
    })

    it("then destroys the children it is still building when it goes", async () => {
      const gate = createGate()

      Step.gate = gate.promise
      app.write("isOn", true)
      await app.start()

      app.emit("button:click", { x: 1 })
      await settle()

      app.write("isOn", false)
      await settle()
      gate.open()
      await settle()

      expect(Step.log).toEqual(["x waits", "x=1", "x destroyed"])
    })
  })

  describe("given the event of a control, raised in its template", () => {
    beforeEach(() => {
      setTemplate("Form", [
        createIf(state("isSaving"), [
          { tag: "Raise", properties: [property("event", literal("saved")), property("id", state("rowId"))] },
        ]),
      ])
      setTemplate("TestApplication", [
        use("Form", "form", [property("isSaving", state("isSaving")), property("rowId", state("rowId"))]),
        onRaising("form:saved", [step("saved", state("form:saved.id"))]),
      ])
    })

    it("then handles each raise", async () => {
      await app.start()

      app.write("rowId", 7)
      app.write("isSaving", true)
      await settle()

      expect(Step.log).toEqual(["saved=7", "saved destroyed"])
    })
  })

  describe("given a by-name override of it", () => {
    beforeEach(() => {
      setTemplate("Form", [onRaising("saved", [step("handled")], "handler")])
      setTemplate("TestApplication", [use("Form", "form", [], [{ target: "handler" }])])
    })

    it("then is replaced like any named control, handling nothing", async () => {
      await app.start()

      app.emit("form:saved", {})
      await settle()

      expect(Step.log).toEqual([])
    })
  })

  describe("given a literal event on an unnamed handler", () => {
    beforeEach(() => {
      setTemplate("TestApplication", [onRaising("saved", [step("first", state("saved.id"))])])
    })

    it("then reads it from its usage, keeping nothing of it in state", async () => {
      await app.start()

      app.emit("saved", { id: 3 })
      await settle()

      const awakened = (app["components"] as unknown as { awakened: Map<Component, Map<unknown, Component>> }).awakened
      const [handler] = awakened.get(app.getRoot()!)!.values()

      expect(Step.log).toContain("first=3")
      expect(app.read(`${handler.fqName.slice("TestApplication.".length)}:event`)).toBeUndefined()
    })
  })

  describe("given a literal event on a named handler", () => {
    beforeEach(() => {
      setTemplate("TestApplication", [onRaising("saved", [step("first", state("saved.id"))], "handler")])
    })

    it("then binds it into state once built, where anything can read it", async () => {
      await app.start()

      app.emit("saved", { id: 4 })
      await settle()

      expect(Step.log).toContain("first=4")
      expect(app.read("handler:event")).toBe("saved")
    })
  })

  for (const event of ["saved.id", "form:", "form.:saved", "1saved"]) {
    describe(`given '${event}', not an event path`, () => {
      beforeEach(() => {
        setTemplate("TestApplication", [onRaising(event, [step("x")])])
      })

      it("then fails to build", async () => {
        await expectAsync(app.start()).toBeRejectedWith(jasmine.objectContaining({ code: "HX_CORE_0207" }))
      })
    })
  }

  describe("given nothing it needs still to come", () => {
    it("then is built at once, listening before its build returns", () => {
      const state = new StateManager()
      const handler = new OnRaising({ state, binder: new Binder(state, {} as never) } as never)
      const built = handler.build(
        "App.0",
        { tag: "OnRaising", dimension: {} },
        onRaising("saved", []),
        undefined,
        { fqName: "App" } as never,
        undefined,
      )

      expect(built).toBeUndefined()
      expect(state.isInterested("App:saved")).toBeTrue()

      handler.destroy()

      expect(state.isInterested("App:saved")).toBeFalse()
    })
  })
})
