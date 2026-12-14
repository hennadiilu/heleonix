import { ActionProvider } from "../src/actions/ActionProvider"
import { Binder } from "../src/bindings/Binder"
import { ComponentManager } from "../src/components/ComponentManager"
import { ConverterProvider } from "../src/converters/ConverterProvider"
import { ServiceProvider } from "../src/services/ServiceProvider"
import { StateManager } from "../src/state/StateManager"
import { EventEmitter } from "../src/common/EventEmitter"
import type { IActionContext, IConverterContext } from "@heleonix/hx-core"

describe("restart teardown", () => {
  describe("StateManager.clear", () => {
    it("then drops values, so a restarted application reads nothing from the previous run", () => {
      const state = new StateManager()

      state.setValue("App.Card:title", "before")
      expect(state.getValue("App.Card:title")).toBe("before")

      state.clear()

      expect(state.getValue("App.Card:title")).toBeUndefined()
    })

    it("then drops subscriptions, so a stale handler never hears the next run", () => {
      const state = new StateManager()
      let calls = 0

      state.changed.on("App.Card:title", () => {
        calls += 1
      })

      state.setValue("App.Card:title", "a")
      expect(calls).toBe(1)

      state.clear()
      state.setValue("App.Card:title", "b")

      expect(calls).toBe(1)
    })

    it("then still accepts values after clearing, so the store is reusable", () => {
      const state = new StateManager()

      state.setValue("App.Card:title", "before")
      state.clear()
      state.setValue("App.Card:title", "after")

      expect(state.getValue("App.Card:title")).toBe("after")
    })
  })

  describe("Binder, given the state cleared", () => {
    it("then has dropped every binding with the nodes holding them, so the next run rebinds from scratch", () => {
      const state = new StateManager()
      const binder = new Binder(state, { evaluate: () => undefined } as never)

      void binder.bind("App.Form.Card:title", { type: "literal", value: '"outer"' } as never, "App")

      state.clear()

      void binder.bind("App.Form.Card:title", { type: "literal", value: '"inner"' } as never, "App.Form")

      expect(state.getValue("App.Form.Card:title")).toBe("inner")
    })
  })

  describe("ConverterProvider.clear", () => {
    it("then constructs a fresh converter after clearing, not the previous run's instance", () => {
      class Truncate {
        public readonly context: IConverterContext

        public constructor(context: IConverterContext) {
          this.context = context
        }

        public format(value: unknown): unknown {
          return value
        }
      }

      const converters = new ConverterProvider(
        new Map([["Truncate", Truncate as never]]),
        () => ({}) as IConverterContext,
      )

      const first = converters.get("Truncate")
      expect(converters.get("Truncate")).toBe(first)

      converters.clear()

      expect(converters.get("Truncate")).not.toBe(first)
    })
  })

  describe("ComponentManager.clear", () => {
    it("then resets the anonymous counter, so a restarted run names components identically", () => {
      const manager = new ComponentManager(
        { loadDefinition: () => Promise.resolve(undefined), findLoadedDefinition: () => undefined } as never,
        { changed: { on: () => {}, off: () => {} } } as never,
        {} as never,
        new Map(),
        () => ({}) as never,
        undefined,
      )

      const readCounter = (): number =>
        (manager as unknown as { anonymousComponentCounter: number }).anonymousComponentCounter

      ;(manager as unknown as { anonymousComponentCounter: number }).anonymousComponentCounter = 7

      manager.clear()

      expect(readCounter()).toBe(0)
    })
  })

  describe("emitter clear", () => {
    it("then drops every handler of an EventEmitter", () => {
      const emitter = new EventEmitter<() => void>()
      let calls = 0

      emitter.on(() => {
        calls += 1
      })
      emitter.emit()
      expect(calls).toBe(1)

      emitter.clear()
      emitter.emit()

      expect(calls).toBe(1)
    })

    it("then drops every change handler across all paths", () => {
      const state = new StateManager()
      let calls = 0
      const handler = (): void => {
        calls += 1
      }

      state.changed.on("App:a", handler)
      state.changed.on("App:b", handler)
      state.setValue("App:a", 1)
      expect(calls).toBe(1)

      state.clear()
      state.setValue("App:a", 2)
      state.setValue("App:b", 2)

      expect(calls).toBe(1)
    })
  })

  describe("ActionProvider.clear", () => {
    it("then constructs a fresh action after clearing, not the previous run's instance", () => {
      class Submit {
        public execute(): Promise<void> {
          return Promise.resolve()
        }
      }

      const actions = new ActionProvider(new Map([["Submit", Submit as never]]), {} as IActionContext)

      const first = actions.get("Submit")
      expect(actions.get("Submit")).toBe(first)

      actions.clear()

      expect(actions.get("Submit")).not.toBe(first)
    })
  })

  describe("ServiceProvider.clear", () => {
    it("then constructs a fresh service after clearing, so a restart inherits no run state", () => {
      class Session {
        public readonly opened = Symbol("opened")
      }

      const services = new ServiceProvider(new Set([Session as never]))

      const first = services.get(Session as never)
      expect(services.get(Session as never)).toBe(first)

      services.clear()

      expect(services.get(Session as never)).not.toBe(first)
    })
  })
})
