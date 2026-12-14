import type { IBindingScope, IStyleDriver, IStyleEffect, IStyleRule } from "@heleonix/hx-core"
import { PulseQualifier, StyleQualifier } from "@heleonix/hx-core"
import type { IBindingExpression, IQualifierUsage } from "@heleonix/hx-language"
import { stringifyRuleKey } from "@heleonix/hx-language"
import { OnRaisingQualifier } from "../../../src/styling/qualifiers/OnRaisingQualifier"
import { OnUpdatingQualifier } from "../../../src/styling/qualifiers/OnUpdatingQualifier"
import { QualifierProvider } from "../../../src/styling/qualifiers/QualifierProvider"
import { composeQualifiers } from "../../../src/composition/composeQualifiers"
import { FakeEffect, FakeState, createStyleManager, getComponent } from "../styleManagerFakes"

class FakeScope implements IBindingScope {
  public readonly events = new Map<string, Set<() => void>>()

  public readonly paths = new Map<string, Set<() => void>>()

  public subscribed: IBindingExpression[] = []

  public resolve(): unknown {
    return undefined
  }

  public subscribe(binding: IBindingExpression, handler: () => void): () => void {
    this.subscribed.push(binding)

    return this.add(this.paths, binding.value, handler)
  }

  public listen(event: string, handler: () => void): () => void {
    return this.add(this.events, event, handler)
  }

  public raise(event: string): void {
    this.events.get(event)?.forEach((handler) => handler())
  }

  public change(path: string): void {
    this.paths.get(path)?.forEach((handler) => handler())
  }

  private add(map: Map<string, Set<() => void>>, key: string, handler: () => void): () => void {
    const handlers = map.get(key) ?? new Set()

    handlers.add(handler)
    map.set(key, handlers)

    return () => handlers.delete(handler)
  }
}

class FakeDriver implements IStyleDriver {
  public readonly rules: IStyleRule[] = []

  public readonly effect = new FakeEffect()

  public insertRule(rule: IStyleRule): void {
    this.rules.push(rule)
  }
  public remove(): void {}
  public createEffect(): IStyleEffect {
    return this.effect
  }
}

function findGate(qualifier: StyleQualifier, usage: IQualifierUsage): string {
  return (qualifier.build!(usage) as { gate: string }).gate
}

describe("OnRaisingQualifier", () => {
  const qualifier = new OnRaisingQualifier()
  const usage: IQualifierUsage = { name: "OnRaising", args: { event: "save:click" } }

  it("then gates its rules behind the attribute it pulses", async () => {
    const scope = new FakeScope()
    const effect = new FakeEffect()

    await qualifier.attach(usage, scope, effect)
    scope.raise("save:click")

    expect(effect.pulses).toEqual([findGate(qualifier, usage)])
  })

  it("then pulses on every raise, leaving one pulse per frame to the effect", async () => {
    const scope = new FakeScope()
    const effect = new FakeEffect()

    await qualifier.attach(usage, scope, effect)
    scope.raise("save:click")
    scope.raise("save:click")
    scope.raise("other")

    expect(effect.pulses.length).toBe(2)
  })

  it("then stops listening once disposed, leaving a pulse in play to end on its own", async () => {
    const scope = new FakeScope()
    const effect = new FakeEffect()
    const attached = await qualifier.attach(usage, scope, effect)

    attached.dispose()
    scope.raise("save:click")

    expect(effect.pulses).toEqual([])
    expect(effect.gates.size).toBe(0)
    expect(scope.events.get("save:click")!.size).toBe(0)
  })

  it("then fails on text that is not an event path", () => {
    expect(() =>
      qualifier.attach({ name: "OnRaising", args: { event: "save click" } }, new FakeScope(), new FakeEffect()),
    ).toThrowMatching((error: Error & { code?: string }) => error.code === "HX_CORE_1100")
  })

  it("then gives different events different gates", () => {
    expect(qualifier.build({ name: "OnRaising", args: { event: "a:click" } })).not.toEqual(
      qualifier.build({ name: "OnRaising", args: { event: "b:click" } }),
    )
  })
})

