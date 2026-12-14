import { IfQualifier } from "../../src/styling/qualifiers/IfQualifier"
import { MediaQualifier } from "../../src/styling/qualifiers/MediaQualifier"
import { PseudoQualifier } from "../../src/styling/qualifiers/PseudoQualifier"
import { QualifierProvider } from "../../src/styling/qualifiers/QualifierProvider"
import type { StyleManager } from "../../src/styling/StyleManager"
import type { Component, IStyleDriver, IStyleEffect, IStyleRule, StyleQualifier } from "@heleonix/hx-core"
import type { IBindingValueSource } from "../../src/bindings/IBindingValueSource"
import { parseRuleKey, stringifyRuleKey } from "@heleonix/hx-language"
import type { IStyleDefinition } from "@heleonix/hx-language"
import {
  FakeDefinitionLoader,
  FakeEffect,
  FakeState,
  FakeTheme,
  asComponent,
  createComponentTree,
  createEntrySource,
  createStyleManager,
} from "./styleManagerFakes"
import type { FakeComponent } from "./styleManagerFakes"

const SCOPE_KEY = stringifyRuleKey([{ name: "Style", args: { for: "body" } }])

class FakeStyleDriver implements IStyleDriver {
  public readonly rules: IStyleRule[] = []
  public readonly composedDecls: string[][] = []
  public readonly environments: string[] = []
  public readonly keyframes: string[] = []
  public readonly removed: string[] = []
  public readonly effect = new FakeEffect()

  public insertRule(rule: IStyleRule): void {
    this.rules.push(rule)
    this.composedDecls.push([...rule.declarations])

    for (const condition of rule.conditions) {
      if ("environment" in condition) {
        this.environments.push(condition.environment)
      }
    }
  }

  public insertKeyframes(id: string): void {
    this.keyframes.push(id)
  }

  public remove(id: string): void {
    this.removed.push(id)
  }

  public createEffect(): IStyleEffect {
    return this.effect
  }

  public findRule(id: string): IStyleRule {
    return this.rules.find((rule) => rule.id === id)!
  }
}

function createDefinitions(): Record<string, IStyleDefinition> {
  return {
    Button: { name: "Button", dimension: {}, rules: ["", ["color", "red"]] },
    Applied: { name: "Applied", dimension: {}, rules: ["", ["color", "red"]], applies: { "": ["Typography.Heading"] } },
    Scoped: { name: "Scoped", dimension: {}, rules: [SCOPE_KEY, ["color", "red"]] },
    Layered: { name: "Layered", dimension: {}, rules: [], applies: { "": ["Typography.Heading", "Colors.Danger"] } },
    Unresolved: { name: "Unresolved", dimension: {}, rules: [], applies: { "": ["Typography.Missing"] } },
    Animated: {
      name: "Animated",
      dimension: {},
      rules: [],
      applies: { "": ["Colors.Danger"] },
      keyframes: { pulse: { "50%": ["transform", "scale(1.1)"] } },
    },
  }
}

function createComponent(tag: string): Component {
  return asComponent(createComponentTree(tag))
}

function spyOnApplyOwn(manager: StyleManager): jasmine.Spy {
  return spyOn(manager as unknown as { applyOwn(component: Component): Promise<void> }, "applyOwn").and.resolveTo()
}

function createSubject(sources: IBindingValueSource[] = []): {
  manager: StyleManager
  driver: FakeStyleDriver
  loader: FakeDefinitionLoader
  theme: FakeTheme
  state: FakeState
} {
  const driver = new FakeStyleDriver()
  const loader = new FakeDefinitionLoader(createDefinitions())
  const theme = new FakeTheme()
  const state = new FakeState()

  theme.tokens = {
    Typography: { Heading: { "font-size": "2rem", color: "blue" } },
    Colors: { Danger: { color: "red", background: "pink" } },
    Sizes: { default: "md" },
  }

  const qualifiers = new QualifierProvider(
    new Map<string, StyleQualifier>([
      ["Media", new MediaQualifier()],
      ["If", new IfQualifier()],
    ]),
    new PseudoQualifier(),
  )

  const manager = createStyleManager({ driver, loader, theme, state, sources, qualifiers })

  return { manager, driver, loader, theme, state }
}

