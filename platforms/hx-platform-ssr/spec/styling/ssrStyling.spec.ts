import type { Component, IStyleRule, IStyleVariable } from "@heleonix/hx-core"
import { composeKeyframes, composeRule, formatCssVariableProperty } from "@heleonix/hx-platform-web"
import { SsrElementState, SsrStyleDriver, SsrStyleEffect, renderElementAttributes } from "@heleonix/hx-platform-ssr"

const components = new Map<string, Component>()

function getComponent(fqName: string): Component {
  let component = components.get(fqName)

  if (!component) {
    component = { fqName } as unknown as Component
    components.set(fqName, component)
  }

  return component
}

describe("SsrStyleEffect + renderElementAttributes", () => {
  it("then serializes classes, variables and attributes in write order", () => {
    const state = new SsrElementState()
    const effect = new SsrStyleEffect(state)

    effect.addClass("hx-a")
    effect.setVariable({ id: "hx-p", text: false }, "5")
    effect.setProperty("color", "red")
    effect.setAttribute("data-hx-1a2b", "")

    expect(renderElementAttributes(state)).toBe('class="hx-a" style="--hx-p: 5; color: red" data-hx-1a2b=""')
  })

  it("then drops removed classes and variables symmetrically", () => {
    const state = new SsrElementState()
    const effect = new SsrStyleEffect(state)
    const variable = { id: "hx-p", text: false }

    effect.addClass("hx-a")
    effect.removeClass("hx-a")
    effect.setVariable(variable, "1")
    effect.removeVariable(variable)

    expect(renderElementAttributes(state)).toBe("")
  })
})

describe("SsrStyleDriver", () => {
  it("then writes the same rule as the web platform for the same id (hydration parity)", () => {
    const driver = new SsrStyleDriver()
    const rule: IStyleRule = { id: "hx-a", conditions: [{ pseudo: "Hover" }], declarations: { color: "red" } }

    driver.insertRule(rule)

    expect(driver.renderCss()).toBe(composeRule(rule))
  })

  it("then writes keyframes like the web and removes any entry by its id", () => {
    const driver = new SsrStyleDriver()
    const frames = { "50%": { transform: "scale(1.1)" } }

    driver.insertKeyframes("hx-k1", frames)
    driver.insertRule({ id: "hx-a", conditions: [], declarations: { "animation-name": "hx-k1" } })
    expect(driver.renderCss()).toContain(composeKeyframes("hx-k1", frames))

    driver.remove("hx-k1")
    driver.remove("hx-a")
    expect(driver.renderCss()).toBe("")
  })
})

function render(): { css: string; attrs: string } {
  const driver = new SsrStyleDriver()
  const effect = driver.createEffect(getComponent("A"))

  driver.insertRule({ id: "hx-a", conditions: [], declarations: { color: "red", width: "{hx-size}px" } })
  effect.addClass("hx-a")
  effect.setVariable({ id: "hx-size", text: false }, "5")

  return { css: driver.renderCss(), attrs: renderElementAttributes(driver.getState(getComponent("A"))) }
}

describe("SSR rendering of a composed style", () => {
  it("then is deterministic across independent renders (hydration idempotence)", () => {
    expect(render()).toEqual(render())
  })

  it("then emits the class and the {prop} value as the inline variable the rule reads", () => {
    const { css, attrs } = render()

    expect(css).toBe(".hx-a { color: red; width: calc(var(--hx-size) * 1px); }")
    expect(attrs).toBe('class="hx-a" style="--hx-size: 5"')
  })
})

describe("SSR dictionary and config values in declarations", () => {
  it("then renders a quoted dictionary entry as an escaped text variable and a config entry as a raw one", () => {
    const driver = new SsrStyleDriver()
    const effect = driver.createEffect(getComponent("C"))
    const title: IStyleVariable = { id: "hx-title", text: true }
    const gap: IStyleVariable = { id: "hx-gap", text: false }

    driver.insertRule({
      id: "hx-c",
      conditions: [],
      declarations: { content: "'{hx-title}'", gap: "{hx-gap}px" },
    })
    effect.addClass("hx-c")
    effect.setVariable(title, 'Say "hi" <b>')
    effect.setVariable(gap, "8")

    const text = formatCssVariableProperty(title.id)
    const raw = formatCssVariableProperty(gap.id)

    expect(driver.renderCss()).toContain(`content: var(${text})`)
    expect(driver.renderCss()).toContain(`gap: calc(var(${raw}) * 1px)`)
    expect(renderElementAttributes(driver.getState(getComponent("C")))).toContain(
      `${text}: &quot;Say \\&quot;hi\\&quot; &lt;b&gt;&quot;; ${raw}: 8`,
    )
  })
})

describe("renderElementAttributes escaping", () => {
  it("then escapes attribute values so state cannot break out of the markup", () => {
    const state = new SsrElementState()

    state.attributes.set("data-x", '"><script>')

    expect(renderElementAttributes(state)).toBe('data-x="&quot;&gt;&lt;script&gt;"')
  })
})

describe("SSR media queries", () => {
  it("then emits the resolved query as written, never a CSS variable", () => {
    const driver = new SsrStyleDriver()

    driver.insertRule({
      id: "hx-m",
      conditions: [{ environment: "(max-width:600px)" }],
      declarations: { color: "red" },
    })

    expect(driver.renderCss()).toContain("@media (max-width:600px) {")
    expect(driver.renderCss()).not.toContain("var(")
  })

  it("then disables the rule rather than let a resolved value escape into the stylesheet", () => {
    const driver = new SsrStyleDriver()

    driver.insertRule({
      id: "hx-m",
      conditions: [{ environment: "(max-width:1px) { } body { background: redpx)" }],
      declarations: { color: "red" },
    })

    expect(driver.renderCss()).toContain("@media not all {")
    expect(driver.renderCss()).not.toContain("body {")
  })
})
