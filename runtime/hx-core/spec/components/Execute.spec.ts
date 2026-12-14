import { Action } from "@heleonix/hx-core"
import type { IBindingExpression, IComponentProperty, IComponentUsage } from "@heleonix/hx-language"
import {
  Step,
  TestApplication,
  createGate,
  literal,
  property,
  setTemplate,
  settle,
  state,
  step,
  templates,
} from "./statementFakes"

type Params = Record<string, unknown>

class ProbeAction extends Action<Params> {
  public static readonly hxName = "Probe"

  public static run: (params: Params, action: ProbeAction) => void | Promise<void> = () => {}

  public execute(params: Params): void | Promise<void> {
    return ProbeAction.run(params, this)
  }
}

function execute(action: IBindingExpression, ...parameters: IComponentProperty[]): IComponentUsage {
  return { tag: "Execute", properties: [property("action", action), ...parameters] }
}

function onRaising(event: string, children: IComponentUsage[]): IComponentUsage {
  return { tag: "OnRaising", properties: [property("event", literal(event))], children }
}

function createSignal(): { promise: Promise<void>; signal: () => void } {
  let signal = (): void => {}
  const promise = new Promise<void>((resolve) => (signal = resolve))

  return { promise, signal }
}

describe("Execute", () => {
  let app: TestApplication

  beforeEach(() => {
    templates.clear()
    templates.set("Step", { tag: "Step", dimension: {}, type: "Step" })
    Step.log = []
    Step.gate = undefined
    ProbeAction.run = () => {}
    app = new TestApplication([], [ProbeAction])
  })

  afterEach(() => {
    app.stop()
  })

  describe("given directly in a template", () => {
    it("then runs the action with its other properties as parameters, each read as bound now", async () => {
      const seen: unknown[] = []

      ProbeAction.run = (params) => void seen.push({ ...params })
      setTemplate("TestApplication", [
        execute(literal("Probe"), property("id", literal(7)), property("title", state("title"))),
      ])
      app.write("title", "Draft")

      await app.start()

      expect(seen).toEqual([{ id: 7, title: "Draft" }])
    })

    it("then writes back what the action assigns to a parameter bound to a state path", async () => {
      ProbeAction.run = (params) => {
        params.savedId = 42
      }
      setTemplate("TestApplication", [execute(literal("Probe"), property("savedId", state("savedId")))])

      await app.start()

      expect(app.read("savedId")).toBe(42)
    })

    it("then writes what the action assigned as soon as it waits, while it still runs", async () => {
      const gate = createGate()
      const reached = createSignal()

      ProbeAction.run = async (params) => {
        params.saving = true
        reached.signal()
        await gate.promise
        params.saving = false
      }
      setTemplate("TestApplication", [execute(literal("Probe"), property("saving", state("saving")))])

      const started = app.start()

      await reached.promise

      expect(app.read("saving")).toBeTrue()

      gate.open()
      await started

      expect(app.read("saving")).toBeFalse()
    })

    it("then writes inside an object and an array as new values, notifying whoever reads them", async () => {
      const user = { name: "a", tags: ["x"] }

      ProbeAction.run = (params) => {
        const target = params.user as typeof user

        target.name = "b"
        target.tags.push("y")
      }
      setTemplate("TestApplication", [execute(literal("Probe"), property("user", state("user")))])
      app.write("user", user)
      const names = app.watch("user.name")

      await app.start()

      expect(app.read("user")).toEqual({ name: "b", tags: ["x", "y"] })
      expect(user).toEqual({ name: "a", tags: ["x"] })
      expect(names).toEqual(["b"])
    })

    it("then reads a parameter as it is now, its own writes and those made elsewhere included", async () => {
      const gate = createGate()
      const reached = createSignal()
      const seen: unknown[] = []

      ProbeAction.run = async (params) => {
        params.count = 1
        seen.push(params.count)
        reached.signal()
        await gate.promise
        seen.push(params.count)
      }
      setTemplate("TestApplication", [execute(literal("Probe"), property("count", state("count")))])

      const started = app.start()

      await reached.promise
      app.write("count", 5)
      gate.open()
      await started

      expect(seen).toEqual([1, 5])
    })

    it("then fails when the action writes a parameter not bound to a state path", async () => {
      ProbeAction.run = (params) => {
        params.id = 8
      }
      setTemplate("TestApplication", [execute(literal("Probe"), property("id", literal(7)))])

      await expectAsync(app.start()).toBeRejectedWith(jasmine.objectContaining({ code: "HX_CORE_0701" }))
    })

    it("then serves every Execute naming an action with one instance of it", async () => {
      const instances: ProbeAction[] = []

      ProbeAction.run = (_params, action) => void instances.push(action)
      setTemplate("TestApplication", [execute(literal("Probe")), execute(literal("Probe"))])

      await app.start()

      expect(instances.length).toBe(2)
      expect(instances[0]).toBe(instances[1])
    })

    it("then fails on an action name that is not an identifier", async () => {
      setTemplate("TestApplication", [execute(literal("not an action"))])

      await expectAsync(app.start()).toBeRejectedWith(jasmine.objectContaining({ code: "HX_CORE_0209" }))
    })

    it("then fails on an action that was not provided", async () => {
      setTemplate("TestApplication", [execute(literal("Missing"))])

      await expectAsync(app.start()).toBeRejectedWith(jasmine.objectContaining({ code: "HX_CORE_0700" }))
    })

    it("then runs the action a bound property names", async () => {
      const seen: unknown[] = []

      ProbeAction.run = () => void seen.push("ran")
      setTemplate("TestApplication", [execute(state("actionName"))])
      app.write("actionName", "Probe")

      await app.start()

      expect(seen).toEqual(["ran"])
    })
  })

  describe("given in a handler", () => {
    it("then waits for the action before the statements after it are built", async () => {
      const gate = createGate()

      ProbeAction.run = async (params) => {
        await gate.promise
        params.loaded = "rows"
      }
      setTemplate("TestApplication", [
        onRaising("go", [
          execute(literal("Probe"), property("loaded", state("loaded"))),
          step("after", state("loaded")),
        ]),
      ])

      await app.start()
      app.emit("go", {})
      await settle()

      expect(Step.log).toEqual([])

      gate.open()
      await settle()

      expect(Step.log).toEqual([`after="rows"`, "after destroyed"])
    })

    it("then drops what the action writes once the application stops, reading the values it last saw", async () => {
      const gate = createGate()
      const reached = createSignal()
      const seen: unknown[] = []

      ProbeAction.run = async (params) => {
        params.result = 1
        reached.signal()
        await gate.promise

        try {
          params.result = 2
          seen.push(params.result)
        } catch (e) {
          seen.push(e)
        }
      }
      setTemplate("TestApplication", [
        onRaising("go", [execute(literal("Probe"), property("result", state("result")))]),
      ])

      await app.start()
      app.watch("result")
      app.emit("go", {})
      await reached.promise
      app.stop()
      gate.open()
      await settle()

      expect(seen).toEqual([1])
      expect(app.read("result")).toBeUndefined()
    })
  })
})
