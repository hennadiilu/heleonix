import { ItemSizes } from "../../src/components/ItemSizes"

// Identities read position by position, as a list reads them from its items.
const by =
  (identities: readonly string[]) =>
  (index: number): string =>
    identities[index]

describe("ItemSizes", () => {
  function createSizes(fixed: number | undefined, estimate: number, count: number, identities?: string[]): ItemSizes {
    const sizes = new ItemSizes(fixed, estimate)

    sizes.arrange(count, identities && by(identities))

    return sizes
  }

  describe("given one size for every position", () => {
    it("then places each at its index times that size, measuring nothing", () => {
      const sizes = createSizes(40, 40, 10)

      expect(sizes.setSize(3, 100)).toBeFalse()
      expect(sizes.findOffset(5)).toBe(200)
      expect(sizes.findIndex(199)).toBe(4)
      expect(sizes.findIndex(10_000)).toBe(9)
      expect(sizes.findIndex(-50)).toBe(0)
    })
  })

  describe("given an estimate and measured sizes", () => {
    it("then places each after the measured sizes of those before it, the estimate standing in for the rest", () => {
      const sizes = createSizes(undefined, 50, 10)

      expect(sizes.setSize(2, 80)).toBeTrue()
      expect(sizes.setSize(2, 80)).toBeFalse()
      expect(sizes.setSize(4, 20)).toBeTrue()

      expect(sizes.findOffset(2)).toBe(100)
      expect(sizes.findOffset(3)).toBe(180)
      expect(sizes.findOffset(5)).toBe(250)
      expect(sizes.findOffset(10)).toBe(500)
      expect(sizes.readSize(4)).toBe(20)
      expect(sizes.readSize(7)).toBe(50)
      expect(sizes.findIndex(179)).toBe(2)
      expect(sizes.findIndex(180)).toBe(3)
      expect(sizes.findIndex(249)).toBe(4)
      expect(sizes.findIndex(10_000)).toBe(9)
    })

    it("then finds positions among many measured ones", () => {
      const sizes = createSizes(undefined, 10, 1000)

      for (let index = 0; index < 1000; index += 3) {
        sizes.setSize(index, 25)
      }

      let offset = 0

      for (let index = 0; index < 1000; index++) {
        expect(sizes.findOffset(index)).toBe(offset)
        expect(sizes.findIndex(offset)).toBe(index)
        offset += index % 3 === 0 ? 25 : 10
      }
    })

    it("then forgets the measured sizes once the sizes it was given change", () => {
      const sizes = createSizes(undefined, 50, 10)

      sizes.setSize(0, 80)
      sizes.configure(undefined, 60)

      expect(sizes.findOffset(1)).toBe(60)
    })
  })

  describe("given the items each position stands for", () => {
    it("then keeps a measured size with its item as the item moves", () => {
      const sizes = createSizes(undefined, 50, 4, ["a", "b", "c", "d"])

      sizes.setSize(1, 80)
      sizes.arrange(5, by(["n", "c", "d", "a", "b"]))

      expect(sizes.readSize(4)).toBe(80)
      expect(sizes.findOffset(4)).toBe(200)
      expect(sizes.findOffset(5)).toBe(280)
    })

    it("then forgets an item no longer there", () => {
      const sizes = createSizes(undefined, 50, 3, ["a", "b", "c"])

      sizes.setSize(1, 80)
      sizes.arrange(2, by(["a", "c"]))
      sizes.arrange(3, by(["a", "b", "c"]))

      expect(sizes.readSize(1)).toBe(50)
    })

    it("then keeps nothing measured by position once arranged by item, nor the other way around", () => {
      const sizes = createSizes(undefined, 50, 3)

      sizes.setSize(1, 80)
      sizes.arrange(3, by(["0", "1", "2"]))

      expect(sizes.readSize(1)).toBe(50)

      sizes.setSize(2, 90)
      sizes.arrange(3, undefined)

      expect(sizes.readSize(2)).toBe(50)
    })

    it("then forgets, arranged by position, the positions no longer there", () => {
      const sizes = createSizes(undefined, 50, 5)

      sizes.setSize(4, 80)
      sizes.arrange(3, undefined)
      sizes.arrange(5, undefined)

      expect(sizes.readSize(4)).toBe(50)
    })
  })
})
