import { mapCounterStyleNames } from "../../src/styling/mapCounterStyleNames"

const ids = new Map([["thumbs", "hx-t1"]])

const LIST_STYLE = new Set(["list-style", "list-style-type"])

describe("mapCounterStyleNames", () => {
  it("then maps a whole word of a property that takes a counter style", () => {
    expect(
      mapCounterStyleNames({ "list-style-type": "thumbs", "list-style": "inside thumbs" }, LIST_STYLE, ids),
    ).toEqual({ "list-style-type": "hx-t1", "list-style": "inside hx-t1" })
  })

  it("then leaves the words of any other property as written", () => {
    expect(mapCounterStyleNames({ "font-family": "thumbs" }, LIST_STYLE, ids)).toEqual({ "font-family": "thumbs" })
  })

  it("then maps the style argument of counter() and counters(), never the counter's own name", () => {
    expect(
      mapCounterStyleNames({ content: `counter(thumbs, thumbs) " " counters(item, ", ", thumbs)` }, LIST_STYLE, ids),
    ).toEqual({ content: `counter(thumbs, hx-t1) " " counters(item, ", ", hx-t1)` })
  })

  it("then never maps quoted text", () => {
    const quoted = { "list-style-type": '"thumbs"', content: "'counter(x, thumbs)'" }

    expect(mapCounterStyleNames(quoted, LIST_STYLE, ids)).toEqual(quoted)
  })

  it("then leaves unknown names, built-in styles and look-alike functions as written", () => {
    const written = { "list-style-type": "decimal", content: "counter(x, decimal) my-counter(x, thumbs)" }

    expect(mapCounterStyleNames(written, LIST_STYLE, ids)).toEqual(written)
  })
})
