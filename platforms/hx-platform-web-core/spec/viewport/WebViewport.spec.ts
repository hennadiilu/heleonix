import type { Component, IComponentContext, IScheduler, Orientation, SchedulerJob } from "@heleonix/hx-core"
import { WebPlatformComponent } from "../../src/components/WebPlatformComponent"
import { WebEventDispatcher } from "../../src/events/WebEventDispatcher"
import { WebViewport } from "../../src/viewport/WebViewport"
import { createImmediateScheduler, FakeNode, FakeWebDocument, immediate } from "../webDocumentFakes"

describe("WebViewport", () => {
  let document: FakeWebDocument
  let frames: (() => void)[]
  let changes: number

  beforeEach(() => {
    document = new FakeWebDocument()
    frames = []
    changes = 0
  })

  function createElement(tag: string): { component: Component; node: FakeNode } {
    const node = new FakeNode(tag)
    const component = WebPlatformComponent.adopt(
      {} as IComponentContext,
      document,
      new WebEventDispatcher(document, createImmediateScheduler()),
      node,
    )

    return { component, node }
  }

  function createViewport(
    parentTag: string | undefined,
    orientation: Orientation = "vertical",
    scheduler: IScheduler = immediate,
  ): WebViewport<FakeNode> {
    const list = { platformParent: parentTag ? { definition: { tag: parentTag } } : undefined } as unknown as Component

    return new WebViewport(
      document,
      { queueMicrotask: (callback) => callback(), requestAnimationFrame: (callback) => void frames.push(callback) },
      scheduler,
      list,
      orientation,
      () => changes++,
    )
  }

  function runFrames(): void {
    const pending = frames

    frames = []
    pending.forEach((frame) => frame())
  }

  describe("given where the items stand", () => {
    it("then frames them with spacers valid there", () => {
      expect(createViewport("ul").spacerTag).toBe("li")
      expect(createViewport("TBODY").spacerTag).toBe("tr")
      expect(createViewport("section").spacerTag).toBe("div")
      expect(createViewport(undefined).spacerTag).toBe("div")
    })
  })

  describe("when laying out", () => {
    it("then sizes the spacers along the axis, keeping the browser's own anchoring out of the list", () => {
      const viewport = createViewport("ul")
      const start = createElement("li")
      const end = createElement("li")
      const item = createElement("li")

      viewport.layOut(start.component, 120, end.component, 480, [item.component])

      expect(start.node.styles.get("height")).toBe("120px")
      expect(end.node.styles.get("height")).toBe("480px")
      expect(start.node.styles.get("list-style-type")).toBe("none")
      expect(item.node.styles.get("overflow-anchor")).toBe("none")
    })

    it("then sizes a horizontal list's spacers by their width", () => {
      const viewport = createViewport(undefined, "horizontal")
      const start = createElement("div")
      const end = createElement("div")

      viewport.layOut(start.component, 30, end.component, 60, [])

      expect(start.node.styles.get("width")).toBe("30px")
    })

    it("then gives a row spacer a cell holding its height", () => {
      const viewport = createViewport("tbody")
      const start = createElement("tr")
      const end = createElement("tr")

      viewport.layOut(start.component, 40, end.component, 0, [])

      expect(start.node.children.map((child) => child.tag)).toEqual(["td"])
      expect(start.node.children[0].styles.get("height")).toBe("40px")
    })
  })

  describe("when measuring in the next frame", () => {
    it("then takes what is in view from the page's view, from where the list starts, and each item's size", () => {
      const viewport = createViewport(undefined)
      const start = createElement("div")
      const end = createElement("div")
      const item = createElement("div")

      document.viewBox = { top: 0, left: 0, bottom: 600, right: 800 }
      document.boxes.set(start.node, { top: 100, left: 0, bottom: 100, right: 800 })
      document.boxes.set(item.node, { top: 100, left: 0, bottom: 145, right: 800 })
      viewport.layOut(start.component, 0, end.component, 1000, [item.component])
      runFrames()

      expect(viewport.readSpan()).toEqual({ start: -100, end: 500 })
      expect(viewport.readSize(item.component)).toBe(45)
      expect(changes).toBe(1)
    })

    it("then limits what is in view to the boxes of the elements scrolling the list, however nested", () => {
      const viewport = createViewport(undefined)
      const start = createElement("div")
      const end = createElement("div")
      const inner = new FakeNode("section")
      const outer = new FakeNode("main")

      document.scrollers = [inner, outer]
      document.viewBox = { top: 0, left: 0, bottom: 600, right: 800 }
      document.boxes.set(inner, { top: 50, left: 0, bottom: 900, right: 800 })
      document.boxes.set(outer, { top: 0, left: 0, bottom: 400, right: 800 })
      document.boxes.set(start.node, { top: -200, left: 0, bottom: -200, right: 800 })
      viewport.layOut(start.component, 0, end.component, 1000, [])
      runFrames()

      expect(viewport.readSpan()).toEqual({ start: 250, end: 600 })
    })

    it("then measures again when the page scrolls, not only the element scrolling the list", () => {
      const viewport = createViewport(undefined)
      const start = createElement("div")
      const end = createElement("div")

      document.scrollers = [new FakeNode("section")]
      document.viewBox = { top: 0, left: 0, bottom: 600, right: 800 }
      document.boxes.set(document.scrollers[0], { top: 700, left: 0, bottom: 1000, right: 800 })
      document.boxes.set(start.node, { top: 700, left: 0, bottom: 700, right: 800 })
      viewport.layOut(start.component, 0, end.component, 1000, [])
      runFrames()

      expect(document.scrollWatches).toEqual([undefined, document.scrollers[0]])

      document.boxes.set(document.scrollers[0], { top: 100, left: 0, bottom: 400, right: 800 })
      document.boxes.set(start.node, { top: 100, left: 0, bottom: 100, right: 800 })
      document.scrollHandlers.forEach((handler) => handler())
      runFrames()

      expect(viewport.readSpan()).toEqual({ start: 0, end: 300 })
    })

    it("then tells the list only of a change, measuring again on a scroll", () => {
      const viewport = createViewport(undefined)
      const start = createElement("div")
      const end = createElement("div")

      document.viewBox = { top: 0, left: 0, bottom: 600, right: 800 }
      document.boxes.set(start.node, { top: 0, left: 0, bottom: 0, right: 800 })
      viewport.layOut(start.component, 0, end.component, 1000, [])
      runFrames()
      viewport.layOut(start.component, 0, end.component, 1000, [])
      runFrames()

      expect(changes).toBe(1)

      document.boxes.set(start.node, { top: -300, left: 0, bottom: -300, right: 800 })
      document.scrollHandlers.forEach((handler) => handler())
      runFrames()

      expect(viewport.readSpan()).toEqual({ start: 300, end: 900 })
      expect(changes).toBe(2)
    })

    it("then measures a size reported after layout at once, asking for no frame", () => {
      const viewport = createViewport(undefined)
      const start = createElement("div")
      const end = createElement("div")
      const item = createElement("div")

      document.viewBox = { top: 0, left: 0, bottom: 600, right: 800 }
      document.boxes.set(start.node, { top: 0, left: 0, bottom: 0, right: 800 })
      document.boxes.set(item.node, { top: 0, left: 0, bottom: 40, right: 800 })
      viewport.layOut(start.component, 0, end.component, 1000, [item.component])
      runFrames()
      document.sizeHandlers.get(item.node)!()

      expect(frames.length).toBe(0)
      expect(changes).toBe(1)

      document.boxes.set(item.node, { top: 0, left: 0, bottom: 60, right: 800 })
      document.sizeHandlers.get(item.node)!()

      expect(frames.length).toBe(0)
      expect(viewport.readSize(item.component)).toBe(60)
      expect(changes).toBe(2)
    })

    it("then knows nothing without layout, as on a server", () => {
      const viewport = createViewport(undefined)
      const start = createElement("div")
      const end = createElement("div")

      viewport.layOut(start.component, 0, end.component, 1000, [])
      runFrames()

      expect(viewport.readSpan()).toBeUndefined()
      expect(changes).toBe(0)
    })
  })

  describe("when scrolling to a position", () => {
    it("then scrolls what scrolls the list by the distance from the view's start, after the layout's writes", () => {
      const commits: SchedulerJob[] = []
      const viewport = createViewport(undefined, "vertical", {
        ...immediate,
        scheduleCommit: (job) => void commits.push(job),
      })
      const start = createElement("div")
      const end = createElement("div")

      document.viewBox = { top: 0, left: 0, bottom: 600, right: 800 }
      document.boxes.set(start.node, { top: 100, left: 0, bottom: 100, right: 800 })
      viewport.layOut(start.component, 0, end.component, 1000, [])
      runFrames()
      viewport.scrollTo(500)
      viewport.scrollTo(700)
      document.scrollHandlers.forEach((handler) => handler())
      runFrames()

      expect(document.scrolls).toEqual([])
      expect(viewport.readSpan()).toEqual({ start: 700, end: 1300 })

      commits.forEach((commit) => void commit())

      expect(start.node.styles.get("height")).toBe("0px")
      expect(document.scrolls).toEqual([{ scroller: undefined, orientation: "vertical", distance: 800 }])
    })

    it("then takes the view to be there until it measures it again", () => {
      const viewport = createViewport(undefined)
      const start = createElement("div")
      const end = createElement("div")

      document.viewBox = { top: 0, left: 0, bottom: 600, right: 800 }
      document.boxes.set(start.node, { top: 100, left: 0, bottom: 100, right: 800 })
      viewport.layOut(start.component, 0, end.component, 1000, [])
      runFrames()
      viewport.scrollTo(500)

      expect(viewport.readSpan()).toEqual({ start: 500, end: 1100 })
      expect(changes).toBe(1)

      document.boxes.set(start.node, { top: -500, left: 0, bottom: -500, right: 800 })
      runFrames()

      expect(viewport.readSpan()).toEqual({ start: 500, end: 1100 })
      expect(changes).toBe(1)

      document.boxes.set(start.node, { top: -400, left: 0, bottom: -400, right: 800 })
      document.scrollHandlers.forEach((handler) => handler())
      runFrames()

      expect(viewport.readSpan()).toEqual({ start: 400, end: 1000 })
      expect(changes).toBe(2)
    })
  })

  describe("when disposed", () => {
    it("then hears nothing more", () => {
      const viewport = createViewport(undefined)
      const start = createElement("div")
      const end = createElement("div")
      const item = createElement("div")

      document.viewBox = { top: 0, left: 0, bottom: 600, right: 800 }
      document.boxes.set(start.node, { top: 0, left: 0, bottom: 0, right: 800 })
      viewport.layOut(start.component, 0, end.component, 1000, [item.component])
      runFrames()
      viewport.dispose()

      expect(document.scrollWatches).toEqual([])
      expect(document.sizeHandlers.size).toBe(0)
    })
  })
})
