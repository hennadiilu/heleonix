import type { IWebDocument } from "@heleonix/hx-platform-web-core"
import { DomDocument } from "../src/DomDocument"
import { FakeDocument } from "./domFakes"
import type { FakeElement, FakeStyleSheet } from "./domFakes"

function createDocument(): {
  document: IWebDocument<FakeElement>
  body: FakeElement
  create: (tag: string) => FakeElement
} {
  const fake = new FakeDocument()
  const document = new DomDocument(fake as never) as unknown as IWebDocument<FakeElement>

  return { document, body: fake.body, create: (tag) => document.createElement(tag) }
}

describe("DomDocument", () => {
  it("then finds the root element by its selector", () => {
    const { document, body } = createDocument()

    expect(document.findElement("body")).toBe(body)
    expect(document.findElement("#missing")).toBeUndefined()
  })

  it("then places a node before its anchor, or last when the anchor is absent or elsewhere", () => {
    const { document, body, create } = createDocument()
    const [a, b, c] = ["a", "b", "c"].map(create)
    const stranger = create("section")

    document.insertChild(body, a, undefined)
    document.insertChild(body, c, stranger)
    document.insertChild(body, b, c)

    expect(body.childNodes.map((node) => (node as FakeElement).tagName)).toEqual(["a", "b", "c"])
  })

  it("then leaves a node already in its place where it is", () => {
    const { document, body, create } = createDocument()
    const [a, b] = ["a", "b"].map(create)

    document.insertChild(body, a, undefined)
    document.insertChild(body, b, undefined)

    const insertBefore = spyOn(body, "insertBefore").and.callThrough()

    document.insertChild(body, a, b)
    document.insertChild(body, b, undefined)

    expect(insertBefore).not.toHaveBeenCalled()
  })

  it("then removes only its own child", () => {
    const { document, body, create } = createDocument()
    const node = create("a")

    document.insertChild(body, node, undefined)
    document.removeChild(create("b"), node)
    expect(body.childNodes.length).toBe(1)

    document.removeChild(body, node)
    expect(body.childNodes.length).toBe(0)
  })

  it("then removes every child at once when the nodes are all the parent holds", () => {
    const { document, body, create } = createDocument()
    const [a, b] = ["a", "b"].map(create)

    document.insertChild(body, a, undefined)
    document.insertChild(body, b, undefined)

    const removeChild = spyOn(body, "removeChild").and.callThrough()

    document.removeChildren(body, [b, a])

    expect(body.childNodes.length).toBe(0)
    expect(removeChild).not.toHaveBeenCalled()
  })

  it("then removes only the nodes it holds, leaving its other children", () => {
    const { document, body, create } = createDocument()
    const [a, b, c] = ["a", "b", "c"].map(create)

    document.insertChild(body, a, undefined)
    document.insertChild(body, b, undefined)
    document.removeChildren(body, [b, c])

    expect(body.childNodes).toEqual([a])
  })

  it("then walks a node's child elements, other children not counted", () => {
    const { document, create } = createDocument()
    const row = create("tr")
    const [a, b] = ["td", "th"].map(create)

    row.textContent = "x"
    row.insertBefore(a, null)
    row.insertBefore(b, null)

    expect(document.findFirstChild(row)).toBe(a)
    expect(document.findNextSibling(a)).toBe(b)
    expect(document.findNextSibling(b)).toBeUndefined()
    expect(document.findFirstChild(b)).toBeUndefined()
  })

  describe("sizes", () => {
    class FakeResizeObserver {
      public static last: FakeResizeObserver | undefined

      public readonly observed = new Set<unknown>()

      public constructor(private readonly callback: (entries: { target: unknown }[]) => void) {
        FakeResizeObserver.last = this
      }

      public observe(node: unknown): void {
        this.observed.add(node)
      }

      public unobserve(node: unknown): void {
        this.observed.delete(node)
      }

      public report(...targets: unknown[]): void {
        this.callback(targets.map((target) => ({ target })))
      }
    }

    function createObservedDocument(): ReturnType<typeof createDocument> {
      const fake = new FakeDocument() as FakeDocument & { defaultView: unknown }

      fake.defaultView = { ResizeObserver: FakeResizeObserver }

      const document = new DomDocument(fake as never) as unknown as IWebDocument<FakeElement>

      return { document, body: fake.body, create: (tag) => document.createElement(tag) }
    }

    it("then watches every node with one observer, telling each handler once per report", () => {
      const { document, create } = createObservedDocument()
      const [a, b] = ["tr", "tr"].map(create)
      let first = 0
      let second = 0

      document.watchSize(a, () => first++)
      document.watchSize(b, () => second++)

      const observer = FakeResizeObserver.last!
      const handler = (): void => void first++

      document.watchSize(b, handler)
      document.watchSize(a, handler)
      observer.report(a, b)

      expect(observer.observed).toEqual(new Set([a, b]))
      expect(first).toBe(2)
      expect(second).toBe(1)
    })

    it("then stops watching a node once its last handler is removed", () => {
      const { document, create } = createObservedDocument()
      const node = create("tr")
      let heard = 0

      const stopFirst = document.watchSize(node, () => heard++)
      const stopSecond = document.watchSize(node, () => heard++)
      const observer = FakeResizeObserver.last!

      stopFirst()
      stopFirst()
      observer.report(node)

      expect(heard).toBe(1)
      expect(observer.observed.has(node)).toBeTrue()

      stopSecond()

      expect(observer.observed.has(node)).toBeFalse()
    })
  })

  it("then tells events and properties by probing the element", () => {
    const { document, create } = createDocument()
    const input = create("input")

    expect(document.hasEvent(input, "click")).toBeTrue()
    expect(document.hasEvent(input, "focusin")).toBeFalse()
    expect(document.hasProperty(input, "value")).toBeTrue()
    expect(document.hasProperty(input, "data-x")).toBeFalse()
  })

  it("then skips a property write that would not change it", () => {
    const { document, create } = createDocument()
    const input = create("input")

    document.setProperty(input, "value", "Ann")

    const setAttribute = spyOn(input, "setAttribute").and.callThrough()

    document.setProperty(input, "value", "Ann")

    expect(setAttribute).not.toHaveBeenCalled()
  })

  it("then writes an element's one text into the text node it holds, an empty one too, so a copy carries it", () => {
    const { document, create } = createDocument()
    const link = create("a")

    document.setProperty(link, "textContent", "")

    const held = link.firstChild

    expect(link.childNodes.length).toBe(1)

    const copy = document.cloneNode(link)

    document.setProperty(link, "textContent", "Ann")
    document.setProperty(link, "textContent", 7)
    document.setProperty(copy, "textContent", null)

    expect(link.firstChild).toBe(held)
    expect(link.textContent).toBe("7")
    expect(copy.childNodes.length).toBe(1)
    expect(copy.textContent).toBe("")
  })

  it("then replaces children that are not one text with the text", () => {
    const { document, create } = createDocument()
    const cell = create("td")

    document.insertChild(cell, create("b"), undefined)
    document.setText(cell, "Ann")

    expect(cell.children.length).toBe(0)
    expect(cell.textContent).toBe("Ann")
  })

  it("then writes a style element's rules into its sheet one at a time, leaving its text alone", () => {
    const { document, create } = createDocument()
    const style = create("style")
    const sheet = style.sheet as FakeStyleSheet

    document.insertRules(style, [".b { color: red; }"], 0)
    document.insertRules(style, [".a { color: blue; }"], 0)
    document.insertRules(style, [".c { color: green; }"], 2)
    document.deleteRule(style, 1)

    expect(sheet.cssRules.map((rule) => rule.cssText)).toEqual([".a { color: blue; }", ".c { color: green; }"])
    expect(style.childNodes.length).toBe(0)
  })

  it("then parses the rules written at once to a style element holding none together, as its text", () => {
    const { document, create } = createDocument()
    const style = create("style")
    const sheet = style.sheet as FakeStyleSheet

    document.insertRules(style, [".a { color: blue; }", ".b { color: red; }"], 0)
    document.insertRules(style, [".c { color: green; }"], 1)
    document.deleteRule(style, 0)

    expect(style.textContent).toBe(".a { color: blue; }\n.b { color: red; }")
    expect(sheet.cssRules.map((rule) => rule.cssText)).toEqual([".c { color: green; }", ".b { color: red; }"])
  })

  it("then writes the rules one at a time when their text parses into fewer, holding the refused one's place", () => {
    const { document, create } = createDocument()
    const style = create("style")
    const sheet = style.sheet as FakeStyleSheet

    document.insertRules(style, [".a { color: blue; }", ".b::-unknown { color: red; }", ".c { color: green; }"], 0)
    document.deleteRule(style, 1)

    expect(style.textContent).toBe("")
    expect(sheet.cssRules.map((rule) => rule.cssText)).toEqual([".a { color: blue; }", ".c { color: green; }"])
  })

  it("then holds the place of a rule the browser cannot parse with one applying to nothing", () => {
    const { document, create } = createDocument()
    const style = create("style")
    const sheet = style.sheet as FakeStyleSheet

    document.insertRules(style, [".a { color: blue; }"], 0)
    document.insertRules(style, [".b::-unknown { color: red; }"], 1)
    document.insertRules(style, [".c { color: green; }"], 2)
    document.deleteRule(style, 1)

    expect(sheet.cssRules.map((rule) => rule.cssText)).toEqual([".a { color: blue; }", ".c { color: green; }"])
  })

  it("then writes no rule into a style element without a sheet, as one outside a document", () => {
    const { document, create } = createDocument()
    const style = create("style")

    style.sheet = null

    expect(() => document.insertRules(style, [".a { color: blue; }"], 0)).not.toThrow()
    expect(() => document.deleteRule(style, 0)).not.toThrow()
  })

  it("then hears an event inside a node as it passes down, without being able to cancel it", () => {
    const { document, create } = createDocument()
    const form = create("form")
    const button = create("button")
    const paths: unknown[] = []

    form.insertBefore(button, null)
    document.listen(form, "click", (event, path) => paths.push(path))
    button.dispatch("click")

    expect(paths).toEqual([[button, form]])
    expect([...form.listenerOptions.values()]).toEqual([{ capture: true, passive: true }])
  })

  it("then reports only the target of an event that does not bubble", () => {
    const { document, create } = createDocument()
    const form = create("form")
    const input = create("input")
    const paths: unknown[] = []

    form.insertBefore(input, null)
    document.listen(form, "focus", (event, path) => paths.push(path))
    input.dispatch("focus", {}, false)

    expect(paths).toEqual([[input]])
  })

  it("then stops listening once the returned remover runs", () => {
    const { document, create } = createDocument()
    const button = create("button")
    const heard: unknown[] = []

    const stop = document.listen(button, "click", (event) => heard.push(event))
    stop()
    button.dispatch("click")

    expect(heard).toEqual([])
    expect(button.listeners.get("click")?.size).toBe(0)
  })

  describe("animations", () => {
    interface FakeAnimation {
      effect: { target: unknown } | null
      playState: string
      currentTime: number
      plays: number
      finished: Promise<void>
      ending: PromiseWithResolvers<void>
      play(): void
    }

    function createAnimation(target: unknown, fields: Record<string, unknown> = {}): FakeAnimation {
      const ending = Promise.withResolvers<void>()

      return {
        effect: { target },
        playState: "running",
        currentTime: 500,
        plays: 0,
        finished: ending.promise,
        ending,
        play() {
          this.plays += 1
        },
        ...fields,
      }
    }

    function animate(node: FakeElement, animations: FakeAnimation[]): void {
      node["getAnimations"] = (options: { subtree?: boolean }) => (options?.subtree ? animations : [])
    }

    it("then reports the CSS animations and transitions of the node and its pseudo-elements, the same report each time", () => {
      const { document, create } = createDocument()
      const node = create("div")
      const pop = createAnimation(node, { animationName: "hx-pop" })
      const fade = createAnimation(node, { transitionProperty: "opacity" })

      animate(node, [pop, fade])

      const [first, second] = document.readAnimations(node)

      expect([first.timeline, first.property, second.timeline, second.property]).toEqual([
        "hx-pop",
        undefined,
        undefined,
        "opacity",
      ])
      expect(document.readAnimations(node)[0]).toBe(first)
    })

    it("then leaves out a descendant's animations and those a script makes", () => {
      const { document, create } = createDocument()
      const node = create("div")
      const child = create("span")

      animate(node, [createAnimation(child, { animationName: "hx-pop" }), createAnimation(node)])

      expect(document.readAnimations(node)).toEqual([])
    })

    it("then restarts one from its start, and settles once it ends or is cancelled", async () => {
      const { document, create } = createDocument()
      const node = create("div")
      const pop = createAnimation(node, { animationName: "hx-pop" })
      const fade = createAnimation(node, { transitionProperty: "opacity" })

      animate(node, [pop, fade])

      const [popReport, fadeReport] = document.readAnimations(node)

      popReport.restart()
      expect([pop.currentTime, pop.plays]).toEqual([0, 1])

      pop.ending.resolve()
      fade.ending.reject(new Error("AbortError"))

      await expectAsync(Promise.all([popReport.waitForEnd(), fadeReport.waitForEnd()])).toBeResolved()
    })

    it("then leaves a cancelled one as it is", () => {
      const { document, create } = createDocument()
      const node = create("div")
      const pop = createAnimation(node, { animationName: "hx-pop", playState: "idle" })

      animate(node, [pop])
      document.readAnimations(node)[0].restart()

      expect([pop.currentTime, pop.plays]).toEqual([500, 0])
    })
  })
})
