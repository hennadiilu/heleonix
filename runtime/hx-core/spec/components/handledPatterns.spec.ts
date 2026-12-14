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
  settle,
} from "./statementFakes"
import type { ControlFollowers } from "../../src/components/ControlFollowers"

function handler(tag: string, attribute: string, path: string, children: IComponentUsage[], name?: string) {
  const usage: IComponentUsage = { tag, properties: [property(attribute, literal(path))], children }

  if (name !== undefined) {
    usage.name = name
  }

  return usage
}

const onRaising = (event: string, children: IComponentUsage[], name?: string): IComponentUsage =>
  handler("OnRaising", "event", event, children, name)

const onUpdating = (path: string, children: IComponentUsage[], name?: string): IComponentUsage =>
  handler("OnUpdating", "property", path, children, name)

const element = (tag: string, name?: string): IComponentUsage => (name === undefined ? { tag } : { tag, name })

function collect(root: Component | undefined, test: (component: Component) => boolean): Component[] {
  const found: Component[] = []
  const visit = (component: Component): void => {
    for (const child of component.children) {
      if (test(child)) {
        found.push(child)
      }

      visit(child)
    }
  }

  if (root) {
    visit(root)
  }

  return found
}

function readFollowers(app: TestApplication): ControlFollowers {
  return (app["components"] as unknown as { followers: ControlFollowers }).followers
}

function readAwakened(app: TestApplication): Map<Component, unknown> {
  return (app["components"] as unknown as { awakened: Map<Component, unknown> }).awakened
}

