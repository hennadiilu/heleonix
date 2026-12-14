import { Converter } from "@heleonix/hx-core"
import { Binder } from "../../src/bindings/Binder"
import { BindingEvaluator } from "../../src/bindings/BindingEvaluator"
import { LiteralBindingValueSource } from "../../src/bindings/LiteralBindingValueSource"
import { ConfigBindingValueSource } from "../../src/configs/ConfigBindingValueSource"
import { ConverterProvider } from "../../src/converters/ConverterProvider"
import { DictionaryBindingValueSource } from "../../src/dictionaries/DictionaryBindingValueSource"
import { StateBindingValueSource } from "../../src/state/StateBindingValueSource"
import { StateManager } from "../../src/state/StateManager"
import type { ConverterConstructor, IConverterContext } from "@heleonix/hx-core"
import { joinFQPropertyName } from "@heleonix/hx-language"
import type { IBindingExpression } from "@heleonix/hx-language"

class FakeDictionaryDefinitionLoader {
  public findLoadedDefinition(): undefined {
    return undefined
  }

  public loadDefinition(name: string): Promise<{ entries: Record<string, string> }> {
    return Promise.resolve({ entries: { hi: `dict:${name}.hi` } })
  }
}

// Each load waits until the spec settles it, so loads can resolve out of order.
class DeferredDictionaryDefinitionLoader {
  public readonly loads: ((hi: string) => void)[] = []

  public findLoadedDefinition(): undefined {
    return undefined
  }

  public loadDefinition(): Promise<{ entries: Record<string, string> }> {
    return new Promise((resolve) => void this.loads.push((hi) => resolve({ entries: { hi } })))
  }
}

class SwitchableDictionaryDefinitionLoader {
  public hi = "en"

  public findLoadedDefinition(): undefined {
    return undefined
  }

  public loadDefinition(): Promise<{ entries: Record<string, string> }> {
    return Promise.resolve({ entries: { hi: this.hi } })
  }
}

class FakeConfigDefinitionLoader {
  public findLoadedDefinition(): undefined {
    return undefined
  }

  public loadDefinition(name: string): Promise<{ entries: Record<string, string> }> {
    return Promise.resolve({ entries: { size: `cfg:${name}.size` } })
  }
}

class UpperConverter extends Converter<string, string> {
  public static readonly hxName = "Upper"

  public format(value: string): Promise<string> {
    return Promise.resolve(String(value).toUpperCase())
  }

  public parse(value: string): Promise<string> {
    return Promise.resolve(value)
  }
}

// A reversible converter (format doubles, parse halves) for two-way / chaining.
class DoubleConverter extends Converter<number, number> {
  public static readonly hxName = "Double"

  public format(value: number): Promise<number> {
    return Promise.resolve(value * 2)
  }

  public parse(value: number): Promise<number> {
    return Promise.resolve(value / 2)
  }
}

// A synchronous reversible converter: returns values directly, no promise.
class SyncDoubleConverter extends Converter<number, number> {
  public static readonly hxName = "SyncDouble"

  public format(value: number): number {
    return value * 2
  }

  public parse(value: number): number {
    return value / 2
  }
}

// A synchronous converter scaling by its `factor` parameter.
class SyncScaleConverter extends Converter<number, number, { factor: number }> {
  public static readonly hxName = "SyncScale"

  public format(value: number, { factor }: { factor: number }): number {
    return value * factor
  }

  public parse(value: number, { factor }: { factor: number }): number {
    return value / factor
  }
}

function createBinder(dictionaries: object = new FakeDictionaryDefinitionLoader()): {
  binder: Binder
  state: StateManager
} {
  const state = new StateManager()
  const converterProvider = new ConverterProvider(
    new Map<string, ConverterConstructor>([
      ["Upper", UpperConverter],
      ["Double", DoubleConverter],
      ["SyncDouble", SyncDoubleConverter],
      ["SyncScale", SyncScaleConverter],
    ]),
    () => ({}) as IConverterContext,
  )

  const evaluator = new BindingEvaluator(converterProvider, [
    new StateBindingValueSource(state),
    new LiteralBindingValueSource(),
    new ConfigBindingValueSource(new FakeConfigDefinitionLoader() as never),
    new DictionaryBindingValueSource(dictionaries as never),
  ])

  return { binder: new Binder(state, evaluator), state }
}

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))
const createUpperBinding = (value: string, converters: string[]): IBindingExpression => ({
  type: "state",
  value,
  converters,
})

