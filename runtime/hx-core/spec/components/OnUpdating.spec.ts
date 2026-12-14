import type { IComponentUsage } from "@heleonix/hx-language"
import {
  Step,
  TestApplication,
  createGate,
  createIf,
  literal,
  property,
  setTemplate,
  settle,
  state,
  step,
  templates,
  use,
} from "./statementFakes"

function onUpdating(path: string, children: IComponentUsage[]): IComponentUsage {
  return { tag: "OnUpdating", properties: [property("property", literal(path))], children }
}

function update(path: string, value: ReturnType<typeof literal>): IComponentUsage {
  return { tag: "Update", properties: [property("property", literal(path)), property("value", value)] }
}

describe("OnUpdating", () => {
  let app: TestApplication

  beforeEach(() => {
    templates.clear()
    templates.set("Step", { tag: "Step", dimension: {}, type: "Step" })
    Step.log = []
    Step.gate = undefined
    app = new TestApplication()
  })

  afterEach(() => {
    app.stop()
  })

  describe("given a property of the template", () => {
    beforeEach(() => {
      setTemplate("TestApplication", [onUpdating("draft", [step("seen", state("draft")), step("next")])])
    })

    it("then builds nothing for the value it starts with", async () => {
      app.write("draft", "a")

      await app.start()
      await settle()

      expect(Step.log).toEqual([])
    })

    it("then builds its children one after another on a change, reading the new value, and destroys them", async () => {
      await app.start()

      app.write("draft", "b")
      await settle()

      expect(Step.log).toEqual(['seen="b"', 'next="next"', "seen destroyed", "next destroyed"])
    })

    it("then handles the changes made in one go once, with the latest value", async () => {
      await app.start()

      app.write("draft", "b")
      app.write("draft", "c")
      await settle()

      expect(Step.log.filter((entry) => entry.startsWith("seen="))).toEqual(['seen="c"'])
    })

    it("then handles the changes made while its children run once more when they are done", async () => {
      const gate = createGate()

      Step.gate = gate.promise
      await app.start()

      app.write("draft", "b")
      await settle()
      app.write("draft", "c")
      app.write("draft", "d")
      await settle()
      gate.open()
      await settle()

      expect(Step.log.filter((entry) => entry.startsWith("seen="))).toEqual(['seen="d"', 'seen="d"'])
    })

    it("then handles nothing when a dimension switch updates it", async () => {
      await app.start()
      await app.changeDimension({ culture: "uk-UA" })
      await settle()

      expect(Step.log).toEqual([])
    })
  })

  describe("given an object", () => {
    it("then handles a change of anything inside it", async () => {
      setTemplate("TestApplication", [onUpdating("user", [step("name", state("user.name"))])])
      app.write("user", { name: "Ann" })

      await app.start()
      app.write("user.name", "Bob")
      await settle()

      expect(Step.log).toEqual(['name="Bob"', "name destroyed"])
    })

    it("then handles a path inside it changed by a write of the whole object", async () => {
      setTemplate("TestApplication", [onUpdating("user.name", [step("name", state("user.name"))])])
      app.write("user", { name: "Ann" })

      await app.start()
      app.write("user", { name: "Bob" })
      await settle()

      expect(Step.log).toEqual(['name="Bob"', "name destroyed"])
    })
  })

  describe("given the property of a control", () => {
    beforeEach(() => {
      setTemplate("Card", [])
      setTemplate("TestApplication", [
        use("Card", "card", [property("title", state("heading"))]),
        onUpdating("card:title", [step("title", state("card:title"))]),
      ])
    })

    it("then handles its changes, whoever writes them", async () => {
      await app.start()

      app.write("heading", "Hi")
      await settle()

      expect(Step.log).toEqual(['title="Hi"', "title destroyed"])
    })
  })

  describe("given an Update among its statements", () => {
    beforeEach(() => {
      setTemplate("TestApplication", [onUpdating("draft", [update("isDirty", literal(true))])])
    })

    it("then writes on each change", async () => {
      await app.start()

      app.write("draft", "b")
      await settle()

      expect(app.read("isDirty")).toBeTrue()
    })
  })

  describe("given inside an If", () => {
    beforeEach(() => {
      setTemplate("TestApplication", [createIf(state("isOn"), [onUpdating("draft", [step("seen", state("draft"))])])])
    })

    it("then lets go of the property once the condition stops holding", async () => {
      app.write("isOn", true)
      await app.start()

      expect(app.isInterested("draft")).toBeTrue()

      app.write("isOn", false)
      await settle()
      app.write("draft", "b")
      await settle()

      expect(Step.log).toEqual([])
      expect(app.isInterested("draft")).toBeFalse()
    })
  })

  for (const path of ["form:", "user..name", "1draft", ""]) {
    describe(`given '${path}', not a property path`, () => {
      beforeEach(() => {
        setTemplate("TestApplication", [onUpdating(path, [step("x")])])
      })

      it("then fails to build", async () => {
        await expectAsync(app.start()).toBeRejectedWith(jasmine.objectContaining({ code: "HX_CORE_0208" }))
      })
    })
  }
})
