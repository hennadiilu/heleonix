import type { IBindingExpression, IComponentUsage } from "@heleonix/hx-language"
import { TestApplication, createIf, literal, property, setTemplate, settle, templates, use } from "./statementFakes"

function update(path: string, value: IBindingExpression, name?: string): IComponentUsage {
  const usage: IComponentUsage = {
    tag: "Update",
    properties: [property("property", literal(path)), property("value", value)],
  }

  if (name !== undefined) {
    usage.name = name
  }

  return usage
}

function state(path: string): IBindingExpression {
  return { type: "state", value: path }
}

describe("Update", () => {
  let app: TestApplication

  beforeEach(() => {
    templates.clear()
    app = new TestApplication()
  })

  afterEach(() => {
    app.stop()
  })

  describe("given directly in a template", () => {
    it("then writes its value into the property once it is built", async () => {
      setTemplate("TestApplication", [update("count", literal(3))])

      await app.start()

      expect(app.read("count")).toBe(3)
    })

    it("then writes the value of any binding source, as it is when built", async () => {
      setTemplate("TestApplication", [update("copy", state("source"))])
      app.write("source", "first")

      await app.start()
      app.write("source", "second")
      await settle()

      expect(app.read("copy")).toBe("first")
    })

    it("then writes a path inside the property", async () => {
      setTemplate("TestApplication", [update("user.name", literal("Ann"))])
      app.write("user", { id: 1 })

      await app.start()

      expect(app.read("user")).toEqual({ id: 1, name: "Ann" })
    })

    it("then clears the property when its value resolves to nothing", async () => {
      setTemplate("TestApplication", [update("draft", state("missing"))])
      app.write("draft", "text")

      await app.start()

      expect(app.read("draft")).toBeUndefined()
    })

    it("then does not write again when a dimension switch updates it", async () => {
      setTemplate("TestApplication", [update("count", literal(1))])

      await app.start()
      app.write("count", 5)
      await app.changeDimension({ culture: "uk-UA" })
      await settle()

      expect(app.read("count")).toBe(5)
    })
  })

  describe("given the property of a control", () => {
    beforeEach(() => {
      setTemplate("Card", [])
      setTemplate("TestApplication", [
        use("Card", "card", [property("title", state("heading"))]),
        update("card:title", literal("Hi")),
      ])
    })

    it("then writes it through the binding its usage made, like any two-way write", async () => {
      await app.start()

      expect(app.read("card:title")).toBe("Hi")
      expect(app.read("heading")).toBe("Hi")
    })
  })

  describe("given inside an If", () => {
    beforeEach(() => {
      setTemplate("TestApplication", [createIf(state("isOn"), [update("count", state("next"))])])
    })

    it("then writes each time the condition starts to hold", async () => {
      app.write("next", 1)
      app.write("isOn", true)
      await app.start()

      expect(app.read("count")).toBe(1)

      app.write("isOn", false)
      await settle()
      app.write("next", 2)

      expect(app.read("count")).toBe(1)

      app.write("isOn", true)
      await settle()

      expect(app.read("count")).toBe(2)
    })
  })

  describe("given inside a handler", () => {
    beforeEach(() => {
      setTemplate("TestApplication", [
        {
          tag: "OnRaising",
          properties: [property("event", literal("saved"))],
          children: [update("lastId", state("saved.id"))],
        },
      ])
    })

    it("then writes on each handled event", async () => {
      await app.start()

      app.emit("saved", { id: 7 })
      await settle()

      expect(app.read("lastId")).toBe(7)

      app.emit("saved", { id: 8 })
      await settle()

      expect(app.read("lastId")).toBe(8)
    })
  })

  describe("given a by-name override of it", () => {
    beforeEach(() => {
      setTemplate("Form", [update("count", literal(1), "counter")])
      setTemplate("TestApplication", [use("Form", "form", [], [{ target: "counter" }])])
    })

    it("then is silenced like any named control, writing nothing", async () => {
      await app.start()

      expect(app.read("form:count")).toBeUndefined()
    })
  })

  for (const path of ["form:", "user..name", "1count", "card:title:x", ""]) {
    describe(`given '${path}', not a property path`, () => {
      beforeEach(() => {
        setTemplate("TestApplication", [update(path, literal(1))])
      })

      it("then fails to build", async () => {
        await expectAsync(app.start()).toBeRejectedWith(jasmine.objectContaining({ code: "HX_CORE_0208" }))
      })
    })
  }
})