describe("Handled patterns", () => {
  let app: TestApplication

  const buttons = (): Component[] => collect(app.getRoot(), (component) => component.usage.tag === "button")

  beforeEach(() => {
    templates.clear()
    templates.set("button", { tag: "button", dimension: {}, type: "FakeElement" })
    templates.set("input", { tag: "input", dimension: {}, type: "FakeElement" })
    templates.set("span", { tag: "span", dimension: {}, type: "FakeElement" })
    templates.set("Step", { tag: "Step", dimension: {}, type: "Step" })
    Step.log = []
    Step.gate = undefined
    app = new TestApplication()
  })

  afterEach(() => {
    app.stop()
  })

  for (const order of ["before", "after"]) {
    describe(`given '**.button:click' written ${order} the components it reaches`, () => {
      beforeEach(() => {
        const log = onRaising(
          "**.button:click",
          [step("from", state("log:source")), step("x", state("log:payload.x"))],
          "log",
        )
        const parts = [use("Card", "card"), { tag: "Card" }, element("button", "top")]

        setTemplate("Card", [element("button"), element("button", "ok"), element("span")])
        setTemplate("TestApplication", order === "before" ? [log, ...parts] : [...parts, log])
      })

      it("then handles the clicks of every button at every level, named or not", async () => {
        await app.start()

        for (const [index, button] of buttons().entries()) {
          app.emitAt(`${button.fqName}:click`, { x: index })
          await settle()
        }

        expect(Step.log.filter((entry) => entry.startsWith("x="))).toEqual(["x=0", "x=1", "x=2", "x=3", "x=4"])
      })

      it("then writes where each click comes from, as its template reaches it", async () => {
        await app.start()

        for (const button of buttons()) {
          app.emitAt(`${button.fqName}:click`, {})
          await settle()
        }

        expect(Step.log.filter((entry) => entry.startsWith("from="))).toEqual([
          'from={"path":"card.button","tag":"button"}',
          'from={"path":"card.ok","name":"ok","tag":"button"}',
          'from={"path":"Card.button","tag":"button"}',
          'from={"path":"Card.ok","name":"ok","tag":"button"}',
          'from={"path":"top","name":"top","tag":"button"}',
        ])
      })

      it("then handles the clicks of the buttons alone, holding none of their paths", async () => {
        await app.start()

        for (const span of collect(app.getRoot(), (component) => component.usage.tag === "span")) {
          app.emitAt(`${span.fqName}:click`, {})
          await settle()
        }

        expect(Step.log).toEqual([])
        expect(buttons().some((button) => app.isInterestedAt(`${button.fqName}:click`))).toBeFalse()
      })
    })
  }

  describe("given events raised in one go", () => {
    beforeEach(() => {
      setTemplate("TestApplication", [
        element("button", "a"),
        element("button", "b"),
        onRaising("*:click", [step("x", state("log:payload.x")), step("from", state("log:source.path"))], "log"),
      ])
    })

    it("then handles each with its own payload and source", async () => {
      await app.start()

      app.emit("a:click", { x: 1 })
      app.emit("b:click", { x: 2 })
      await settle()

      expect(Step.log).toEqual([
        "x=1",
        'from="a"',
        "x destroyed",
        "from destroyed",
        "x=2",
        'from="b"',
        "x destroyed",
        "from destroyed",
      ])
    })
  })

  describe("given a tag and a wildcard among the controls", () => {
    beforeEach(() => {
      setTemplate("Field", [element("input", "box")])
      setTemplate("Form", [use("Field", "first"), { tag: "Field" }, element("input", "box")])
      setTemplate("TestApplication", [
        use("Form", "form"),
        onRaising("form.Field.box:changed", [step("by tag", state("tagged:source.path"))], "tagged"),
        onRaising("form.*.box:changed", [step("by wildcard", state("any:source.path"))], "any"),
      ])
    })

    it("then reaches what each segment matches, a level at a time", async () => {
      await app.start()

      for (const box of collect(app.getRoot(), (component) => component.usage.name === "box")) {
        app.emitAt(`${box.fqName}:changed`, {})
        await settle()
      }

      expect(Step.log.filter((entry) => !entry.endsWith("destroyed"))).toEqual([
        'by tag="form.first.box"',
        'by wildcard="form.first.box"',
        'by tag="form.Field.box"',
        'by wildcard="form.Field.box"',
      ])
    })
  })

  describe("given '**' at the start of the controls", () => {
    beforeEach(() => {
      setTemplate("Form", [{ tag: "Raise", properties: [property("event", literal("saved"))] }])
      setTemplate("TestApplication", [
        onRaising("**:saved", [step("any")]),
        onRaising("*.**:saved", [step("below")]),
        use("Form", "form"),
      ])
    })

    it("then reaches the template itself, while '*.**' reaches below it alone", async () => {
      await app.start()
      await settle()

      expect(Step.log.filter((entry) => !entry.endsWith("destroyed")).sort()).toEqual(['any="any"', 'below="below"'])

      Step.log = []
      app.emit("saved", {})
      await settle()

      expect(Step.log).toEqual(['any="any"', "any destroyed"])
    })
  })

  describe("given controls built after it", () => {
    beforeEach(() => {
      setTemplate("TestApplication", [
        onRaising("**.button:click", [step("clicked")]),
        createIf(state("isShown"), [element("button", "late")]),
      ])
    })

    it("then handles their events as they raise them", async () => {
      await app.start()

      app.write("isShown", true)
      await settle()

      const [late] = buttons()

      app.emitAt(`${late.fqName}:click`, {})
      await settle()

      expect(Step.log).toEqual(['clicked="clicked"', "clicked destroyed"])
    })
  })

  describe("given a handler following controls that goes", () => {
    beforeEach(() => {
      setTemplate("TestApplication", [
        element("button", "kept"),
        createIf(state("isHandling"), [onRaising("*:click", [step("clicked")])]),
      ])
    })

    it("then stops handling them", async () => {
      app.write("isHandling", true)

      await app.start()

      app.emit("kept:click", {})
      await settle()

      app.write("isHandling", false)
      await settle()

      app.emit("kept:click", {})
      await settle()

      expect(Step.log).toEqual(['clicked="clicked"', "clicked destroyed"])
      expect(readFollowers(app)["byScope"].size).toBe(0)
    })
  })

  describe("given a path of names the templates resolve", () => {
    beforeEach(() => {
      setTemplate("Form", [element("button", "save")])
      setTemplate("TestApplication", [onRaising("form.save:click", [step("saved")]), use("Form", "form")])
    })

    it("then is matched as the control raises, following no controls", async () => {
      await app.start()

      expect(readFollowers(app)["changes"].count).toBe(0)

      app.emit("form.save:click", {})
      await settle()

      expect(Step.log).toEqual(['saved="saved"', "saved destroyed"])
    })
  })

  describe("given a named handler reading the state of the template an event comes from", () => {
    beforeEach(() => {
      setTemplate("Row", [element("button", "remove")])
      setTemplate("TestApplication", [
        use("Row", "first", [property("index", state("firstIndex"))]),
        use("Row", "second", [property("index", state("secondIndex"))]),
        onRaising("*.remove:click", [step("index", state("log:source.state.index"))], "log"),
      ])
    })

    it("then reads it live, as the handling reads it", async () => {
      app.write("firstIndex", 0)
      app.write("secondIndex", 1)

      await app.start()

      app.emit("second.remove:click", {})
      app.write("secondIndex", 5)
      await settle()
      app.emit("first.remove:click", {})
      await settle()

      expect(Step.log.filter((entry) => entry.startsWith("index="))).toEqual(["index=5", "index=0"])
    })
  })

  describe("given handlers of one event in templates enclosing each other", () => {
    beforeEach(() => {
      setTemplate("Form", [element("button", "save"), onRaising("save:click", [step("inner")])])
      setTemplate("TestApplication", [use("Form", "form"), onRaising("form.save:click", [step("outer")])])
    })

    it("then handles it in the innermost template first", async () => {
      await app.start()

      app.emit("form.save:click", {})
      await settle()

      expect(Step.log.filter((entry) => !entry.endsWith("destroyed"))).toEqual(['inner="inner"', 'outer="outer"'])
    })
  })

  describe("given a template's own handler given only a literal path", () => {
    beforeEach(() => {
      setTemplate("Row", [element("button", "remove"), onRaising("remove:click", [step("removed")])])
      setTemplate("TestApplication", [createIf(state("isShown"), [use("Row", "first"), use("Row", "second")])])
    })

    it("then builds it for the instance an event comes to alone, until the instance goes", async () => {
      app.write("isShown", true)

      await app.start()

      const awakened = readAwakened(app)

      expect(awakened.size).toBe(0)

      app.emit("second.remove:click", {})
      await settle()

      expect(Step.log).toEqual(['removed="removed"', "removed destroyed"])
      expect([...awakened.keys()].map((row) => row.fqName)).toEqual(["TestApplication.second"])

      app.write("isShown", false)
      await settle()

      expect(awakened.size).toBe(0)
    })
  })

  describe("given a named handler of the template's own event", () => {
    beforeEach(() => {
      setTemplate("TestApplication", [
        onRaising("saved", [step("payload", state("log:payload.id")), step("latest", state("saved.id"))], "log"),
      ])
    })

    it("then gives each handling its own payload, while the path reads the latest", async () => {
      await app.start()

      app.emit("saved", { id: 1 })
      app.emit("saved", { id: 2 })
      await settle()

      expect(Step.log.filter((entry) => !entry.endsWith("destroyed"))).toEqual([
        "payload=1",
        "latest=2",
        "payload=2",
        "latest=2",
      ])
    })
  })

  describe("given changes of the paths a pattern reaches", () => {
    beforeEach(() => {
      setTemplate("Form", [
        use("input", "a", [property("value", literal("a0"))]),
        use("input", "b", [property("value", literal("b0"))]),
      ])
      setTemplate("TestApplication", [
        use("Form", "form"),
        onUpdating(
          "form.*:value",
          [step("value", state("edits:value")), step("from", state("edits:source.path"))],
          "edits",
        ),
      ])
    })

    it("then handles none of the values they start with", async () => {
      await app.start()
      await settle()

      expect(Step.log).toEqual([])
    })

    it("then handles each path's changes made in one go once, with its latest value", async () => {
      await app.start()

      app.write("form.a:value", "a1")
      app.write("form.b:value", "b1")
      app.write("form.a:value", "a2")
      await settle()

      expect(Step.log.filter((entry) => !entry.endsWith("destroyed"))).toEqual([
        'value="a2"',
        'from="form.a"',
        'value="b1"',
        'from="form.b"',
      ])
    })
  })

  describe("given a named handler whose pattern reaches its own value", () => {
    beforeEach(() => {
      setTemplate("TestApplication", [
        use("input", "field", [property("value", literal(0))]),
        onUpdating("**:value", [step("value", state("log:value"))], "log"),
      ])
    })

    it("then does not handle what it writes itself", async () => {
      await app.start()

      app.write("field:value", 1)
      await settle()
      await settle()

      expect(Step.log).toEqual(["value=1", "value destroyed"])
    })
  })
})
