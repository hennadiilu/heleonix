import { Handler, Statement } from "@heleonix/hx-core"
import type { StateChangedHandler } from "@heleonix/hx-core"
import type { FQPropertyName, IComponentUsage, StatePath, StateTarget } from "@heleonix/hx-language"
import { Step, TestApplication, literal, property, setTemplate, settle, state, step, templates } from "./statementFakes"

class Note extends Statement<{ readonly text: string }> {
  public static readonly hxName = "Note"

  public static log: string[] = []

  protected act(): void {
    Note.log.push(String(this.readProperty("text")))
  }
}

class Clear extends Statement<{ target: StateTarget }> {
  public static readonly hxName = "Clear"

  protected act(): void {
    this.context.state.setValue(this.resolvePath(String(this.readProperty("target"))), undefined)
  }
}

class OnSignal extends Handler<{ readonly signal: StatePath }> {
  public static readonly hxName = "OnSignal"

  private signalFQ: FQPropertyName | undefined

  protected listen(): void {
    this.stopListening()

    this.signalFQ = this.resolvePath(String(this.readProperty("signal")))

    this.context.state.changed.on(this.signalFQ, this.handleChanged)
  }

  protected stopListening(): void {
    if (this.signalFQ !== undefined) {
      this.context.state.changed.off(this.signalFQ, this.handleChanged)

      this.signalFQ = undefined
    }
  }

  private readonly handleChanged: StateChangedHandler = () => {
    this.handle()
  }
}

function usage(tag: string, properties: Record<string, ReturnType<typeof literal>>, children?: IComponentUsage[]) {
  const result: IComponentUsage = {
    tag,
    properties: Object.entries(properties).map(([name, binding]) => property(name, binding)),
  }

  if (children) {
    result.children = children
  }

  return result
}

describe("components written on the public statement and handler bases", () => {
  let app: TestApplication

  beforeEach(() => {
    templates.clear()
    templates.set("Step", { tag: "Step", dimension: {}, type: "Step" })

    for (const tag of ["Note", "Clear", "OnSignal"]) {
      templates.set(tag, { tag, dimension: {}, type: tag })
    }

    Note.log = []
    Step.log = []
    Step.gate = undefined
    app = new TestApplication([Note, Clear, OnSignal])
  })

  afterEach(() => {
    app.stop()
  })

  describe("given a statement", () => {
    it("then acts once, when it is built, with its properties bound", async () => {
      setTemplate("TestApplication", [usage("Note", { text: state("greeting") })])
      app.write("greeting", "hi")

      await app.start()
      await app.changeDimension({ culture: "uk-UA" })
      await settle()

      expect(Note.log).toEqual(["hi"])
    })

    it("then resolves a path it names as a binding in its template reads it", async () => {
      setTemplate("TestApplication", [usage("Clear", { target: literal("draft") })])
      app.write("draft", "text")

      await app.start()

      expect(app.read("draft")).toBeUndefined()
    })
  })

  describe("given a handler", () => {
    beforeEach(() => {
      setTemplate("TestApplication", [
        usage("OnSignal", { signal: literal("ping") }, [
          step("seen", state("ping")),
          usage("Note", { text: state("ping") }),
        ]),
      ])
    })

    it("then builds its statements one after another on each handling, and destroys them after", async () => {
      await app.start()

      app.write("ping", 1)
      await settle()
      app.write("ping", 2)
      await settle()

      expect(Step.log).toEqual(["seen=1", "seen destroyed", "seen=2", "seen destroyed"])
      expect(Note.log).toEqual(["1", "2"])
    })

    it("then stops listening once it is destroyed", async () => {
      await app.start()
      app.stop()
      app.write("ping", 1)
      await settle()

      expect(Note.log).toEqual([])
    })
  })
})
