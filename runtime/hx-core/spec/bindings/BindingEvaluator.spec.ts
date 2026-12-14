import { Converter } from "@heleonix/hx-core"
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

class FakeConfigDefinitionLoader {
  public findLoadedDefinition(): undefined {
    return undefined
  }

  public loadDefinition(name: string): Promise<{ entries: Record<string, string> }> {
    return Promise.resolve({ entries: { size: `cfg:${name}.size` } })
  }
}

class FakeDictionaryDefinitionLoader {
  public findLoadedDefinition(): undefined {
    return undefined
  }

  public loadDefinition(name: string): Promise<{ entries: Record<string, string> }> {
    return Promise.resolve({ entries: { hello: `${name}: hi {name}`, user: "hi {user.name}" } })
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

// A reversible, parameterized converter to exercise argument resolution and the
// parse chain (format appends the arg, parse strips it back off).
class SuffixConverter extends Converter<string, string, { text: string }> {
  public static readonly hxName = "Suffix"

  public format(value: string, params: { text: string }): Promise<string> {
    return Promise.resolve(`${String(value)}${params.text}`)
  }

  public parse(value: string, params: { text: string }): Promise<string> {
    return Promise.resolve(value.endsWith(params.text) ? value.slice(0, -params.text.length) : value)
  }
}

class LocalizedConverter extends Converter<string, string> {
  public static readonly hxName = "Localized"

  public override readonly isDimensionSensitive = true

  public format(value: string): string {
    return value
  }

  public parse(value: string): string {
    return value
  }
}

function createEvaluator(state: StateManager = new StateManager()): BindingEvaluator {
  const converterProvider = new ConverterProvider(
    new Map<string, ConverterConstructor>([
      ["Upper", UpperConverter],
      ["Suffix", SuffixConverter],
      ["Localized", LocalizedConverter],
    ]),
    () => ({}) as IConverterContext,
  )

  return new BindingEvaluator(converterProvider, [
    new StateBindingValueSource(state),
    new LiteralBindingValueSource(),
    new ConfigBindingValueSource(new FakeConfigDefinitionLoader() as never),
    new DictionaryBindingValueSource(new FakeDictionaryDefinitionLoader() as never),
  ])
}

describe("BindingEvaluator", () => {
  describe("resolve", () => {
    it("then resolves the source, then applies the format chain left to right", async () => {
      const state = new StateManager()
      state.setValue(joinFQPropertyName("app", "name"), "bob")

      const binding: IBindingExpression = { type: "state", value: "name", converters: ["Suffix(text: '!')", "Upper"] }

      expect(await createEvaluator(state).resolve(binding, "app")).toBe("BOB!")
    })

    it("then resolves each converter argument as its own binding source", async () => {
      const state = new StateManager()
      state.setValue(joinFQPropertyName("app", "name"), "bob")
      state.setValue(joinFQPropertyName("app", "extra"), "?")

      const binding: IBindingExpression = { type: "state", value: "name", converters: ["Suffix(text: extra)"] }

      expect(await createEvaluator(state).resolve(binding, "app")).toBe("bob?")
    })

    it("then returns the bare source when there are no converters", async () => {
      const binding: IBindingExpression = { type: "config", value: "UI.size" }

      expect(await createEvaluator().resolve(binding, "app")).toBe("cfg:UI.size")
    })
  })

  describe("resolveBack", () => {
    it("then applies the parse chain in reverse to recover the source value", async () => {
      const binding: IBindingExpression = { type: "state", value: "name", converters: ["Suffix(text: '!')"] }

      expect(await createEvaluator().resolveBack("bob!", binding, "app")).toBe("bob")
    })
  })

  describe("dictionary resolution", () => {
    it("then interpolates a template's expressions against the scoped state", async () => {
      const state = new StateManager()
      state.setValue(joinFQPropertyName("app", "name"), "bob")

      expect(await createEvaluator(state).resolve({ type: "dictionary", value: "Greet.hello" }, "app")).toBe(
        "Greet: hi bob",
      )
    })

    it("then interpolates a template's expressions against the given values", async () => {
      expect(await createEvaluator().resolve({ type: "dictionary", value: "Greet.hello" }, { name: "ann" })).toBe(
        "Greet: hi ann",
      )
    })

    it("then reads a dotted path from the given values", async () => {
      const values = { user: { name: "ann" } }

      expect(await createEvaluator().resolve({ type: "dictionary", value: "Greet.user" }, values)).toBe("hi ann")
    })

    it("then renders a missing value as an empty string", async () => {
      expect(await createEvaluator().resolve({ type: "dictionary", value: "Greet.hello" }, {})).toBe("Greet: hi ")
    })

    it("then renders unset scoped state as an empty string", async () => {
      expect(await createEvaluator().resolve({ type: "dictionary", value: "Greet.hello" }, "app")).toBe("Greet: hi ")
    })
  })

  describe("given a dictionary loaded for the dimension", () => {
    it("then interpolates an entry at once when its expressions resolve at once", () => {
      const loaded = { entries: { hello: "hi {name}!" } }
      const evaluator = new BindingEvaluator(new ConverterProvider(new Map(), () => ({}) as IConverterContext), [
        new LiteralBindingValueSource(),
        new DictionaryBindingValueSource({ findLoadedDefinition: () => loaded } as never),
      ])

      expect(evaluator.resolve({ type: "dictionary", value: "Greet.hello" }, { name: "ann" })).toBe("hi ann!")
    })
  })

  describe("resolve with values", () => {
    it("then reads the source and converter arguments from the given values", async () => {
      const binding: IBindingExpression = { type: "state", value: "name", converters: ["Suffix(text: extra)"] }

      expect(await createEvaluator().resolve(binding, { name: "bob", extra: "?" })).toBe("bob?")
    })
  })

  describe("isDimensionSensitive", () => {
    it("then reports a binding whose converter declares itself dimension-sensitive", () => {
      expect(
        createEvaluator().isDimensionSensitive({ type: "state", value: "n", converters: ["Localized"] }),
      ).toBeTrue()
    })

    it("then ignores a converter that does not declare itself dimension-sensitive", () => {
      expect(createEvaluator().isDimensionSensitive({ type: "state", value: "n", converters: ["Upper"] })).toBeFalse()
    })
  })

  describe("collectParameters", () => {
    it("then lists the fully-qualified state source and every state-typed converter argument", async () => {
      const binding: IBindingExpression = { type: "state", value: "name", converters: ["Suffix(text: extra)"] }

      expect(await createEvaluator().collectParameters(binding, "app")).toEqual([
        joinFQPropertyName("app", "name"),
        joinFQPropertyName("app", "extra"),
      ])
    })

    it("then descends into a dictionary template to collect its state parameters", async () => {
      const binding: IBindingExpression = { type: "dictionary", value: "Greet.hello" }

      expect(await createEvaluator().collectParameters(binding, "app")).toEqual([joinFQPropertyName("app", "name")])
    })

    it("then returns none for a dictionary whose template has no state parameters", async () => {
      const binding: IBindingExpression = { type: "dictionary", value: "D.k", converters: ["Suffix(text: '!')"] }

      expect(await createEvaluator().collectParameters(binding, "app")).toEqual([])
    })
  })

  describe("collectPaths", () => {
    it("then shares the paths of a binding reading state and literals alone across scopes", async () => {
      const evaluator = createEvaluator()
      const binding: IBindingExpression = { type: "state", value: "name", converters: ["Suffix(text: extra)"] }
      const first = await evaluator.collectPaths(binding, "a")

      expect(first).toEqual(["name", "extra"])
      expect(await evaluator.collectPaths(binding, "b")).toBe(first)
    })

    it("then collects the paths of a binding reading a dictionary in each scope anew", async () => {
      const evaluator = createEvaluator()
      const binding: IBindingExpression = { type: "dictionary", value: "Greet.hello" }
      const first = await evaluator.collectPaths(binding, "a")

      expect(first).toEqual(["name"])
      expect(await evaluator.collectPaths(binding, "b")).not.toBe(first)
    })
  })
})
