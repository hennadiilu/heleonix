import { StateManager } from "../../src/state/StateManager"
import { joinFQPropertyName } from "@heleonix/hx-language"

function createStateManager(): StateManager {
  return new StateManager()
}

const joinFQ = (component: string, property: string): string => joinFQPropertyName(component, property)

interface Change {
  fq: string
  newValue: unknown
  oldValue: unknown
}

// Records every `changed` emission for a path so a spec can assert what fired.
function watch(state: StateManager, path: string): Change[] {
  const changes: Change[] = []

  state.changed.on(path, (emittedFq, newValue, oldValue) => changes.push({ fq: emittedFq, newValue, oldValue }))

  return changes
}

describe("StateManager", () => {
  describe("getValue / setValue", () => {
    it("then reads back a value that was written", () => {
      const state = createStateManager()

      state.setValue(joinFQ("app", "count"), 5)

      expect(state.getValue(joinFQ("app", "count"))).toBe(5)
    })

    it("then reads a nested path and its parent object", () => {
      const state = createStateManager()

      state.setValue(joinFQ("app", "user.name"), "bob")

      expect(state.getValue(joinFQ("app", "user.name"))).toBe("bob")
      expect(state.getValue(joinFQ("app", "user"))).toEqual({ name: "bob" })
    })

    it("then returns undefined for a path that was never written", () => {
      expect(createStateManager().getValue(joinFQ("app", "missing"))).toBeUndefined()
    })

    it("then does not notify when the value is unchanged (Object.is)", () => {
      const state = createStateManager()

      state.setValue(joinFQ("app", "count"), 5)
      const changes = watch(state, joinFQ("app", "count"))

      state.setValue(joinFQ("app", "count"), 5)

      expect(changes.length).toBe(0)
    })
  })

  describe("changed", () => {
    it("then notifies a leaf subscriber with new and old values", () => {
      const state = createStateManager()

      state.setValue(joinFQ("app", "count"), 1)
      const changes = watch(state, joinFQ("app", "count"))

      state.setValue(joinFQ("app", "count"), 2)

      expect(changes).toEqual([{ fq: joinFQ("app", "count"), newValue: 2, oldValue: 1 }])
    })

    it("then notifies a parent subscriber when a child changes", () => {
      const state = createStateManager()

      state.setValue(joinFQ("app", "user.name"), "bob")
      const changes = watch(state, joinFQ("app", "user"))

      state.setValue(joinFQ("app", "user.name"), "alice")

      expect(changes.length).toBe(1)
      expect(changes[0].newValue).toEqual({ name: "alice" })
    })

    it("then notifies a child subscriber when the parent object is replaced", () => {
      const state = createStateManager()

      state.setValue(joinFQ("app", "user"), { name: "bob" })
      const changes = watch(state, joinFQ("app", "user.name"))

      state.setValue(joinFQ("app", "user"), { name: "alice" })

      expect(changes).toEqual([{ fq: joinFQ("app", "user.name"), newValue: "alice", oldValue: "bob" }])
    })

    it("then stops notifying after off", () => {
      const state = createStateManager()
      const changes: unknown[] = []
      const handler = (_fq: string, value: unknown): void => void changes.push(value)

      state.changed.on(joinFQ("app", "count"), handler)
      state.setValue(joinFQ("app", "count"), 1)
      state.changed.off(joinFQ("app", "count"), handler)
      state.setValue(joinFQ("app", "count"), 2)

      expect(changes).toEqual([1])
    })
  })

  describe("bind", () => {
    it("then seeds the target from the source on bind", () => {
      const state = createStateManager()

      state.setValue(joinFQ("app", "source"), "hi")
      state.bind(joinFQ("app", "target"), joinFQ("app", "source"))

      expect(state.getValue(joinFQ("app", "target"))).toBe("hi")
    })

    it("then propagates changes both ways (symmetric alias)", () => {
      const state = createStateManager()

      state.bind(joinFQ("app", "target"), joinFQ("app", "source"))

      state.setValue(joinFQ("app", "source"), 1)
      expect(state.getValue(joinFQ("app", "target"))).toBe(1)

      state.setValue(joinFQ("app", "target"), 2)
      expect(state.getValue(joinFQ("app", "source"))).toBe(2)
    })

    it("then stops propagating after unbind", () => {
      const state = createStateManager()

      state.bind(joinFQ("app", "target"), joinFQ("app", "source"))
      state.unbind(joinFQ("app", "target"), joinFQ("app", "source"))

      state.setValue(joinFQ("app", "source"), 9)

      expect(state.getValue(joinFQ("app", "target"))).toBeUndefined()
    })
  })

  describe("emitEvent", () => {
    it("then delivers the payload to a subscriber but leaves no stored value", () => {
      const state = createStateManager()
      const seen: unknown[] = []

      state.changed.on(joinFQ("Button", "click"), (_fq, value) => void seen.push(value))

      state.emitEvent(joinFQ("Button", "click"), { x: 10 })

      expect(seen).toEqual([{ x: 10 }])
      expect(state.getValue(joinFQ("Button", "click"))).toBeUndefined()
    })
  })
})
