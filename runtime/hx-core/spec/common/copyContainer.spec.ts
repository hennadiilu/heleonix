import { copyContainer } from "../../src/common/copyContainer"

describe("copyContainer", () => {
  describe("given an array", () => {
    it("then returns a new array of the same items", () => {
      const item = { id: 1 }
      const array = [item, 2]

      const copy = copyContainer(array as unknown as Record<string, unknown>) as unknown as unknown[]

      expect(Array.isArray(copy)).toBeTrue()
      expect(copy).not.toBe(array)
      expect(copy).toEqual(array)
      expect(copy[0]).toBe(item)
    })
  })

  describe("given a plain object", () => {
    it("then returns a new plain object holding the same values", () => {
      const address = { city: "Kyiv" }
      const user = { name: "bob", address }

      const copy = copyContainer(user)

      expect(copy).not.toBe(user)
      expect(copy).toEqual(user)
      expect(copy.address).toBe(address)
      expect(Object.getPrototypeOf(copy)).toBe(Object.prototype)
    })

    it("then keeps a `__proto__` key from JSON as a field, not as the copy's prototype", () => {
      const user = JSON.parse('{"name":"bob","__proto__":{"admin":true}}') as Record<string, unknown>

      const copy = copyContainer(user)

      expect(Object.getPrototypeOf(copy)).toBe(Object.prototype)
      expect(Object.hasOwn(copy, "__proto__")).toBeTrue()
      expect(copy.admin).toBeUndefined()
    })

    it("then copies its enumerable symbol keys", () => {
      const tag = Symbol("tag")
      const user = { name: "bob", [tag]: "vip" }

      const copy = copyContainer(user) as Record<PropertyKey, unknown>

      expect(copy[tag]).toBe("vip")
    })
  })

  describe("given a large object", () => {
    it("then copies every key, its enumerable symbol keys and its `__proto__` key in order", () => {
      const tag = Symbol("tag")
      const byId = JSON.parse(
        JSON.stringify(Object.fromEntries(Array.from({ length: 500 }, (_, i) => [`id-${i}`, { i }]))).replace(
          /^\{/,
          '{"__proto__":{"admin":true},',
        ),
      ) as Record<PropertyKey, unknown>

      byId[tag] = "index"

      const copy = copyContainer(byId as Record<string, unknown>) as Record<PropertyKey, unknown>

      expect(Object.keys(copy)).toEqual(Object.keys(byId))
      expect(copy["id-499"]).toBe(byId["id-499"])
      expect(copy[tag]).toBe("index")
      expect(Object.hasOwn(copy, "__proto__")).toBeTrue()
      expect(Object.getPrototypeOf(copy)).toBe(Object.prototype)
    })
  })

  describe("given an object of no prototype", () => {
    it("then returns an object of no prototype holding the same values", () => {
      const dictionary = Object.assign(Object.create(null) as Record<string, unknown>, { a: 1, b: 2 })

      const copy = copyContainer(dictionary)

      expect(Object.getPrototypeOf(copy)).toBeNull()
      expect({ ...copy }).toEqual({ a: 1, b: 2 })
    })
  })
})
