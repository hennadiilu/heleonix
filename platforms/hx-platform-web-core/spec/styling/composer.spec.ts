import type { StyleCondition } from "@heleonix/hx-core"
import { interpolateValue } from "../../src/styling/interpolateValue"
import { composeSelector } from "../../src/styling/composeSelector"
import { composeRule } from "../../src/styling/composeRule"
import { composeKeyframes } from "../../src/styling/composeKeyframes"
import { getVendorPrefixes } from "../../src/styling/getVendorPrefixes"
import { declarationsToCss } from "../../src/styling/declarationsToCss"

describe("interpolateValue", () => {
  it("then reads each source from the variable its id names, keeping literals", () => {
    expect(interpolateValue("10px {hx-p} {hx-bg}")).toBe("10px var(--hx-p) var(--hx-bg)")
  })

  it("then wraps a source glued to a unit in calc()", () => {
    expect(interpolateValue("{hx-p}px {hx-q}%")).toBe("calc(var(--hx-p) * 1px) calc(var(--hx-q) * 1%)")
  })

  it("then interpolates each source inside a function, preserving punctuation", () => {
    expect(interpolateValue("light-dark({hx-n10}, {hx-n100})")).toBe("light-dark(var(--hx-n10), var(--hx-n100))")
  })
})

describe("composeSelector", () => {
  it("then attaches pseudo-classes and gates, serializing the pseudo-element last", () => {
    const conditions: StyleCondition[] = [{ pseudo: "Before" }, { pseudo: "Hover" }, { gate: "1a2b" }]

    // The gate id is used verbatim (it is already an attribute-safe slug that
    // must match what the qualifier's `attach` toggles).
    expect(composeSelector("hx-abc", conditions)).toBe(".hx-abc:hover[data-hx-1a2b]::before")
  })

  it("then keeps a functional pseudo's argument", () => {
    expect(composeSelector("hx-abc", [{ pseudo: "NthChild(2n)" }])).toBe(".hx-abc:nth-child(2n)")
  })
})

describe("composeRule", () => {
  it("then builds the declaration body with interpolated values", () => {
    expect(
      composeRule({
        id: "hx-abc",
        conditions: [{ pseudo: "Hover" }],
        declarations: ["color", "{hx-text}", "padding", "4px"],
      }),
    ).toBe(".hx-abc:hover { color: var(--hx-text); padding: 4px; }")
  })

  it("then wraps the rule in @media for an environment condition, keeping the resolved query", () => {
    const conditions: StyleCondition[] = [{ environment: "(max-width:600px) and (400px <= height <= 700px)" }]

    expect(composeRule({ id: "hx-abc", conditions, declarations: ["width", "4px"] })).toBe(
      "@media (max-width:600px) and (400px <= height <= 700px) { .hx-abc { width: 4px; } }",
    )
  })

  it("then never applies a query whose source stayed unresolved, rather than emitting var()", () => {
    const conditions: StyleCondition[] = [{ environment: "(max-width:{$Breakpoints.missing})" }]

    expect(composeRule({ id: "hx-abc", conditions, declarations: ["width", "4px"] })).toBe(
      "@media not all { .hx-abc { width: 4px; } }",
    )
  })

  it("then never lets a resolved value escape the condition into the stylesheet", () => {
    for (const environment of [
      "(max-width:1px) { } body { color: red",
      "(max-width:1px); @import x",
      "(max-width:1px) /* swallow the rest",
      "(max-width:1px) </style><script>",
    ]) {
      expect(composeRule({ id: "hx-abc", conditions: [{ environment }], declarations: ["width", "4px"] }))
        .withContext(environment)
        .toBe("@media not all { .hx-abc { width: 4px; } }")
    }
  })
})

describe("composeKeyframes", () => {
  it("then serializes each frame selector with interpolated declarations", () => {
    const frames = {
      "from, to": ["transform", "scale(1)"],
      "50%": ["transform", "scale({hx-scale})"],
    }

    expect(composeKeyframes("hx-k1", frames)).toBe(
      "@keyframes hx-k1 { from, to { transform: scale(1); } 50% { transform: scale(var(--hx-scale)); } }",
    )
  })
})

describe("vendorPrefixes / declarationsToCss", () => {
  it("then emits a -webkit- alias ahead of a prefixed property, interpolating the value", () => {
    expect(declarationsToCss(["user-select", "none", "color", "{hx-text}"])).toBe(
      "-webkit-user-select: none; user-select: none; color: var(--hx-text);",
    )
  })

  it("then returns no prefixes for an unprefixed property", () => {
    expect(getVendorPrefixes("color")).toEqual([])
  })
})
