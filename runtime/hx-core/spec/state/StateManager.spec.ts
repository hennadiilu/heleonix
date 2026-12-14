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
      expect(changes[0].oldValue).toEqual({ name: "bob" })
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

    it("then notifies a parent once when a child it writes is bound both ways", () => {
      const state = createStateManager()

      state.bind(joinFQ("app", "copy"), joinFQ("app", "user.name"))
      const changes = watch(state, joinFQ("app", "user"))

      state.setValue(joinFQ("app", "user"), { name: "bob" })

      expect(changes.length).toBe(1)
      expect(state.getValue(joinFQ("app", "copy"))).toBe("bob")
    })

    it("then still applies a different value a binding writes below a write in progress", () => {
      const state = createStateManager()

      state.bind(joinFQ("app", "relay"), joinFQ("app", "user.name"))
      state.bind(joinFQ("app", "user.alias"), joinFQ("app", "relay"))

      state.setValue(joinFQ("app", "user"), { name: "bob" })

      expect(state.getValue(joinFQ("app", "user"))).toEqual({ name: "bob", alias: "bob" })
    })

    it("then notifies a parent once when a field written below an object bound both ways comes back through it", () => {
      const state = createStateManager()

      state.setValue(joinFQ("app", "state"), { form: { name: "" } })
      state.bind(joinFQ("Form", "model"), joinFQ("app", "state.form"))
      state.bind(joinFQ("Input", "value"), joinFQ("app", "state.form.name"))
      const changes = watch(state, joinFQ("app", "state"))

      state.setValue(joinFQ("Input", "value"), "x")

      expect(changes.length).toBe(1)
      expect(state.getValue(joinFQ("Form", "model"))).toEqual({ name: "x" })
    })

    it("then changes nothing when a binding hands a path the value it already holds", () => {
      const state = createStateManager()

      state.setValue(joinFQ("app", "user"), { name: "bob" })
      state.bind(joinFQ("Card", "user"), joinFQ("app", "user"))
      state.setValue(joinFQ("Input", "value"), "bob")
      const user = state.getValue(joinFQ("app", "user"))
      const changes = [...watch(state, joinFQ("app", "user")), ...watch(state, joinFQ("Card", "user"))]

      state.bind(joinFQ("app", "user.name"), joinFQ("Input", "value"))

      expect(changes).toEqual([])
      expect(state.getValue(joinFQ("app", "user"))).toBe(user)
      expect(state.getValue(joinFQ("Card", "user"))).toBe(user)
    })
  })

  describe("bind, given a target fed by its source alone that nothing reads or watches", () => {
    it("then reads the latest value of the source once read", () => {
      const state = createStateManager()

      state.bind(joinFQ("Row", "rows"), joinFQ("List", "rows"))
      state.setValue(joinFQ("List", "rows"), [1])
      state.setValue(joinFQ("List", "rows"), [1, 2])

      expect(state.getValue(joinFQ("Row", "rows"))).toEqual([1, 2])
    })

    it("then writes inside it over the latest value, so the source keeps every change", () => {
      const state = createStateManager()

      state.setValue(joinFQ("List", "rows"), [{ label: "a" }, { label: "b" }])
      state.bind(joinFQ("Row", "rows"), joinFQ("List", "rows"))
      state.setValue(joinFQ("List", "rows"), [{ label: "a" }, { label: "b" }, { label: "c" }])
      state.setValue(joinFQ("Row", "rows.1.label"), "x")

      expect(state.getValue(joinFQ("List", "rows"))).toEqual([{ label: "a" }, { label: "x" }, { label: "c" }])
    })

    it("then keeps the last value of the source once unbound", () => {
      const state = createStateManager()

      state.retain(joinFQ("Row", "rows"))
      state.bind(joinFQ("Row", "rows"), joinFQ("List", "rows"))
      state.setValue(joinFQ("List", "rows"), 1)
      state.setValue(joinFQ("List", "rows"), 2)
      state.unbind(joinFQ("Row", "rows"), joinFQ("List", "rows"))
      state.setValue(joinFQ("List", "rows"), 3)

      expect(state.getValue(joinFQ("Row", "rows"))).toBe(2)
    })

    it("then tells a handler added later what it held before each change", () => {
      const state = createStateManager()

      state.bind(joinFQ("Row", "rows"), joinFQ("List", "rows"))
      state.setValue(joinFQ("List", "rows"), 1)
      state.setValue(joinFQ("List", "rows"), 2)
      const changes = watch(state, joinFQ("Row", "rows"))

      state.setValue(joinFQ("List", "rows"), 3)

      expect(changes).toEqual([{ fq: joinFQ("Row", "rows"), newValue: 3, oldValue: 2 }])
    })

    it("then seeds a binding made from it, or from a field of it, with the latest value", () => {
      const state = createStateManager()

      state.bind(joinFQ("Row", "user"), joinFQ("app", "user"))
      state.setValue(joinFQ("app", "user"), { name: "a" })
      state.setValue(joinFQ("app", "user"), { name: "b" })
      state.bind(joinFQ("Copy", "user"), joinFQ("Row", "user"))
      state.bind(joinFQ("Label", "text"), joinFQ("Row", "user.name"))

      expect(state.getValue(joinFQ("Copy", "user"))).toEqual({ name: "b" })
      expect(state.getValue(joinFQ("Label", "text"))).toBe("b")

      state.setValue(joinFQ("Copy", "user"), { name: "c" })

      expect(state.getValue(joinFQ("app", "user"))).toEqual({ name: "c" })
    })

    it("then still tells whoever watches a value holding it", () => {
      const state = createStateManager()

      state.bind(joinFQ("Panel", "position.x"), joinFQ("app", "x"))
      const changes = watch(state, joinFQ("Panel", "position"))

      state.setValue(joinFQ("app", "x"), 5)

      expect(changes).toEqual([{ fq: joinFQ("Panel", "position"), newValue: { x: 5 }, oldValue: undefined }])
    })
  })

  describe("isInterestedInAny", () => {
    it("then tells whether any component's own property of the name is read, as long as one is", () => {
      const state = createStateManager()
      const listener = (): void => {}

      state.emitted.on(joinFQ("Button", "click"), listener)
      state.emitted.on(joinFQ("Link", "click"), listener)
      state.changed.on(joinFQ("Form", "user.hover"), listener)

      expect(state.isInterestedInAny("click")).toBeTrue()
      expect(state.isInterestedInAny("hover")).toBeFalse()

      state.emitted.off(joinFQ("Button", "click"), listener)

      expect(state.isInterestedInAny("click")).toBeTrue()

      state.emitted.off(joinFQ("Link", "click"), listener)

      expect(state.isInterestedInAny("click")).toBeFalse()
    })

    it("then forgets every name once cleared", () => {
      const state = createStateManager()

      state.emitted.on(joinFQ("Button", "click"), () => {})
      state.clear()

      expect(state.isInterestedInAny("click")).toBeFalse()
    })
  })

  describe("bind, given a component whose last path was let go", () => {
    it("then binds its paths anew, rather than to what was let go", () => {
      const state = createStateManager()

      state.bind(joinFQ("Card", "title"), joinFQ("app", "title"))
      state.unbind(joinFQ("Card", "title"), joinFQ("app", "title"))
      state.bind(joinFQ("Card", "title"), joinFQ("app", "title"))
      const changes = watch(state, joinFQ("Card", "title"))

      state.setValue(joinFQ("app", "title"), "hi")

      expect(changes).toEqual([{ fq: joinFQ("Card", "title"), newValue: "hi", oldValue: undefined }])
      expect(state.isInterested(joinFQ("Card", "title"))).toBeTrue()
    })
  })

  describe("setValue inside an object", () => {
    it("then notifies whoever reads the field through the other end of a binding sharing the object", () => {
      const state = createStateManager()

      state.setValue(joinFQ("Page", "selected"), { name: "a" })
      state.bind(joinFQ("Form", "user"), joinFQ("Page", "selected"))
      state.bind(joinFQ("Label", "text"), joinFQ("Page", "selected.name"))
      state.bind(joinFQ("Hint", "text"), joinFQ("Form", "user.name"))
      const changes = watch(state, joinFQ("Page", "selected.name"))

      state.setValue(joinFQ("Form", "user.name"), "b")

      expect(state.getValue(joinFQ("Label", "text"))).toBe("b")
      expect(changes).toEqual([{ fq: joinFQ("Page", "selected.name"), newValue: "b", oldValue: "a" }])

      state.setValue(joinFQ("Page", "selected.name"), "c")

      expect(state.getValue(joinFQ("Hint", "text"))).toBe("c")
    })

    it("then leaves the object it was given as it was, for whoever still holds it", () => {
      const state = createStateManager()
      const user = { name: "a", tags: ["x"] }

      state.setValue(joinFQ("app", "user"), user)
      state.setValue(joinFQ("app", "user.name"), "b")
      state.setValue(joinFQ("app", "user.tags.0"), "y")

      expect(user).toEqual({ name: "a", tags: ["x"] })
      expect(state.getValue(joinFQ("app", "user"))).toEqual({ name: "b", tags: ["y"] })
      expect(Array.isArray(state.getValue(joinFQ("app", "user.tags")))).toBeTrue()
    })

    it("then keeps the objects beside the path, so only what the write changes notifies", () => {
      const state = createStateManager()
      const address = { city: "Kyiv" }

      state.setValue(joinFQ("app", "user"), { name: "a", address })
      const changes = watch(state, joinFQ("app", "user.address"))

      state.setValue(joinFQ("app", "user.name"), "b")

      expect(state.getValue(joinFQ("app", "user.address"))).toBe(address)
      expect(changes).toEqual([])
    })

    it("then changes in place an object that is not plain data", () => {
      class Point {
        public x = 1
      }

      const state = createStateManager()
      const point = new Point()

      state.setValue(joinFQ("app", "point"), point)
      state.setValue(joinFQ("app", "point.x"), 2)

      expect(state.getValue(joinFQ("app", "point"))).toBe(point)
      expect(point.x).toBe(2)
    })

    it("then drops a field it releases from a copy, leaving the object it was given as it was", () => {
      const state = createStateManager()
      const user = { name: "bob", age: 3 }

      state.setValue(joinFQ("app", "user"), user)
      state.bind(joinFQ("Label", "text"), joinFQ("app", "user.name"))
      state.unbind(joinFQ("Label", "text"), joinFQ("app", "user.name"))

      expect(user).toEqual({ name: "bob", age: 3 })
    })

    it("then leaves an object that is not plain data as it was when it releases a field of it", () => {
      class User {
        public name = "bob"
      }

      const state = createStateManager()
      const user = new User()

      state.setValue(joinFQ("app", "user"), user)
      state.bind(joinFQ("Label", "text"), joinFQ("app", "user.name"))
      state.unbind(joinFQ("Label", "text"), joinFQ("app", "user.name"))

      expect(user.name).toBe("bob")
    })
  })

  describe("emitEvent", () => {
    it("then delivers the payload to a subscriber and keeps it while subscribed", () => {
      const state = createStateManager()
      const seen: unknown[] = []
      const handler = (_fq: string, value: unknown): void => void seen.push(value)

      state.changed.on(joinFQ("Button", "click"), handler)

      state.emitEvent(joinFQ("Button", "click"), { x: 10 })

      expect(seen).toEqual([{ x: 10 }])
      expect(state.getValue(joinFQ("Button", "click"))).toEqual({ x: 10 })

      state.changed.off(joinFQ("Button", "click"), handler)

      expect(state.getValue(joinFQ("Button", "click"))).toBeUndefined()
    })

    it("then keeps no payload of an event nothing is interested in", () => {
      const state = createStateManager()

      state.emitEvent(joinFQ("Button", "click"), { x: 10 })

      expect(state.getValue(joinFQ("Button", "click"))).toBeUndefined()
    })

    it("then writes nothing into a nested target bound to a field the payload lacks", () => {
      const state = createStateManager()

      state.bind(joinFQ("Panel", "position.x"), joinFQ("Button", "click.x"))
      state.emitEvent(joinFQ("Button", "click"), { y: 20 })

      expect(state.getValue(joinFQ("Panel", "position"))).toBeUndefined()
    })

    it("then keeps the whole payload while a field of it is bound, written back to both ways", () => {
      const state = createStateManager()

      state.bind(joinFQ("app", "x"), joinFQ("Button", "click.x"))
      state.emitEvent(joinFQ("Button", "click"), { x: 10, y: 20 })
      state.setValue(joinFQ("app", "x"), 11)

      expect(state.getValue(joinFQ("Button", "click"))).toEqual({ x: 11, y: 20 })

      state.unbind(joinFQ("app", "x"), joinFQ("Button", "click.x"))

      expect(state.getValue(joinFQ("Button", "click"))).toBeUndefined()
    })

    it("then notifies a subscriber of the event once when a field it carries is captured both ways", () => {
      const state = createStateManager()
      const user = { id: 1 }

      state.bind(joinFQ("Form", "saved.id"), joinFQ("app", "savedId"))
      state.bind(joinFQ("Form", "saved.user"), joinFQ("app", "savedUser"))
      const changes = watch(state, joinFQ("Form", "saved"))
      const all = watch(state, joinFQ("Form", ""))

      state.emitEvent(joinFQ("Form", "saved"), { id: 7, user })

      expect(changes.length).toBe(1)
      expect(all.length).toBe(1)
      expect(state.getValue(joinFQ("app", "savedId"))).toBe(7)
      expect(state.getValue(joinFQ("app", "savedUser"))).toBe(user)
    })
  })

  describe("emitEvent, given payloads sharing a live object", () => {
    it("then hands each event's field read through it to a binding, though the object reads the same in both", () => {
      const state = createStateManager()
      const input = { value: "A" }

      state.bind(joinFQ("app", "name"), joinFQ("Input", "input.target.value"))
      state.emitEvent(joinFQ("Input", "input"), { target: input })

      input.value = "An"
      state.emitEvent(joinFQ("Input", "input"), { target: input })

      expect(state.getValue(joinFQ("app", "name"))).toBe("An")
    })

    it("then notifies a subscriber to such a field on each event", () => {
      const state = createStateManager()
      const input = { value: "A" }
      const seen: unknown[] = []

      state.changed.on(joinFQ("Input", "input.target.value"), (_fq, value) => seen.push(value))
      state.emitEvent(joinFQ("Input", "input"), { target: input })
      input.value = "An"
      state.emitEvent(joinFQ("Input", "input"), { target: input })

      expect(seen).toEqual(["A", "An"])
    })
  })

  describe("emitted", () => {
    it("then fires on every emit, the same payload emitted again included, as `changed` does for an event", () => {
      const state = createStateManager()
      const payload = { x: 10 }
      const emits: unknown[] = []

      state.emitted.on(joinFQ("Button", "click"), (fq, value) => void emits.push([fq, value]))
      const changes = watch(state, joinFQ("Button", "click"))

      state.emitEvent(joinFQ("Button", "click"), payload)
      state.emitEvent(joinFQ("Button", "click"), payload)

      expect(emits).toEqual([
        [joinFQ("Button", "click"), payload],
        [joinFQ("Button", "click"), payload],
      ])
      expect(changes.length).toBe(2)
    })

    it("then fires once the payload has reached every binding", () => {
      const state = createStateManager()
      const seen: unknown[] = []

      state.bind(joinFQ("app", "savedId"), joinFQ("Form", "saved.id"))
      state.emitted.on(joinFQ("Form", "saved"), () => void seen.push(state.getValue(joinFQ("app", "savedId"))))

      state.emitEvent(joinFQ("Form", "saved"), { id: 7 })

      expect(seen).toEqual([7])
    })

    it("then fires for an event emitted while another write propagates, once that write has settled", () => {
      const state = createStateManager()
      const order: string[] = []

      state.changed.on(joinFQ("app", "count"), () => {
        state.emitEvent(joinFQ("Form", "counted"), {})
        order.push("changed")
      })
      state.emitted.on(joinFQ("Form", "counted"), () => void order.push("emitted"))

      state.setValue(joinFQ("app", "count"), 1)

      expect(order).toEqual(["changed", "emitted"])
    })

    it("then is not fired by a plain write of the same path", () => {
      const state = createStateManager()
      const emits: unknown[] = []

      state.emitted.on(joinFQ("Button", "click"), (_fq, value) => void emits.push(value))

      state.setValue(joinFQ("Button", "click"), { x: 10 })

      expect(emits).toEqual([])
    })

    it("then keeps the payload while a handler listens", () => {
      const state = createStateManager()
      const handler = (): void => {}

      state.emitted.on(joinFQ("Button", "click"), handler)
      state.emitEvent(joinFQ("Button", "click"), { x: 10 })

      expect(state.getValue(joinFQ("Button", "click"))).toEqual({ x: 10 })

      state.emitted.off(joinFQ("Button", "click"), handler)

      expect(state.getValue(joinFQ("Button", "click"))).toBeUndefined()
    })
  })

  describe("given a field of an object an enclosing path holds", () => {
    it("then keeps the field in the object when its own binding goes", () => {
      const state = createStateManager()
      const user = { name: "bob", age: 3 }

      state.setValue(joinFQ("app", "user"), user)
      state.bind(joinFQ("Card", "user"), joinFQ("app", "user"))
      state.bind(joinFQ("Label", "text"), joinFQ("app", "user.name"))
      state.unbind(joinFQ("Label", "text"), joinFQ("app", "user.name"))

      expect(user).toEqual({ name: "bob", age: 3 })
      expect(state.getValue(joinFQ("Card", "user"))).toEqual({ name: "bob", age: 3 })
    })

    it("then drops the field with the object once the enclosing path goes too", () => {
      const state = createStateManager()

      state.setValue(joinFQ("app", "user"), { name: "bob" })
      state.bind(joinFQ("Card", "user"), joinFQ("app", "user"))
      state.bind(joinFQ("Label", "text"), joinFQ("app", "user.name"))
      state.unbind(joinFQ("Label", "text"), joinFQ("app", "user.name"))
      state.unbind(joinFQ("Card", "user"), joinFQ("app", "user"))

      expect(state.getValue(joinFQ("app", "user"))).toBeUndefined()
    })
  })

  describe("bind, given a source held by an object it cannot write", () => {
    it("then seeds the target without writing the seed back into its source", () => {
      const state = createStateManager()
      const native = Object.defineProperty({}, "offsetX", { get: () => 4, enumerable: true })

      state.changed.on(joinFQ("Button", "click"), () => {})
      state.emitEvent(joinFQ("Button", "click"), { native })

      expect(() => state.bind(joinFQ("Raise", "x"), joinFQ("Button", "click.native.offsetX"))).not.toThrow()
      expect(state.getValue(joinFQ("Raise", "x"))).toBe(4)
    })
  })

  describe("bind, given a source holding what the target holds already", () => {
    it("then tells no one, as writing the same value would not", () => {
      const state = createStateManager()
      const row = { label: "a" }
      const changes: unknown[] = []

      state.setValue(joinFQ("List", "items"), [row, row])
      state.bind(joinFQ("Item", "item"), joinFQ("List", "items.0"))
      state.changed.on(joinFQ("Item", "item.label"), (change) => void changes.push(change))
      state.unbind(joinFQ("Item", "item"), joinFQ("List", "items.0"))
      state.bind(joinFQ("Item", "item"), joinFQ("List", "items.1"))

      expect(changes).toEqual([])
      expect(state.getValue(joinFQ("Item", "item"))).toBe(row)

      state.setValue(joinFQ("List", "items.1.label"), "b")

      expect(state.getValue(joinFQ("Item", "item.label"))).toBe("b")
      expect(changes.length).toBe(1)
    })
  })

  describe("isInterested", () => {
    it("then tells whether anything reads the path or a path inside it", () => {
      const state = createStateManager()
      const handler = (): void => {}

      expect(state.isInterested(joinFQ("Button", "click"))).toBeFalse()

      state.changed.on(joinFQ("Button", "click.clientX"), handler)

      expect(state.isInterested(joinFQ("Button", "click"))).toBeTrue()
      expect(state.isInterested(joinFQ("Button", "input"))).toBeFalse()

      state.changed.off(joinFQ("Button", "click.clientX"), handler)
      state.emitted.on(joinFQ("Button", "click"), handler)

      expect(state.isInterested(joinFQ("Button", "click"))).toBeTrue()

      state.emitted.off(joinFQ("Button", "click"), handler)

      expect(state.isInterested(joinFQ("Button", "click"))).toBeFalse()
    })

    it("then counts bindings and retained values as interest", () => {
      const state = createStateManager()

      state.bind(joinFQ("Label", "text"), joinFQ("Button", "click.clientX"))
      state.retain(joinFQ("Card", "title"))

      expect(state.isInterested(joinFQ("Button", "click"))).toBeTrue()
      expect(state.isInterested(joinFQ("Card", "title"))).toBeTrue()

      state.unbind(joinFQ("Label", "text"), joinFQ("Button", "click.clientX"))
      state.release(joinFQ("Card", "title"))

      expect(state.isInterested(joinFQ("Button", "click"))).toBeFalse()
      expect(state.isInterested(joinFQ("Card", "title"))).toBeFalse()
    })
  })

  describe("retain / release", () => {
    it("then keeps a retained value after its last binding goes", () => {
      const state = createStateManager()

      state.retain(joinFQ("Card", "title"))
      state.setValue(joinFQ("Card", "title"), "hi")
      state.bind(joinFQ("Label", "text"), joinFQ("Card", "title"))
      state.unbind(joinFQ("Label", "text"), joinFQ("Card", "title"))

      expect(state.getValue(joinFQ("Card", "title"))).toBe("hi")
    })

    it("then drops the value once its last retain is released", () => {
      const state = createStateManager()

      state.retain(joinFQ("Card", "title"))
      state.retain(joinFQ("Card", "title"))
      state.setValue(joinFQ("Card", "title"), "hi")
      state.release(joinFQ("Card", "title"))

      expect(state.getValue(joinFQ("Card", "title"))).toBe("hi")

      state.release(joinFQ("Card", "title"))

      expect(state.getValue(joinFQ("Card", "title"))).toBeUndefined()
    })

    it("then ignores a release with no retain left", () => {
      const state = createStateManager()

      state.retain(joinFQ("Card", "title"))
      state.setValue(joinFQ("Card", "title"), "hi")
      state.bind(joinFQ("Label", "text"), joinFQ("Card", "title"))
      state.release(joinFQ("Card", "title"))
      state.release(joinFQ("Card", "title"))

      expect(state.getValue(joinFQ("Card", "title"))).toBe("hi")
    })
  })

  describe("node access", () => {
    it("then a node opened by its component and path is the node of the joined path", () => {
      const state = createStateManager()
      const node = state.openNode("Card", "title")

      state.retainNode(node)
      state.setValue(joinFQ("Card", "title"), "hi")

      expect(state.readNode(node)).toBe("hi")
      expect(state.findInterestNode(joinFQ("Card", "title"))).toBe(node)
      expect(state.openNode("Card", "label:text")).toBe(state.findInterestNode(joinFQ("Card", "label:text"), true)!)
    })

    it("then tells a node watcher which node changed, and stops once unwatched", () => {
      const state = createStateManager()
      const node = state.openNode("Card", "title")
      const seen: unknown[] = []
      const watcher = { applyNodeChange: (changed: unknown, value: unknown): number => seen.push(changed, value) }

      state.watchNode(node, watcher)
      state.setValue(joinFQ("Card", "title"), "a")
      state.unwatchNode(node, watcher)
      state.setValue(joinFQ("Card", "title"), "b")

      expect(seen).toEqual([node, "a"])
      expect(state.isInterested(joinFQ("Card", "title"))).toBeFalse()
    })

    it("then hears an event's payload at a node listened to", () => {
      const state = createStateManager()
      const node = state.openNode("Card", "save:click")
      const payloads: unknown[] = []
      const listener = (_fq: string, payload: object): number => payloads.push(payload)

      state.listenNode(node, listener)
      state.emitEvent(joinFQ("Card", "save:click"), { x: 1 })
      state.unlistenNode(node, listener)
      state.emitEvent(joinFQ("Card", "save:click"), { x: 2 })

      expect(payloads).toEqual([{ x: 1 }])
    })

    it("then reads a value at a component's path with or without a node", () => {
      const state = createStateManager()

      state.setValue(joinFQ("Card", "title"), "hi")

      expect(state.readAt("Card", "title")).toBe("hi")
      expect(state.readAt("Card", "missing")).toBeUndefined()
    })

    it("then a node held across a clear lets go of nothing in the next run", () => {
      const state = createStateManager()
      const node = state.openNode("Card", "title")

      state.retainNode(node)
      state.clear()
      state.setValue(joinFQ("Card", "title"), "next")
      state.releaseNode(node)

      expect(state.getValue(joinFQ("Card", "title"))).toBe("next")
    })

    it("then a node held across a clear lets go of nothing the next run holds at its path", () => {
      const state = createStateManager()
      const old = state.openNode("Card", "title")

      state.retainNode(old)
      state.clear()

      const next = state.openNode("Card", "title")

      state.retainNode(next)
      state.setValue(joinFQ("Card", "title"), "next")
      state.releaseNode(old)

      expect(state.getValue(joinFQ("Card", "title"))).toBe("next")
      expect(state.findInterestNodeAt("Card", "title")).toBe(next)
    })

    it("then a watched component data object reports its old value once its first property is written", () => {
      const state = createStateManager()
      const changes = watch(state, joinFQ("Card", ""))

      state.retainNode(state.openNode("Card", "title"))
      state.setValue(joinFQ("Card", "title"), "hi")

      expect(changes.length).toBe(1)
      expect(changes[0].oldValue).toBeUndefined()
      expect(changes[0].newValue).toEqual({ title: "hi" })
    })
  })

  describe("roots", () => {
    it("then reaches a component's paths below the root it opened, the same nodes its name reaches", () => {
      const state = createStateManager()
      const root = state.openRoot("Card")
      const node = state.openNodeIn(root, "user.name")

      state.retainNode(node)
      state.setValue(joinFQ("Card", "user.name"), "Ann")

      expect(state.openNode("Card", "user.name")).toBe(node)
      expect(state.findNodeIn(root, "user.name")).toBe(node)
      expect(state.findNodeIn(root, "user.missing")).toBeUndefined()
      expect(state.readIn(root, "user.name")).toBe("Ann")
      expect(state.readIn(root, "user")).toEqual({ name: "Ann" })
    })

    it("then reaches a path holding a position, and one past it, the same as by name", () => {
      const state = createStateManager()
      const root = state.openRoot("Card")
      const item = state.openNodeIn(root, "items.5")
      const label = state.openNodeIn(root, "items.5.label")

      state.retainNode(item)
      state.retainNode(label)
      state.setValue(joinFQ("Card", "items"), [0, 1, 2, 3, 4, { label: "five" }])

      expect(state.findInterestNode(joinFQ("Card", "items.5"))).toBe(item)
      expect(state.findNodeIn(root, "items.5.label")).toBe(label)
      expect(state.readIn(root, "items.5.label")).toBe("five")
    })

    it("then reaches a named control's path by its name", () => {
      const state = createStateManager()
      const root = state.openRoot("Card")

      expect(state.openNodeIn(root, "label:text")).toBe(state.openNode("Card", "label:text"))
    })

    it("then keeps the root while held, letting go of the values of its paths once nothing holds them", () => {
      const state = createStateManager()
      const root = state.openRoot("Card")
      const node = state.openNodeIn(root, "title")

      state.retainNode(node)
      state.setValue(joinFQ("Card", "title"), "hi")
      state.releaseNode(node)

      expect(state.getValue(joinFQ("Card", "title"))).toBeUndefined()
      expect(state.openRoot("Card")).toBe(root)

      state.closeRoot(root)
      state.closeRoot(root)

      expect(state.openRoot("Card")).not.toBe(root)
    })
  })

  describe("given several fields of one object", () => {
    it("then finds each field's node however many there are, and keeps the rest when one goes", () => {
      const state = createStateManager()
      const fields = Array.from({ length: 12 }, (_, index) => `item.f${index}`)
      const nodes = fields.map((field) => state.openNode("Row", field))

      nodes.forEach((node) => state.retainNode(node))
      fields.forEach((field, index) => state.setValue(joinFQ("Row", field), index))

      for (let count = fields.length; count > 0; count--) {
        expect(fields.slice(0, count).map((field) => state.findInterestNode(joinFQ("Row", field)))).toEqual(
          nodes.slice(0, count),
        )
        expect(state.readNode(nodes[count - 1])).toBe(count - 1)

        state.releaseNode(nodes[count - 1])
      }

      expect(state.isInterested(joinFQ("Row", "item"))).toBeFalse()
    })
  })

  describe("given several watchers of one path", () => {
    function createWatchers(count: number): {
      state: StateManager
      node: ReturnType<StateManager["openNode"]>
      seen: string[]
      watchers: { name: string; applyNodeChange: () => void }[]
    } {
      const state = createStateManager()
      const node = state.openNode("Card", "title")
      const seen: string[] = []
      const watchers = Array.from({ length: count }, (_, index) => ({
        name: `w${index}`,
        applyNodeChange: () => void seen.push(`w${index}`),
      }))

      watchers.forEach((watcher) => state.watchNode(node, watcher))

      return { state, node, seen, watchers }
    }

    for (const count of [3, 12]) {
      it(`then tells each of ${count} once per change, in the order they came`, () => {
        const { state, seen, watchers } = createWatchers(count)

        state.setValue(joinFQ("Card", "title"), "a")

        expect(seen).toEqual(watchers.map((watcher) => watcher.name))
      })

      it(`then, of ${count}, tells none removed while the others are told, and one added after the rest`, () => {
        const { state, node, seen, watchers } = createWatchers(count)
        const added = { applyNodeChange: () => void seen.push("added") }

        watchers[0].applyNodeChange = () => {
          seen.push("w0")
          state.unwatchNode(node, watchers[1])
          state.watchNode(node, added)
        }
        state.setValue(joinFQ("Card", "title"), "a")

        expect(seen).toEqual(["w0", ...watchers.slice(2).map((watcher) => watcher.name), "added"])
      })
    }

    it("then stops telling each one unwatched, down to none", () => {
      const { state, node, seen, watchers } = createWatchers(3)

      state.unwatchNode(node, watchers[1])
      state.setValue(joinFQ("Card", "title"), "a")
      state.unwatchNode(node, watchers[0])
      state.unwatchNode(node, watchers[2])
      state.setValue(joinFQ("Card", "title"), "b")

      expect(seen).toEqual(["w0", "w2"])
      expect(state.isInterested(joinFQ("Card", "title"))).toBeFalse()
    })
  })
})
