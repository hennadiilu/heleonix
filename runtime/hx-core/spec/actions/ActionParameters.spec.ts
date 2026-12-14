import { types } from "node:util"
import { joinFQPropertyName } from "@heleonix/hx-language"
import { ActionParameters } from "../../src/actions/ActionParameters"
import { StateManager } from "../../src/state/StateManager"

const fq = (property: string): string => joinFQPropertyName("Page", property)
const target = (property: string): string => joinFQPropertyName("Execute", property)

interface User {
  name: string
  tags: string[]
  address?: { city: string }
}

describe("ActionParameters", () => {
  let state: StateManager
  let isLive: boolean
  let parameters: ActionParameters
  let values: Record<string, unknown>

  function watch(path: string): unknown[] {
    const seen: unknown[] = []

    state.changed.on(fq(path), (_fq, value) => seen.push(value))

    return seen
  }

  beforeEach(() => {
    state = new StateManager()
    isLive = true

    state.setValue(fq("user"), { name: "a", tags: ["x"] })
    state.setValue(fq("count"), 1)

    for (const name of ["user", "count", "items"]) {
      state.bind(target(name), fq(name))
    }

    state.setValue(target("id"), 7)

    parameters = new ActionParameters(
      state,
      "Save",
      new Map(["user", "count", "items", "id"].map((name) => [name, target(name)])),
      new Set(["user", "count", "items"]),
      () => isLive,
    )
    values = parameters.values
  })

  describe("when read", () => {
    it("then reads each parameter as the value bound to it now", () => {
      expect(values.count).toBe(1)
      expect(values.id).toBe(7)

      state.setValue(fq("count"), 2)

      expect(values.count).toBe(2)
    })

    it("then hands an object out as a view, the same one each time", () => {
      const user = values.user as User

      expect(types.isProxy(user)).toBeTrue()
      expect(values.user).toBe(user)
      expect(user.name).toBe("a")
      expect(types.isProxy(user.tags)).toBeTrue()
    })

    it("then reads as plain data: keys, spread, JSON, arrays and their methods", () => {
      const user = values.user as User

      expect(Object.keys(values).sort()).toEqual(["count", "id", "items", "user"])
      expect(Object.keys(user)).toEqual(["name", "tags"])
      expect({ ...user, tags: [...user.tags] }).toEqual({ name: "a", tags: ["x"] })
      expect(JSON.stringify(user)).toBe(`{"name":"a","tags":["x"]}`)
      expect(Array.isArray(user.tags)).toBeTrue()
      expect(user.tags.length).toBe(1)
      expect(user.tags.map((tag) => tag.toUpperCase())).toEqual(["X"])
      expect([...user.tags]).toEqual(["x"])
      expect("name" in user).toBeTrue()
      expect("missing" in values).toBeFalse()
    })
  })

  describe("when written", () => {
    it("then writes a parameter through its binding once the stretch of the run is written", () => {
      const seen = watch("count")

      values.count = 5

      expect(values.count).toBe(5)
      expect(state.getValue(fq("count"))).toBe(1)

      parameters.flush()

      expect(state.getValue(fq("count"))).toBe(5)
      expect(seen).toEqual([5])
    })

    it("then writes what one stretch wrote as one write of each parameter, every object along a path copied once", () => {
      const seen = watch("user")
      const user = values.user as User

      user.name = "b"
      user.tags.push("y")
      user.tags.push("z")
      user.tags[0] = "w"
      parameters.flush()

      expect(seen.length).toBe(1)
      expect(state.getValue(fq("user"))).toEqual({ name: "b", tags: ["w", "y", "z"] })
    })

    it("then writes the stretch on its own once it ends", async () => {
      values.count = 5

      await Promise.resolve()

      expect(state.getValue(fq("count"))).toBe(5)
    })

    it("then writes the stretch before reading a parameter it did not write, which may stand for the same state", () => {
      values.count = 5

      expect(values.id).toBe(7)
      expect(state.getValue(fq("count"))).toBe(5)
    })

    it("then writes a field of a nested object as a new object, leaving the old one as it was", () => {
      const old = state.getValue(fq("user"))
      const seen = watch("user.name")

      ;(values.user as User).name = "b"
      parameters.flush()

      expect(state.getValue(fq("user"))).toEqual({ name: "b", tags: ["x"] })
      expect(old).toEqual({ name: "a", tags: ["x"] })
      expect(seen).toEqual(["b"])
    })

    it("then writes an array item, the length and a deleted field", () => {
      const user = values.user as User

      user.tags[1] = "y"
      parameters.flush()

      expect(state.getValue(fq("user.tags"))).toEqual(["x", "y"])

      user.tags.length = 1
      parameters.flush()

      expect(state.getValue(fq("user.tags"))).toEqual(["x"])

      user.address = { city: "Kyiv" }
      delete user.address
      parameters.flush()

      expect(state.getValue(fq("user"))).toEqual({ name: "a", tags: ["x"] })
    })

    it("then runs a method changing an array on its copy, written with the stretch", () => {
      const tags = (values.user as User).tags
      const seen = watch("user.tags")

      expect(tags.push("z", "y")).toBe(3)
      expect(tags.sort()).toBe(tags)
      parameters.flush()

      expect(seen.length).toBe(1)
      expect(state.getValue(fq("user.tags"))).toEqual(["x", "y", "z"])
      expect(tags.splice(0, 1)).toEqual(["x"])
      expect(tags.pop()).toBe("z")
      parameters.flush()

      expect(state.getValue(fq("user.tags"))).toEqual(["y"])
    })

    it("then writes the data a view shows, never the view", () => {
      values.items = [values.user, { owner: values.user }]
      parameters.flush()

      const items = state.getValue(fq("items")) as [User, { owner: User }]

      expect(types.isProxy(items[0])).toBeFalse()
      expect(types.isProxy(items[1].owner)).toBeFalse()
      expect(items[0]).toEqual({ name: "a", tags: ["x"] })
    })

    it("then drops a write to a parameter it was not given", () => {
      values.missing = 1

      expect(values.missing).toBeUndefined()
      expect("missing" in values).toBeFalse()
    })

    it("then refuses a write to a parameter not bound to a state path", () => {
      expect(() => (values.id = 8)).toThrowMatching((e: { code?: string }) => e.code === "HX_CORE_0701")
      expect(state.getValue(target("id"))).toBe(7)
    })
  })

  describe("given an array of objects", () => {
    interface Item {
      n: number
    }

    let first: Item
    let second: Item

    beforeEach(() => {
      first = { n: 1 }
      second = { n: 2 }
      state.setValue(fq("items"), [first, second])
    })

    it("then returns what a method reading it returns as a copy of the run's own, changing nothing until written", () => {
      const copy = (values.items as Item[]).slice()

      copy[0].n = 5
      ;[copy[0], copy[1]] = [copy[1], copy[0]]
      parameters.flush()

      expect(state.getValue(fq("items"))).toEqual([{ n: 1 }, { n: 2 }])

      values.items = copy
      parameters.flush()

      expect(state.getValue(fq("items"))).toEqual([{ n: 2 }, { n: 5 }])
      expect(first).toEqual({ n: 1 })
    })

    it("then keeps a copy written back apart from state, changing it again changing a copy of it", () => {
      const copy = (values.items as Item[]).slice()

      values.items = copy
      parameters.flush()
      copy.push({ n: 3 })
      copy[0].n = 9

      expect(state.getValue(fq("items"))).toEqual([{ n: 1 }, { n: 2 }])
    })

    it("then hands each item to a callback as a view of its path, a write into it a write of state", () => {
      const items = values.items as Item[]

      items.forEach((item) => (item.n += 10))

      expect(items.map((item) => item.n)).toEqual([11, 12])
      expect(items.filter((item) => item.n > 11).length).toBe(1)
      expect(items.find((item) => item.n === 12)).toBe(items[1])
      expect(items.indexOf(items[1])).toBe(1)

      parameters.flush()

      expect(state.getValue(fq("items"))).toEqual([{ n: 11 }, { n: 12 }])
      expect(first).toEqual({ n: 1 })
    })

    it("then copies an item once however often one stretch writes it, and anew in the next stretch", () => {
      const items = values.items as Item[]

      items[0].n = 5
      items[0].n = 6
      items[1].n = 7
      parameters.flush()

      const written = state.getValue(fq("items")) as Item[]

      items[0].n = 8
      parameters.flush()

      expect(written).toEqual([{ n: 6 }, { n: 7 }])
      expect(state.getValue(fq("items"))).toEqual([{ n: 8 }, { n: 7 }])
      expect(first).toEqual({ n: 1 })
    })

    it("then writes through a view held on into whatever its path holds now", () => {
      const items = values.items as Item[]
      const held = items[0]

      held.n = 5
      items[0] = { n: 9 }
      held.n += 1
      parameters.flush()

      expect(state.getValue(fq("items"))).toEqual([{ n: 10 }, { n: 2 }])
    })

    it("then reads a view held on anew once state changed its path", () => {
      const items = values.items as Item[]
      const held = items[0]

      expect(held.n).toBe(1)

      state.setValue(fq("items"), [{ n: 4 }])

      expect(held.n).toBe(4)
      expect(items.length).toBe(1)
      expect(items[1]).toBeUndefined()
    })

    it("then reads an item only by its index, the same view each time", () => {
      const items = values.items as Record<string, Item>

      expect(items["1"]).toBe(items[1])
      expect(items["01"]).toBeUndefined()
      expect(items["1.0"]).toBeUndefined()
      expect(Object.getOwnPropertyDescriptor(items, "0")?.value).toBe(items[0])
    })

    it("then copies the array once however often one stretch changes it", () => {
      const seen = watch("items")
      const items = values.items as Item[]

      for (let i = 0; i < 100; i++) {
        items.push({ n: i })
      }

      parameters.flush()

      expect(seen.length).toBe(1)
      expect((state.getValue(fq("items")) as Item[]).length).toBe(102)
    })

    describe("when read raw", () => {
      it("then returns the data state holds, frozen in a development build", () => {
        const raw = ActionParameters.getRaw(values.items) as Item[]

        expect(raw).toBe(state.getValue(fq("items")) as Item[])
        expect(raw[0]).toBe(first)
        expect(types.isProxy(raw)).toBeFalse()
        expect(Object.isFrozen(raw)).toBeTrue()
        expect(Object.isFrozen(first)).toBeTrue()
      })

      it("then returns the run's own writes, copying what a later write changes rather than what it returned", () => {
        const items = values.items as Item[]

        items[0].n = 5

        const raw = ActionParameters.getRaw(items) as Item[]

        items[0].n = 6
        items.push({ n: 3 })
        parameters.flush()

        expect(raw).toEqual([{ n: 5 }, { n: 2 }])
        expect(state.getValue(fq("items"))).toEqual([{ n: 6 }, { n: 2 }, { n: 3 }])
      })

      it("then writes what is assigned from it as it is", () => {
        const raw = ActionParameters.getRaw(values.items) as Item[]
        const sorted = raw.toSorted((a, b) => b.n - a.n)

        values.items = sorted
        parameters.flush()

        expect(state.getValue(fq("items"))).toBe(sorted)
        expect(sorted[0]).toBe(second)
      })

      it("then returns a value that is no view as it is, and the parameters as plain data", () => {
        const local = { n: 1 }

        expect(ActionParameters.getRaw(3)).toBe(3)
        expect(ActionParameters.getRaw(local)).toBe(local)
        expect(Object.isFrozen(local)).toBeFalse()
        expect(ActionParameters.getRaw(values)).toEqual({
          user: { name: "a", tags: ["x"] },
          count: 1,
          items: [first, second],
          id: 7,
        })
      })
    })
  })

  describe("when closed", () => {
    it("then reads the values it ended with and drops writes", () => {
      parameters.close()
      state.setValue(fq("count"), 9)

      values.count = 3
      ;(values.user as User).name = "b"

      expect(values.count).toBe(1)
      expect((values.user as User).name).toBe("a")
      expect(state.getValue(fq("count"))).toBe(9)
    })
  })

  describe("when its Execute is no longer live", () => {
    it("then reads the values it last saw and drops writes, though state was cleared", () => {
      expect(values.count).toBe(1)

      isLive = false
      state.clear()

      values.count = 3

      expect(values.count).toBe(1)
      expect(state.getValue(fq("count"))).toBeUndefined()
    })

    it("then reads a view held on as last seen, dropping what the stretch wrote", () => {
      const user = values.user as User

      user.name = "b"

      expect(user.name).toBe("b")

      isLive = false

      expect(user.name).toBe("a")
    })
  })
})