describe("OnUpdatingQualifier", () => {
  const qualifier = new OnUpdatingQualifier()
  const usage: IQualifierUsage = { name: "OnUpdating", args: { property: "card:title" } }

  it("then pulses each time the property changes, read as a state binding", async () => {
    const scope = new FakeScope()
    const effect = new FakeEffect()

    await qualifier.attach(usage, scope, effect)
    scope.change("card:title")

    expect(scope.subscribed).toEqual([{ type: "state", value: "card:title" }])
    expect(effect.pulses).toEqual([findGate(qualifier, usage)])
  })

  it("then does not pulse for the initial value", async () => {
    const effect = new FakeEffect()

    await qualifier.attach(usage, new FakeScope(), effect)

    expect(effect.pulses).toEqual([])
  })

  it("then waits for a subscription that settles later", async () => {
    const scope = new FakeScope()
    const effect = new FakeEffect()
    const subscribe = scope.subscribe.bind(scope)

    scope.subscribe = (binding, handler) => Promise.resolve(subscribe(binding, handler)) as never

    const attached = await qualifier.attach(usage, scope, effect)

    scope.change("card:title")
    attached.dispose()
    scope.change("card:title")

    expect(effect.pulses.length).toBe(1)
  })

  it("then fails on text that is not a property path", () => {
    expect(() =>
      qualifier.attach({ name: "OnUpdating", args: { property: "card:" } }, new FakeScope(), new FakeEffect()),
    ).toThrowMatching((error: Error & { code?: string }) => error.code === "HX_CORE_1101")
  })
})

describe("PulseQualifier", () => {
  class OnPingQualifier extends PulseQualifier<{ channel: string }> {
    public static readonly hxName = "OnPing"

    public readonly pings = new Set<() => void>()

    protected observe(_usage: IQualifierUsage, _scope: IBindingScope, pulse: () => void): () => void {
      this.pings.add(pulse)

      return () => this.pings.delete(pulse)
    }
  }

  it("then lets a consumer pulse on anything it observes", async () => {
    const qualifier = new OnPingQualifier()
    const usage: IQualifierUsage = { name: "OnPing", args: { channel: "a" } }
    const effect = new FakeEffect()
    const attached = await qualifier.attach(usage, new FakeScope(), effect)

    qualifier.pings.forEach((ping) => ping())
    attached.dispose()

    expect(effect.pulses).toEqual([findGate(qualifier, usage)])
    expect(qualifier.pings.size).toBe(0)
  })
})

describe("pulse qualifiers in a style", () => {
  function createSubject(): { state: FakeState; driver: FakeDriver; apply: (key: string) => Promise<void> } {
    const state = new FakeState()
    const driver = new FakeDriver()
    const manager = createStyleManager({
      driver,
      state,
      qualifiers: new QualifierProvider(
        new Map<string, StyleQualifier>([
          ["OnRaising", new OnRaisingQualifier()],
          ["OnUpdating", new OnUpdatingQualifier()],
        ]),
      ),
    })

    return {
      state,
      driver,
      apply: (key) =>
        manager.applyDefinition(getComponent("Form"), {
          name: "Form",
          dimension: {},
          rules: [key, ["animation", "pop 200ms"]],
        }),
    }
  }

  it("then pulses on an event a control of the styled component's template raises", async () => {
    const { state, driver, apply } = createSubject()

    await apply(stringifyRuleKey([{ name: "OnRaising", args: { event: "save:click" } }]))
    state.raise("Form.save:click")

    expect(driver.effect.pulses.length).toBe(1)
    expect(driver.rules[0].conditions.length).toBe(1)
  })

  it("then pulses on a change of the styled component's own property", async () => {
    const { state, driver, apply } = createSubject()

    await apply(stringifyRuleKey([{ name: "OnUpdating", args: { property: "count" } }]))
    state.setValue("Form:count", 1)

    expect(driver.effect.pulses.length).toBe(1)
  })

  it("then stops listening once the style is removed", async () => {
    const { state, apply } = createSubject()

    await apply(stringifyRuleKey([{ name: "OnRaising", args: { event: "saved" } }]))
    expect(state.countListeners("Form:saved")).toBe(1)

    await apply(stringifyRuleKey([{ name: "OnUpdating", args: { property: "count" } }]))
    expect(state.countListeners("Form:saved")).toBe(0)
  })

  it("then leaves a pulse asked for to the effect when the style is re-applied right after", async () => {
    const { state, driver, apply } = createSubject()
    const key = stringifyRuleKey([{ name: "OnRaising", args: { event: "save:click" } }])

    await apply(key)
    state.raise("Form.save:click")
    await apply(key)
    state.raise("Form.save:click")

    expect(driver.effect.pulses.length).toBe(2)
    expect(driver.effect.gates.size).toBe(0)
  })

  it("then ships both registered by default", () => {
    const qualifiers = composeQualifiers({} as never)

    expect(qualifiers.get("OnRaising")).toBeInstanceOf(OnRaisingQualifier)
    expect(qualifiers.get("OnUpdating")).toBeInstanceOf(OnUpdatingQualifier)
  })
})