describe("Binder", () => {
  it("then a synchronous converter recomputes in the same tick, without a microtask", async () => {
    const { binder, state } = createBinder()

    state.setValue(joinFQPropertyName("app", "n"), 5)
    await binder.bind("app:m", { type: "state", value: "n", converters: ["SyncDouble"] }, "app")
    expect(state.getValue("app:m")).toBe(10)

    // No flush: a sync converter must write the target within setValue itself.
    state.setValue(joinFQPropertyName("app", "n"), 7)
    expect(state.getValue("app:m")).toBe(14)
  })

  it("then parses a sync converter back into the source synchronously (two-way)", async () => {
    const { binder, state } = createBinder()

    state.setValue(joinFQPropertyName("app", "n"), 5)
    await binder.bind("app:m", { type: "state", value: "n", converters: ["SyncDouble"] }, "app")

    state.setValue("app:m", 20)
    expect(state.getValue(joinFQPropertyName("app", "n"))).toBe(10)
  })

  it("then binds a bare state source synchronously (no promise)", () => {
    const { binder, state } = createBinder()

    state.setValue(joinFQPropertyName("app", "a"), 3)
    const result = binder.bind("app:b", { type: "state", value: "a" }, "app")

    expect(result instanceof Promise).toBe(false)
    expect(state.getValue("app:b")).toBe(3)
  })

  it("then binds a synchronous converter binding synchronously (no promise)", () => {
    const { binder, state } = createBinder()

    state.setValue(joinFQPropertyName("app", "n"), 5)
    const result = binder.bind("app:m", { type: "state", value: "n", converters: ["SyncDouble"] }, "app")

    expect(result instanceof Promise).toBe(false)
    expect(state.getValue("app:m")).toBe(10)
  })

  it("then writes the source through the converter format chain to the target", async () => {
    const { binder, state } = createBinder()

    state.setValue(joinFQPropertyName("app", "name"), "bob")
    await binder.bind("Card:title", createUpperBinding("name", ["Upper"]), "app")

    expect(state.getValue("Card:title")).toBe("BOB")
  })

  it("then recomputes reactively when the source changes", async () => {
    const { binder, state } = createBinder()

    state.setValue(joinFQPropertyName("app", "name"), "bob")
    await binder.bind("Card:title", createUpperBinding("name", ["Upper"]), "app")

    state.setValue(joinFQPropertyName("app", "name"), "alice")
    await flush()

    expect(state.getValue("Card:title")).toBe("ALICE")
  })

  it("then stops recomputing once unbound", async () => {
    const { binder, state } = createBinder()
    const titles: unknown[] = []

    state.changed.on("Card:title", (_fq, value) => void titles.push(value))
    state.setValue(joinFQPropertyName("app", "name"), "bob")
    await binder.bind("Card:title", createUpperBinding("name", ["Upper"]), "app")

    binder.unbind("Card:title", "app")
    state.setValue(joinFQPropertyName("app", "name"), "later")
    await flush()

    expect(titles).toEqual(["BOB"])
    expect(state.getValue("Card:title")).toBe("BOB")
  })

  it("then converts a dictionary source too", async () => {
    const { binder, state } = createBinder()

    await binder.bind("Card:title", { type: "dictionary", value: "Labels.hi", converters: ["Upper"] }, "app")

    expect(state.getValue("Card:title")).toBe("DICT:LABELS.HI")
  })

  it("then parses an edited target back into a writable state source (two-way)", async () => {
    const { binder, state } = createBinder()

    state.setValue(joinFQPropertyName("app", "a"), 5)
    await binder.bind("app:b", { type: "state", value: "a", converters: ["Double"] }, "app")
    expect(state.getValue("app:b")).toBe(10)

    // Edit the target: it parses back through Double to the source.
    state.setValue("app:b", 20)
    await flush()

    expect(state.getValue(joinFQPropertyName("app", "a"))).toBe(10)
  })

  it("then does not parse back into a non-writable (dictionary) source", async () => {
    const { binder, state } = createBinder()

    await binder.bind("app:b", { type: "dictionary", value: "Labels.hi", converters: ["Upper"] }, "app")

    // Editing the target must not write anything back to the dictionary.
    state.setValue("app:b", "EDITED")
    await flush()

    expect(state.getValue("app:b")).toBe("EDITED")
  })

  describe("resolveConstant", () => {
    it("then resolves a dictionary or config entry reading no state, a converter applied", async () => {
      const { binder } = createBinder()

      expect(await binder.resolveConstant({ type: "dictionary", value: "Labels.hi" }, "app")).toBe("dict:Labels.hi")
      expect(await binder.resolveConstant({ type: "config", value: "UI.size", converters: ["Upper"] }, "app")).toBe(
        "CFG:UI.SIZE",
      )
    })

    it("then tells a binding reading state apart, its source or a converter's argument", async () => {
      const { binder } = createBinder()

      expect(await binder.resolveConstant({ type: "state", value: "n" }, "app")).toBe(Binder.VARYING)
      expect(
        await binder.resolveConstant({ type: "config", value: "UI.size", converters: ["SyncScale(factor: n)"] }, "app"),
      ).toBe(Binder.VARYING)
    })
  })

  describe("given a dictionary that resolves out of order", () => {
    const binding: IBindingExpression = { type: "dictionary", value: "Labels.hi" }

    it("then a slow resolve of a replaced binding does not overwrite the newer value", async () => {
      const dictionaries = new DeferredDictionaryDefinitionLoader()
      const { binder, state } = createBinder(dictionaries)

      void binder.bind("Card:title", binding, "app")
      dictionaries.loads[0]("en")
      await flush()

      void binder.rebind("Card:title", binding, "app")
      dictionaries.loads[2]("uk")
      await flush()
      dictionaries.loads[3]("uk")
      await flush()

      dictionaries.loads[1]("en")
      await flush()

      expect(state.getValue("Card:title")).toBe("uk")
    })

    it("then a bind replaced while its parameters resolve never starts", async () => {
      const dictionaries = new DeferredDictionaryDefinitionLoader()
      const { binder, state } = createBinder(dictionaries)

      void binder.bind("Card:title", binding, "app")
      void binder.bind("Card:title", binding, "app")

      dictionaries.loads[1]("uk")
      await flush()
      dictionaries.loads[2]("uk")
      await flush()

      dictionaries.loads[0]("en")
      await flush()

      expect(dictionaries.loads.length).toBe(3)
      expect(state.getValue("Card:title")).toBe("uk")
    })

    it("then a bind unbound while its parameters resolve leaves nothing behind", async () => {
      const dictionaries = new DeferredDictionaryDefinitionLoader()
      const { binder, state } = createBinder(dictionaries)

      void binder.bind("Card:title", binding, "app")
      binder.unbind("Card:title", "app")

      dictionaries.loads[0]("en")
      await flush()

      expect(dictionaries.loads.length).toBe(1)
      expect(state.getValue("Card:title")).toBeUndefined()
      expect(state.isInterested("Card:title")).toBeFalse()
    })
  })

  it("then a rebind settles once the re-resolved value is written", async () => {
    const dictionaries = new SwitchableDictionaryDefinitionLoader()
    const { binder, state } = createBinder(dictionaries)
    const binding: IBindingExpression = { type: "dictionary", value: "Labels.hi" }

    await binder.bind("Card:title", binding, "app")
    expect(state.getValue("Card:title")).toBe("en")

    dictionaries.hi = "uk"
    await binder.rebind("Card:title", binding, "app")

    expect(state.getValue("Card:title")).toBe("uk")
  })

  describe("given a chain a | Double -> b | Double -> c", () => {
    async function bindChain(): Promise<StateManager> {
      const { binder, state } = createBinder()

      // b = a | Double ; c = b | Double
      await binder.bind("app:b", { type: "state", value: "a", converters: ["Double"] }, "app")
      await binder.bind("app:c", { type: "state", value: "b", converters: ["Double"] }, "app")

      return state
    }

    it("then propagates a source change forward through both formats", async () => {
      const state = await bindChain()

      state.setValue(joinFQPropertyName("app", "a"), 5)
      await flush()

      expect(state.getValue("app:b")).toBe(10)
      expect(state.getValue("app:c")).toBe(20)
    })

    it("then propagates a middle change both ways (parse to source, format to dependent)", async () => {
      const state = await bindChain()

      state.setValue("app:b", 30)
      await flush()

      expect(state.getValue(joinFQPropertyName("app", "a"))).toBe(15)
      expect(state.getValue("app:c")).toBe(60)
    })

    it("then propagates a target change backward through both parses", async () => {
      const state = await bindChain()

      state.setValue("app:c", 100)
      await flush()

      expect(state.getValue("app:b")).toBe(50)
      expect(state.getValue(joinFQPropertyName("app", "a"))).toBe(25)
    })
  })

  describe("given bindings of one property from nested scopes", () => {
    const literal = (value: unknown): IBindingExpression => ({ type: "literal", value: JSON.stringify(value) })

    it("then keeps the binding of the enclosing scope, whichever binds first", () => {
      const first = createBinder()
      const second = createBinder()

      void first.binder.bind("app.form.card:title", literal("outer"), "app")
      void first.binder.bind("app.form.card:title", literal("inner"), "app.form")
      void second.binder.bind("app.form.card:title", literal("inner"), "app.form")
      void second.binder.bind("app.form.card:title", literal("outer"), "app")

      expect(first.state.getValue("app.form.card:title")).toBe("outer")
      expect(second.state.getValue("app.form.card:title")).toBe("outer")
    })

    it("then hands the property to the inner binding once the enclosing one is unbound", () => {
      const { binder, state } = createBinder()

      state.setValue("app.form:name", "inner")
      void binder.bind("app.form.card:title", literal("outer"), "app")
      void binder.bind("app.form.card:title", { type: "state", value: "name" }, "app.form")
      binder.unbind("app.form.card:title", "app")

      expect(state.getValue("app.form.card:title")).toBe("inner")
      expect(state.isInterested("app.form:name")).toBeTrue()
    })

    it("then leaves the enclosing binding in place when the inner one is unbound", () => {
      const { binder, state } = createBinder()

      state.setValue("app:name", "outer")
      void binder.bind("app.form.card:title", { type: "state", value: "name" }, "app")
      void binder.bind("app.form.card:title", literal("inner"), "app.form")
      binder.unbind("app.form.card:title", "app.form")
      state.setValue("app:name", "changed")

      expect(state.getValue("app.form.card:title")).toBe("changed")
    })

    it("then keeps every capture of an event field active, one per scope", () => {
      const { binder, state } = createBinder()

      void binder.bind("app.form.card:click.x", { type: "state", value: "outerX" }, "app")
      void binder.bind("app.form.card:click.x", { type: "state", value: "innerX" }, "app.form")
      state.emitEvent("app.form.card:click", { x: 5 })

      expect(state.getValue("app:outerX")).toBe(5)
      expect(state.getValue("app.form:innerX")).toBe(5)

      binder.unbind("app.form.card:click.x", "app.form")
      state.emitEvent("app.form.card:click", { x: 6 })

      expect(state.getValue("app:outerX")).toBe(6)
      expect(state.getValue("app.form:innerX")).not.toBe(6)
    })
  })

  describe("given a binding writing its target's value itself", () => {
    const literal = (value: unknown): IBindingExpression => ({ type: "literal", value: JSON.stringify(value) })

    const bindings: [string, IBindingExpression, unknown][] = [
      ["a literal", literal("hi"), "hi"],
      ["a dictionary", { type: "dictionary", value: "Labels.hi" }, "dict:Labels.hi"],
      ["a config", { type: "config", value: "Sizes.size" }, "cfg:Sizes.size"],
      ["a converted state", { type: "state", value: "name", converters: ["Upper"] }, "BOB"],
    ]

    for (const [kind, binding, value] of bindings) {
      describe(`when ${kind} binding is unbound`, () => {
        it("then the value leaves the state with it", async () => {
          const { binder, state } = createBinder()

          state.setValue("app:name", "bob")
          await binder.bind("app.card:title", binding, "app")

          expect(state.getValue("app.card:title")).toBe(value)

          binder.unbind("app.card:title", "app")

          expect(state.getValue("app.card:title")).toBeUndefined()
        })
      })

      describe(`when the last reader of ${kind} binding's target goes`, () => {
        it("then the value stays while the binding does", async () => {
          const { binder, state } = createBinder()

          state.setValue("app:name", "bob")
          await binder.bind("app.card:title", binding, "app")
          await binder.bind("app.card.label:text", { type: "state", value: "title" }, "app.card")
          binder.unbind("app.card.label:text", "app.card")

          expect(state.getValue("app.card:title")).toBe(value)
        })
      })
    }
  })

  describe("given a target bound at its node", () => {
    it("then binds, rebinds and unbinds it as at its path", async () => {
      const { binder, state } = createBinder()
      const target = state.openNode("app", "b")

      state.setValue(joinFQPropertyName("app", "a"), 3)
      await binder.bindNode(target, { type: "state", value: "a" }, "app")

      expect(state.readNode(target)).toBe(3)

      await binder.rebindNode(target, { type: "state", value: "a" }, "app")
      state.setValue(joinFQPropertyName("app", "a"), 4)

      expect(state.getValue("app:b")).toBe(4)

      binder.unbindNode(target, "app")
      state.setValue(joinFQPropertyName("app", "a"), 5)

      expect(state.getValue("app:b")).toBeUndefined()
      expect(state.isInterested(joinFQPropertyName("app", "a"))).toBeFalse()
    })

    it("then binding it to another path in the same scope moves it there, two-way, letting go of the old path", () => {
      const { binder, state } = createBinder()
      const target = state.openNode("app", "item")

      state.retain(joinFQPropertyName("app", "items"))
      state.setValue(joinFQPropertyName("app", "items"), [{ n: 1 }, { n: 2 }])
      void binder.bindNode(target, { type: "state", value: "items.0" }, "app")
      void binder.bindNode(target, { type: "state", value: "items.1" }, "app")

      expect(state.readNode(target)).toEqual({ n: 2 })

      state.writeNode(target, { n: 3 })

      expect(state.getValue(joinFQPropertyName("app", "items"))).toEqual([{ n: 1 }, { n: 3 }])

      state.setValue(joinFQPropertyName("app", "items.0"), { n: 4 })

      expect(state.readNode(target)).toEqual({ n: 3 })

      binder.unbindNode(target, "app")

      expect(state.isInterested(joinFQPropertyName("app", "items.0"))).toBeFalse()
      expect(state.isInterested(joinFQPropertyName("app", "items.1"))).toBeFalse()
    })

    it("then binding it to another literal in the same scope writes the new value, telling its watchers", () => {
      const { binder, state } = createBinder()
      const target = state.openNode("app", "index")
      const seen: unknown[] = []

      state.changed.on("app:index", (_fq, value) => seen.push(value))
      void binder.bindNode(target, { type: "literal", value: "0" }, "app")
      void binder.bindNode(target, { type: "literal", value: "1" }, "app")
      void binder.bindNode(target, { type: "literal", value: "1" }, "app")

      expect(state.readNode(target)).toBe(1)
      expect(seen).toEqual([0, 1])
    })

    it("then a converter's record follows its parameters and parses back into its source", () => {
      const { binder, state } = createBinder()
      const target = state.openNode("app", "m")

      state.setValue(joinFQPropertyName("app", "n"), 5)
      void binder.bindNode(target, { type: "state", value: "n", converters: ["SyncDouble"] }, "app")

      state.setValue(joinFQPropertyName("app", "n"), 6)

      expect(state.readNode(target)).toBe(12)

      state.writeNode(target, 30)

      expect(state.getValue(joinFQPropertyName("app", "n"))).toBe(15)

      binder.unbindNode(target, "app")

      expect(state.isInterested(joinFQPropertyName("app", "n"))).toBeFalse()
    })

    it("then a record below its scope's root reads its parameters at their nodes, looking no name up", () => {
      const { binder, state } = createBinder()
      const root = state.openRoot("app")
      const target = state.openNode("Card", "m")
      const factor = state.openNodeIn(root, "k")

      state.retainNode(factor)
      state.setValue(joinFQPropertyName("app", "n"), 5)
      state.setValue(joinFQPropertyName("app", "k"), 2)
      void binder.bindNode(target, { type: "state", value: "n", converters: ["SyncScale(factor: k)"] }, "app", root)

      const lookups = [
        spyOn(state, "findInterestNode").and.callThrough(),
        spyOn(state, "findInterestNodeAt").and.callThrough(),
        spyOn(state, "getValue").and.callThrough(),
      ]

      state.writeNode(factor, 3)

      expect(state.readNode(target)).toBe(15)
      lookups.forEach((lookup) => expect(lookup).not.toHaveBeenCalled())

      binder.unbindNode(target, "app")
      state.releaseNode(factor)
      state.closeRoot(root)

      expect(state.isInterested(joinFQPropertyName("app", "n"))).toBeFalse()
    })

    it("then gives each target its own copy of an object literal", () => {
      const { binder, state } = createBinder()
      const binding: IBindingExpression = { type: "literal", value: '{"a":1}' }

      void binder.bind("app:x", binding, "app")
      void binder.bind("app:y", binding, "app")

      expect(state.getValue("app:x")).toEqual({ a: 1 })
      expect(state.getValue("app:x")).not.toBe(state.getValue("app:y"))
    })
  })
})
