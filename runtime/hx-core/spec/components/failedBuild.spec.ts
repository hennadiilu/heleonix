import { Component } from "@heleonix/hx-core"
import type { PlatformComponent } from "@heleonix/hx-core"
import type { IComponentDefinition, IComponentUsage } from "@heleonix/hx-language"
import { TestApplication, setTemplate, templates, use } from "./statementFakes"

// Fails to build, recording whether it is destroyed afterwards.
class Failing extends Component {
  public static readonly hxName = "Failing"

  public static destroyed = 0

  public override async build(
    fqName: string,
    definition: IComponentDefinition,
    usage: IComponentUsage,
    parent: Component | undefined,
    scopedParent: Component | undefined,
    platformParent: PlatformComponent | undefined,
  ): Promise<void> {
    await super.build(fqName, definition, usage, parent, scopedParent, platformParent)

    throw new Error("failed")
  }

  public override destroy(): void {
    Failing.destroyed++

    super.destroy()
  }
}

describe("a component whose build fails", () => {
  let app: TestApplication

  beforeEach(() => {
    templates.clear()
    templates.set("Failing", { tag: "Failing", dimension: {}, type: "Failing" })
    Failing.destroyed = 0
    app = new TestApplication([Failing])
  })

  afterEach(() => {
    app.stop()
  })

  it("then is destroyed, releasing what it took before it failed, though nothing holds it yet", async () => {
    setTemplate("TestApplication", [use("Failing", "failing")])

    await expectAsync(app.start()).toBeRejected()

    expect(Failing.destroyed).toBe(1)
  })
})
