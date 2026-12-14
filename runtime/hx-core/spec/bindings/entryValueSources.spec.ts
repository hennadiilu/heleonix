import { DictionaryBindingValueSource } from "../../src/dictionaries/DictionaryBindingValueSource"
import { ConfigBindingValueSource } from "../../src/configs/ConfigBindingValueSource"

class LoaderStub {
  public loads = 0

  public constructor(private readonly loaded: { entries: Record<string, string> } | undefined) {}

  public findLoadedDefinition(): { entries: Record<string, string> } | undefined {
    return this.loaded
  }

  public loadDefinition(): Promise<{ entries: Record<string, string> }> {
    this.loads++

    return Promise.resolve({ entries: { hi: "loaded" } })
  }
}

describe("DictionaryBindingValueSource", () => {
  it("then reads an entry of a dictionary loaded for the dimension at once", () => {
    const loader = new LoaderStub({ entries: { hi: "hello" } })

    expect(new DictionaryBindingValueSource(loader as never).get("Labels.hi")).toBe("hello")
    expect(loader.loads).toBe(0)
  })

  it("then loads a dictionary not loaded yet", async () => {
    const loader = new LoaderStub(undefined)

    expect(await new DictionaryBindingValueSource(loader as never).get("Labels.hi")).toBe("loaded")
    expect(loader.loads).toBe(1)
  })
})

describe("ConfigBindingValueSource", () => {
  it("then reads an entry of a config loaded for the dimension at once", () => {
    const loader = new LoaderStub({ entries: { size: "8px" } })

    expect(new ConfigBindingValueSource(loader as never).get("Layout.size")).toBe("8px")
    expect(loader.loads).toBe(0)
  })
})
