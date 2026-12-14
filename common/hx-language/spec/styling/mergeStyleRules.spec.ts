import {
  mergeStyleDeclarationRecords,
  mergeStyleKeyframes,
  mergeStyleRules,
  setStyleDeclaration,
} from "@heleonix/hx-language"
import type { IStyleRules } from "@heleonix/hx-language"

describe("mergeStyleRules", () => {
  it("then merges a rule of a key the base has into it in its place, a property keeping its place", () => {
    const base: IStyleRules = ["", ["color", "red", "padding", "4px"], "Hover", ["color", "blue"]]

    expect(mergeStyleRules(base, ["", ["color", "green", "margin", "0"], "Focus", ["outline", "none"]])).toEqual([
      "",
      ["color", "green", "padding", "4px", "margin", "0"],
      "Hover",
      ["color", "blue"],
      "Focus",
      ["outline", "none"],
    ])
  })

  it("then leaves the base as given", () => {
    const base: IStyleRules = ["", ["color", "red"]]

    mergeStyleRules(base, ["", ["color", "green"]])

    expect(base).toEqual(["", ["color", "red"]])
  })
})

describe("setStyleDeclaration", () => {
  it("then keeps a property written again in its place with the later value", () => {
    const declarations = ["color", "red", "padding", "4px"]

    setStyleDeclaration(declarations, "color", "blue")
    setStyleDeclaration(declarations, "margin", "0")

    expect(declarations).toEqual(["color", "blue", "padding", "4px", "margin", "0"])
  })
})

describe("mergeStyleDeclarationRecords", () => {
  it("then merges declarations of a name both have, property by property", () => {
    expect(
      mergeStyleDeclarationRecords(
        { a: ["src", "x", "font-weight", "400"] },
        { a: ["font-weight", "700"], b: ["src", "y"] },
      ),
    ).toEqual({ a: ["src", "x", "font-weight", "700"], b: ["src", "y"] })
  })
})

describe("mergeStyleKeyframes", () => {
  it("then merges the frames of a timeline both have, stop by stop", () => {
    expect(
      mergeStyleKeyframes(
        { pulse: { from: ["opacity", "0"], to: ["opacity", "1"] } },
        { pulse: { to: ["opacity", "0.5"] }, spin: { to: ["rotate", "1turn"] } },
      ),
    ).toEqual({
      pulse: { from: ["opacity", "0"], to: ["opacity", "0.5"] },
      spin: { to: ["rotate", "1turn"] },
    })
  })
})