function createConditionalStyle(
  tag: string,
  args: Record<string, string>,
): { definition: IStyleDefinition; gate: string } {
  const key = stringifyRuleKey([{ name: "If", args }])
  const condition = new IfQualifier().build(parseRuleKey(key)[0]) as { gate: string }

  return { definition: { name: tag, dimension: {}, rules: [key, ["color", "red"]] }, gate: condition.gate }
}

describe("StyleManager", () => {
  it("then applies a component's resolved style through the platform's style driver", async () => {
    const { manager, driver } = createSubject()

    await manager.apply(createComponent("Button"))

    expect(driver.rules.map((rule) => rule.declarations)).toEqual([["color", "red"]])
    expect(driver.effect.classesSet).toEqual([driver.rules[0].id])
  })

  it("then removes the styling on teardown", async () => {
    const { manager, driver } = createSubject()
    const component = createComponent("Button")

    await manager.apply(component)
    manager.remove(component)

    expect(driver.effect.classesRemoved.length).toBe(1)
  })

  it("then does nothing for a component with no style definition", async () => {
    const { manager, driver } = createSubject()

    await manager.apply(createComponent("Plain"))

    expect(driver.rules).toEqual([])
  })

  it("then styles nothing for a component removed while its definition was still loading", async () => {
    const { manager, driver } = createSubject()
    const component = createComponent("Button")

    const applying = manager.apply(component)
    manager.remove(component)
    await applying

    expect(driver.rules).toEqual([])
  })

  describe("@hx-apply", () => {
    it("then expands groups against the theme, with explicit declarations winning", async () => {
      const { manager, driver } = createSubject()

      await manager.apply(createComponent("Applied"))

      expect(driver.composedDecls).toEqual([["font-size", "2rem", "color", "red"]])
    })

    it("then re-expands against the current theme when re-applied (brand overlay switch)", async () => {
      const { manager, driver, theme } = createSubject()
      const component = createComponent("Applied")

      await manager.apply(component)
      expect(driver.composedDecls.at(-1)).toEqual(["font-size", "2rem", "color", "red"])

      theme.tokens = { Typography: { Heading: { "font-size": "3rem", color: "blue" } } }
      await manager.apply(component)

      expect(driver.composedDecls.at(-1)).toEqual(["font-size", "3rem", "color", "red"])
    })

    it("then lets a later group override an earlier one", async () => {
      const { manager, driver } = createSubject()

      await manager.apply(createComponent("Layered"))

      expect(driver.composedDecls).toEqual([["font-size", "2rem", "color", "red", "background", "pink"]])
    })

    it("then contributes nothing for a path that resolves to no group", async () => {
      const { manager, driver } = createSubject()

      await manager.apply(createComponent("Unresolved"))

      expect(driver.composedDecls).toEqual([[]])
    })

    it("then keeps local keyframes while expanding", async () => {
      const { manager, driver } = createSubject()

      await manager.apply(createComponent("Animated"))

      expect(driver.composedDecls).toEqual([["color", "red", "background", "pink"]])
      expect(driver.keyframes).toEqual([jasmine.stringMatching(/^hx-[0-9a-z]+$/)])
    })
  })

  describe("apply again (a dimension switch restyles each updated component)", () => {
    it("then re-styles the component, its unchanged rule never leaving the sheet", async () => {
      const { manager, driver } = createSubject()
      const component = createComponent("Button")

      await manager.apply(component)
      expect(driver.rules.length).toBe(1)

      await manager.apply(component)

      expect(driver.rules.length).toBe(1)
      expect(driver.removed).toEqual([])
      expect(driver.effect.classesSet).toEqual([driver.rules[0].id, driver.rules[0].id])
    })

    it("then keeps a style resolving to the one applied on a refresh, re-resolving what changes with the dimension", async () => {
      const entries = { "Labels.gap": "4px" }
      const { manager, driver, loader } = createSubject([createEntrySource("dictionary", entries)])
      const component = createComponent("Gapped")

      loader.set("Gapped", { name: "Gapped", dimension: {}, rules: ["", ["gap", "{@Labels.gap}", "color", "red"]] })
      await manager.apply(component)

      entries["Labels.gap"] = "8px"
      await manager.refresh(component)

      expect(driver.rules.length).toBe(1)
      expect(driver.effect.classesSet.length).toBe(1)
      expect(driver.effect.current.size).toBe(1)
      expect([...driver.effect.current.values()]).toEqual(["8px"])
    })

    it("then removes a style the new dimension no longer defines", async () => {
      const { manager, driver, loader } = createSubject()
      const component = createComponent("Button")

      await manager.apply(component)

      loader.set("Button", undefined)
      await manager.apply(component)

      expect(driver.effect.classesRemoved.length).toBe(1)
    })

    it("then styles a component that gains a style only in the new dimension", async () => {
      const { manager, driver, loader } = createSubject()
      const component = createComponent("Plain")

      await manager.apply(component)
      expect(driver.rules).toEqual([])

      loader.set("Plain", { name: "Plain", dimension: {}, rules: ["", ["color", "blue"]] })
      await manager.apply(component)

      expect(driver.rules.map((rule) => rule.declarations)).toEqual([["color", "blue"]])
    })

    it("then keeps the newer dimension's style when the superseded one finishes loading later", async () => {
      const { manager, driver, loader } = createSubject()
      const component = createComponent("Button")
      let settleSuperseded: (definition: IStyleDefinition) => void = () => {}

      await manager.apply(component)

      spyOn(loader, "loadDefinition").and.returnValues(
        new Promise<IStyleDefinition | undefined>((resolve) => (settleSuperseded = resolve)),
        Promise.resolve<IStyleDefinition>({ name: "Button", dimension: {}, rules: ["", ["color", "blue"]] }),
      )

      const superseded = manager.apply(component)

      await manager.apply(component)
      settleSuperseded({ name: "Button", dimension: {}, rules: ["", ["color", "green"]] })
      await superseded

      expect(driver.rules.map((rule) => rule.declarations)).toEqual([
        ["color", "red"],
        ["color", "blue"],
      ])
    })
  })

  describe("scoped ancestors", () => {
    it("then re-styles a scoped ancestor when a descendant is built later", async () => {
      const { manager } = createSubject()
      const parent = createComponentTree("Scoped")

      await manager.apply(asComponent(parent))

      const applySpy = spyOnApplyOwn(manager)
      const child = createComponentTree("Child", "body", parent)

      await manager.apply(asComponent(child))

      expect(applySpy).toHaveBeenCalledWith(asComponent(child))
      expect(applySpy).toHaveBeenCalledWith(asComponent(parent))
    })

    it("then composes the ancestor's scoped rule only once the matching descendant exists", async () => {
      const { manager, driver } = createSubject()
      const parent = createComponentTree("Scoped")

      await manager.apply(asComponent(parent))
      expect(driver.rules).toEqual([])

      const child = createComponentTree("Child", "body", parent)
      await manager.apply(asComponent(child))

      expect(driver.rules.map((rule) => rule.declarations)).toEqual([["color", "red"]])
    })

    it("then does not re-style an unscoped ancestor when a descendant is built", async () => {
      const { manager } = createSubject()
      const parent: FakeComponent = createComponentTree("Button")

      await manager.apply(asComponent(parent))

      const applySpy = spyOnApplyOwn(manager)
      const child = createComponentTree("Child", "body", parent)

      await manager.apply(asComponent(child))

      expect(applySpy).not.toHaveBeenCalledWith(asComponent(parent))
    })
  })

  describe("@hx-if operands, resolved relative to the component", () => {
    it("then compares against a dictionary entry", async () => {
      const { manager, driver, state } = createSubject([
        createEntrySource("dictionary", { "Labels.primary": "primary" }),
      ])
      const { definition, gate } = createConditionalStyle("Card", { value: "{variant}", is: "{@Labels.primary}" })

      state.values["Card:variant"] = "primary"
      await manager.applyDefinition(createComponent("Card"), definition)

      expect(driver.effect.gates.has(gate)).toBeTrue()
    })

    it("then compares against a config entry", async () => {
      const { manager, driver, state } = createSubject([createEntrySource("config", { "Layout.density": "compact" })])
      const { definition, gate } = createConditionalStyle("Card", { value: "{density}", is: "{#Layout.density}" })

      state.values["Card:density"] = "compact"
      await manager.applyDefinition(createComponent("Card"), definition)

      expect(driver.effect.gates.has(gate)).toBeTrue()
    })

    it("then compares against a theme token", async () => {
      const { manager, driver, state } = createSubject()
      const { definition, gate } = createConditionalStyle("Card", { value: "{size}", is: "{$Sizes.default}" })

      state.values["Card:size"] = "md"
      await manager.applyDefinition(createComponent("Card"), definition)

      expect(driver.effect.gates.has(gate)).toBeTrue()
    })

    it("then re-evaluates when a property a dictionary entry interpolates changes", async () => {
      const { manager, driver, state } = createSubject([
        createEntrySource("dictionary", { "Labels.current": "{selected}" }),
      ])
      const { definition, gate } = createConditionalStyle("Card", { value: "{variant}", is: "{@Labels.current}" })

      state.values["Card:variant"] = "primary"
      state.values["Card:selected"] = "danger"
      await manager.applyDefinition(createComponent("Card"), definition)
      expect(driver.effect.gates.has(gate)).toBeFalse()

      state.setValue("Card:selected", "primary")
      await new Promise((r) => setTimeout(r, 0))

      expect(driver.effect.gates.has(gate)).toBeTrue()
    })

    it("then re-resolves a dimension-scoped operand when restyled", async () => {
      const { manager, driver, state, loader, theme } = createSubject()
      const { definition, gate } = createConditionalStyle("Card", { value: "{size}", is: "{$Sizes.default}" })
      const component = createComponent("Card")

      loader.set("Card", definition)
      state.values["Card:size"] = "lg"
      await manager.apply(component)
      expect(driver.effect.gates.has(gate)).toBeFalse()

      theme.tokens = { Sizes: { default: "lg" } }
      await manager.apply(component)

      expect(driver.effect.gates.has(gate)).toBeTrue()
    })

    it("then drops the subscriptions of an attach that settles after the component was removed", async () => {
      const { manager, state } = createSubject([createEntrySource("dictionary", { "Labels.primary": "primary" })])
      const { definition } = createConditionalStyle("Card", { value: "{variant}", is: "{@Labels.primary}" })
      const component = createComponent("Card")

      const applying = manager.applyDefinition(component, definition)
      manager.remove(component)
      await applying

      expect(state.countSubscribers("Card:variant")).toBe(0)
    })
  })
  describe("theme tokens in media queries", () => {
    function createMediaStyle(query: string): IStyleDefinition {
      return {
        name: "Card",
        dimension: {},
        rules: [stringifyRuleKey([{ name: "Media", args: { query } }]), ["color", "red"]],
      }
    }

    it("then resolves a theme token into the query the driver composes", async () => {
      const { manager, driver, theme } = createSubject()
      theme.tokens = { Breakpoints: { mobile: "600px" } }

      await manager.applyDefinition(createComponent("Card"), createMediaStyle("(max-width:{$Breakpoints.mobile})"))

      expect(driver.environments).toEqual(["(max-width:600px)"])
    })

    it("then follows a theme alias to its terminal value", async () => {
      const { manager, driver, theme } = createSubject()
      theme.tokens = { Breakpoints: { mobile: "{$Breakpoints.base}", base: "480px" } }

      await manager.applyDefinition(createComponent("Card"), createMediaStyle("(max-width:{$Breakpoints.mobile})"))

      expect(driver.environments).toEqual(["(max-width:480px)"])
    })

    it("then leaves an unknown token and an alias cycle as written", async () => {
      const { manager, driver, theme } = createSubject()
      theme.tokens = { A: { x: "{$A.y}", y: "{$A.x}" } }

      await manager.applyDefinition(
        createComponent("Card"),
        createMediaStyle("(max-width:{$Nope.x}) and (min-width:{$A.x})"),
      )

      expect(driver.environments).toEqual(["(max-width:{$Nope.x}) and (min-width:{$A.x})"])
    })

    it("then recomposes the rule when the theme changes and it is restyled, releasing the old one", async () => {
      const { manager, driver, theme, loader } = createSubject()
      const component = createComponent("Card")
      theme.tokens = { Breakpoints: { mobile: "600px" } }
      loader.set("Card", createMediaStyle("(max-width:{$Breakpoints.mobile})"))

      await manager.apply(component)
      theme.tokens = { Breakpoints: { mobile: "720px" } }
      await manager.apply(component)

      expect(driver.environments).toEqual(["(max-width:600px)", "(max-width:720px)"])
      expect(driver.removed.length).toBe(1)
    })

    it("then never hands a component a sibling's stale query when they share the rule", async () => {
      const { manager, driver, theme, loader } = createSubject()
      theme.tokens = { Breakpoints: { mobile: "600px" } }
      loader.set("Card", createMediaStyle("(max-width:{$Breakpoints.mobile})"))

      const first = createComponent("Card")
      const second = createComponent("Card")

      await manager.apply(first)
      await manager.apply(second)
      theme.tokens = { Breakpoints: { mobile: "720px" } }
      await manager.apply(first)
      await manager.apply(second)

      const applied = driver.effect.classesSet.slice(-2).map((id) => driver.findRule(id).conditions[0])

      expect(applied.map((condition) => (condition as { environment: string }).environment)).toEqual([
        "(max-width:720px)",
        "(max-width:720px)",
      ])
    })

    it("then does not wait for the theme when no query uses a token", async () => {
      const { manager, driver, theme } = createSubject()
      const loadTheme = spyOn(theme.manager, "loadTheme").and.callThrough()

      await manager.applyDefinition(createComponent("Card"), createMediaStyle("(max-width:600px)"))

      expect(loadTheme).not.toHaveBeenCalled()
      expect(driver.environments).toEqual(["(max-width:600px)"])
    })

    it("then composes nothing for a component removed while the theme was loading", async () => {
      const { manager, driver, theme } = createSubject()
      let release!: () => void
      const gate = new Promise<void>((r) => (release = r))
      spyOn(theme.manager, "loadTheme").and.returnValue(
        gate.then(() => ({ name: "", dimension: {}, tokens: { Breakpoints: { mobile: "600px" } } })),
      )
      const component = createComponent("Card")

      const applying = manager.applyDefinition(component, createMediaStyle("(max-width:{$Breakpoints.mobile})"))
      manager.remove(component)
      release()
      await applying

      expect(driver.rules).toEqual([])
    })
  })
  describe("dictionaries, configs and properties in media queries", () => {
    const layout = createEntrySource("config", { "Layout.mobile": "600px" })
    const labels = createEntrySource("dictionary", {
      "Labels.orient": "portrait",
      "Labels.query": "(max-width:{maxWidth}px)",
    })

    function createMediaStyle(query: string): IStyleDefinition {
      return {
        name: "Card",
        dimension: {},
        rules: [stringifyRuleKey([{ name: "Media", args: { query } }]), ["color", "red"]],
      }
    }

    const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

    it("then resolves a config entry into the query", async () => {
      const { manager, driver } = createSubject([layout])

      await manager.applyDefinition(createComponent("Card"), createMediaStyle("(max-width:{#Layout.mobile})"))

      expect(driver.environments).toEqual(["(max-width:600px)"])
    })

    it("then resolves a dictionary entry into the query", async () => {
      const { manager, driver } = createSubject([labels])

      await manager.applyDefinition(createComponent("Card"), createMediaStyle("(orientation:{@Labels.orient})"))

      expect(driver.environments).toEqual(["(orientation:portrait)"])
    })

    it("then resolves a component property into the query", async () => {
      const { manager, driver, state } = createSubject()
      state.values["Card:maxWidth"] = 600

      await manager.applyDefinition(createComponent("Card"), createMediaStyle("(max-width:{maxWidth}px)"))

      expect(driver.environments).toEqual(["(max-width:600px)"])
    })

    it("then recomposes under a new class when the property changes, swapping and releasing the old one", async () => {
      const { manager, driver, state } = createSubject()
      state.values["Card:maxWidth"] = 600

      await manager.applyDefinition(createComponent("Card"), createMediaStyle("(max-width:{maxWidth}px)"))
      const [first] = driver.effect.classesSet

      state.setValue("Card:maxWidth", 720)
      await tick()

      expect(driver.environments).toEqual(["(max-width:600px)", "(max-width:720px)"])
      expect(driver.effect.classesRemoved).toEqual([first])
      expect(driver.removed).toEqual([first])
    })

    it("then follows a property a dictionary entry interpolates", async () => {
      const { manager, driver, state } = createSubject([labels])
      state.values["Card:maxWidth"] = 600

      await manager.applyDefinition(createComponent("Card"), createMediaStyle("{@Labels.query}"))
      state.setValue("Card:maxWidth", 480)
      await tick()

      expect(driver.environments).toEqual(["(max-width:600px)", "(max-width:480px)"])
    })

    it("then leaves the rule and its class untouched when the resolved query is unchanged", async () => {
      const { manager, driver, state } = createSubject()
      state.values["Card:maxWidth"] = 600

      await manager.applyDefinition(createComponent("Card"), createMediaStyle("(max-width:{maxWidth}px)"))
      state.setValue("Card:maxWidth", 600)
      await tick()

      expect(driver.rules.length).toBe(1)
      expect(driver.effect.classesSet.length).toBe(1)
      expect(driver.effect.classesRemoved).toEqual([])
      expect(driver.removed).toEqual([])
    })

    it("then shares one rule between instances whose queries resolve alike, and splits those that differ", async () => {
      const { manager, driver, state } = createSubject()
      state.values["a:maxWidth"] = 600
      state.values["b:maxWidth"] = 600
      state.values["c:maxWidth"] = 720

      for (const name of ["a", "b", "c"]) {
        await manager.applyDefinition(
          asComponent(createComponentTree("Card", name)),
          createMediaStyle("(max-width:{maxWidth}px)"),
        )
      }

      expect(driver.environments).toEqual(["(max-width:600px)", "(max-width:720px)"])
    })

    it("then leaves an unset property as written, so the rule never applies", async () => {
      const { manager, driver } = createSubject()

      await manager.applyDefinition(createComponent("Card"), createMediaStyle("(max-width:{maxWidth}px)"))

      expect(driver.environments).toEqual(["(max-width:{maxWidth}px)"])
    })

    it("then stops following the property once the styling is removed", async () => {
      const { manager, driver, state } = createSubject()
      const component = createComponent("Card")
      state.values["Card:maxWidth"] = 600

      await manager.applyDefinition(component, createMediaStyle("(max-width:{maxWidth}px)"))
      manager.remove(component)
      state.setValue("Card:maxWidth", 720)
      await tick()

      expect(driver.rules.length).toBe(1)
      expect(state.countSubscribers("Card:maxWidth")).toBe(0)
    })
  })
})
