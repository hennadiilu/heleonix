import { WebClassChanges } from "../../src/styling/WebClassChanges"
import { WebStyleEffect } from "../../src/styling/WebStyleEffect"
import { formatCssVariableProperty } from "../../src/styling/formatCssVariableProperty"
import { formatCssVariableValue } from "../../src/styling/formatCssVariableValue"
import { interpolateValue } from "../../src/styling/interpolateValue"
import { WebGatePulses } from "../../src/styling/WebGatePulses"
import { WebGateRegistry } from "../../src/styling/WebGateRegistry"
import { FakeNode, FakeWebDocument, createImmediateScheduler } from "../webDocumentFakes"

describe("formatCssVariableProperty", () => {
  it("then spells an id as the custom property of the same name", () => {
    expect(formatCssVariableProperty("hx-k3j9")).toBe("--hx-k3j9")
  })
})

describe("formatCssVariableValue", () => {
  it("then quotes a text value and escapes quotes, backslashes and newlines", () => {
    expect(formatCssVariableValue({ id: "hx-x", text: true }, 'Say "hi"\\\nbye')).toBe('"Say \\"hi\\"\\\\\\A bye"')
  })

  it("then passes a safe raw value through", () => {
    expect(formatCssVariableValue({ id: "hx-x", text: false }, "calc(8px + 2px)")).toBe("calc(8px + 2px)")
  })

  it("then rejects a raw value that could escape its declaration or inject behavior", () => {
    for (const value of ["red; background: blue", "red}", "red !important", "url(evil.png)", "expression(alert(1))"]) {
      expect(formatCssVariableValue({ id: "hx-x", text: false }, value))
        .withContext(value)
        .toBeUndefined()
    }
  })

  it("then makes any text safe by quoting rather than rejecting it", () => {
    expect(formatCssVariableValue({ id: "hx-x", text: true }, "a; } url(")).toBe('"a; } url("')
  })
})

describe("interpolateValue with text variables", () => {
  it("then replaces a string that is one source with its text variable", () => {
    expect(interpolateValue("'{hx-t}'")).toBe("var(--hx-t)")
  })

  it("then splits a string around its sources, keeping the literal pieces and their quote", () => {
    expect(interpolateValue("'Hi, {hx-t}!'")).toBe("'Hi, ' var(--hx-t) '!'")
  })

  it("then leaves strings without sources untouched", () => {
    expect(interpolateValue(`'a "b"' "c"`)).toBe(`'a "b"' "c"`)
  })
})

describe("WebStyleEffect variables", () => {
  function createRoot(): { root: FakeNode; effect: WebStyleEffect<FakeNode> } {
    const root = new FakeNode("div")

    const document = new FakeWebDocument()
    const scheduler = createImmediateScheduler()
    const pulses = new WebGatePulses(document, scheduler, new WebGateRegistry())

    return {
      root,
      effect: new WebStyleEffect(document, [root], scheduler, pulses, new WebClassChanges(document, scheduler)),
    }
  }

  it("then sets a text variable as a quoted CSS string", () => {
    const { root, effect } = createRoot()

    effect.setVariable({ id: "hx-t", text: true }, "Hello")

    expect(root.styles.get("--hx-t")).toBe('"Hello"')
  })

  it("then leaves an unsafe raw value unset, clearing any earlier safe value", () => {
    const { root, effect } = createRoot()
    const variable = { id: "hx-accent", text: false }

    effect.setVariable(variable, "red")
    effect.setVariable(variable, "red; background: url(x)")

    expect(root.styles.has("--hx-accent")).toBeFalse()
  })
})
