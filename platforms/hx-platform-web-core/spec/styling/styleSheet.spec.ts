import { WebStyleSheet } from "../../src/styling/WebStyleSheet"
import { FakeSheet } from "../webDocumentFakes"

describe("WebStyleSheet", () => {
  it("then writes the rules appended since the last flush together, in the order first inserted", () => {
    const element = new FakeSheet()
    const sheet = new WebStyleSheet(element)

    sheet.insert("hx-1", ".hx-1 { color: red; }")
    sheet.insert("hx-2", ".hx-2 { color: blue; }")

    expect(element.rules).toEqual([])

    sheet.flush()
    sheet.insert("hx-3", ".hx-3 { color: green; }")
    sheet.flush()
    sheet.flush()

    expect(element.rules).toEqual([".hx-1 { color: red; }", ".hx-2 { color: blue; }", ".hx-3 { color: green; }"])
    expect(element.writes).toEqual([2, 1])
    expect(element.textContent).toBeNull()
  })

  it("then puts a rule inserted again under its id in the place of the one it replaces", () => {
    const element = new FakeSheet()
    const sheet = new WebStyleSheet(element)

    sheet.insert("hx-1", ".hx-1 { color: red; }")
    sheet.insert("hx-2", ".hx-2 { color: blue; }")
    sheet.insert("hx-1", ".hx-1 { color: black; }")

    expect(element.rules).toEqual([".hx-1 { color: black; }", ".hx-2 { color: blue; }"])
  })

  it("then deletes a removed rule at its place once flushed, and an id it does not hold not at all", () => {
    const element = new FakeSheet()
    const sheet = new WebStyleSheet(element)

    sheet.insert("hx-1", ".hx-1 { color: red; }")
    sheet.insert("hx-2", ".hx-2 { color: blue; }")
    sheet.insert("hx-3", ".hx-3 { color: green; }")
    sheet.flush()
    sheet.remove("hx-2")
    sheet.remove("hx-9")

    expect(element.rules.length).toBe(3)

    sheet.flush()

    expect(element.rules).toEqual([".hx-1 { color: red; }", ".hx-3 { color: green; }"])

    sheet.insert("hx-2", ".hx-2 { color: blue; }")
    sheet.flush()

    expect(element.rules).toEqual([".hx-1 { color: red; }", ".hx-3 { color: green; }", ".hx-2 { color: blue; }"])
  })

  it("then keeps a rule removed and inserted again before a flush where it is, untouched", () => {
    const element = new FakeSheet()
    const sheet = new WebStyleSheet(element)

    sheet.insert("hx-1", ".hx-1 { color: red; }")
    sheet.insert("hx-2", ".hx-2 { color: blue; }")
    sheet.flush()
    sheet.remove("hx-1")
    sheet.insert("hx-1", ".hx-1 { color: red; }")
    sheet.remove("hx-2")
    sheet.insert("hx-3", ".hx-3 { color: green; }")
    sheet.flush()

    expect(element.rules).toEqual([".hx-1 { color: red; }", ".hx-3 { color: green; }"])
    expect(element.writes).toEqual([2, 1])
  })

  it("then drops a rule appended and removed before a flush without writing it", () => {
    const element = new FakeSheet()
    const sheet = new WebStyleSheet(element)

    sheet.insert("hx-1", ".hx-1 { color: red; }")
    sheet.insert("hx-2", ".hx-2 { color: blue; }")
    sheet.remove("hx-1")
    sheet.flush()

    expect(element.rules).toEqual([".hx-2 { color: blue; }"])
    expect(element.writes).toEqual([1])
  })
})
