import type { Component, HeleonixError, IComponentContext, IStaticTemplate, SchedulerJob } from "@heleonix/hx-core"
import type { IComponentUsage } from "@heleonix/hx-language"
import { WebPlatformComponent } from "../../src/components/WebPlatformComponent"
import { EVENT_PAYLOAD_CREATORS } from "../../src/events/EVENT_PAYLOAD_CREATORS"
import { WebEventDispatcher } from "../../src/events/WebEventDispatcher"
import { WebErrors } from "../../src/errors/WebErrors"
import { createImmediateScheduler, FakeNode, FakeWebDocument, immediate } from "../webDocumentFakes"

function createElement(): {
  component: WebPlatformComponent<FakeNode>
  node: FakeNode
  raiseEvent: jasmine.Spy
} {
  const raiseEvent = jasmine.createSpy("raiseEvent")
  const context = { scheduler: immediate, components: { raiseEvent } } as unknown as IComponentContext
  const node = new FakeNode("input")
  const document = new FakeWebDocument()
  const component = WebPlatformComponent.adopt(
    context,
    document,
    new WebEventDispatcher(document, createImmediateScheduler()),
    node,
  )

  return { component, node, raiseEvent }
}

// The payload a raise hands over, created as whatever hears the event asks for it.
function readPayload(raise: jasmine.Spy): Record<string, unknown> {
  const args = raise.calls.mostRecent().args as unknown[]

  return (args[args.length - 1] as () => Record<string, unknown>)()
}

describe("WebPlatformComponent", () => {
  it("then writes a name the element has as a property, and any other as an attribute", () => {
    const { component, node } = createElement()

    component.setProperty("value", 5)
    component.setProperty("data-count", 5)

    expect(node.properties.get("value")).toBe(5)
    expect(node.attributes.get("data-count")).toBe("5")
    expect(node.attributes.has("value")).toBeFalse()
  })

  it("then writes true as an empty attribute and removes it for false, null and undefined", () => {
    const { component, node } = createElement()

    component.setProperty("disabled", true)
    expect(node.attributes.get("disabled")).toBe("")

    for (const value of [false, null, undefined]) {
      component.setProperty("disabled", true)
      component.setProperty("disabled", value)

      expect(node.attributes.has("disabled")).withContext(String(value)).toBeFalse()
    }
  })

  it("then never writes an event or a path into it", () => {
    const { component, node } = createElement()

    component.setProperty("click", "x")
    component.setProperty("input.target.value", "x")

    expect(node.attributes.size).toBe(0)
    expect(node.properties.size).toBe(0)
  })

  it("then writes content as the text property of the element", () => {
    const { component, node } = createElement()

    component.setContent("Hello")

    expect(node.properties.get("textContent")).toBe("Hello")
  })

  it("then raises an event as its own, with the fields of its interface and itself as its current target", () => {
    const { component, node, raiseEvent } = createElement()
    const target = { value: "Ann" }
    const event = { type: "input", data: "n", inputType: "insertText", target, currentTarget: "root", eventPhase: 1 }

    component.raiseEvent("input", event, EVENT_PAYLOAD_CREATORS.get("input")!)

    expect(raiseEvent).toHaveBeenCalledOnceWith(component, "input", jasmine.any(Function))

    const payload = readPayload(raiseEvent)

    expect(payload).toEqual(
      jasmine.objectContaining({
        native: event,
        type: "input",
        data: "n",
        inputType: "insertText",
        target,
        currentTarget: node,
      }),
    )
    expect(Object.keys(payload)).not.toContain("eventPhase")
  })

  it("then copies an event into a payload only once something hearing it asks for one", () => {
    const { component } = createElement()
    const createPayload = jasmine.createSpy("createPayload")

    component.raiseEvent("input", { type: "input" }, createPayload)

    expect(createPayload).not.toHaveBeenCalled()
  })

  describe("given an element it builds", () => {
    function buildElement(): { component: WebPlatformComponent<FakeNode>; node: FakeNode; jobs: SchedulerJob[] } {
      const jobs: SchedulerJob[] = []
      const scheduler = {
        ...immediate,
        scheduleCommit: (job: SchedulerJob) => void (jobs.includes(job) || jobs.push(job)),
      }
      const context = {
        scheduler,
        state: { emitEvent: () => {}, isInterested: () => false },
        components: { findStaticTemplate: () => undefined },
      } as unknown as IComponentContext
      const document = new FakeWebDocument()
      const root = WebPlatformComponent.adopt(
        context,
        document,
        new WebEventDispatcher(document, createImmediateScheduler()),
        document.root,
      )
      const component = new WebPlatformComponent<FakeNode>(context)
      const usage: IComponentUsage = {
        tag: "span",
        properties: [{ name: "data-kind", type: "literal", value: '"row"' }],
      }

      void component.build("App.0", { tag: "span", dimension: {} }, usage, root, undefined, root)

      return { component, node: component.roots[0], jobs }
    }

    it("then writes to its element at once while the element is in no document", () => {
      const { component, node, jobs } = buildElement()

      component.setProperty("title", "first")

      expect(node.attributes.get("data-kind")).toBe("row")
      expect(node.attributes.get("title")).toBe("first")
      expect(jobs).toEqual([])
    })

    it("then writes in the commit phase once placed, with one job for all its writes", () => {
      const { component, node, jobs } = buildElement()

      component.mount()
      jobs.length = 0

      component.setProperty("title", "first")
      component.setProperty("lang", "uk")

      expect(node.attributes.has("title")).toBeFalse()
      expect(jobs.length).toBe(1)

      void jobs[0]()

      expect(node.attributes.get("title")).toBe("first")
      expect(node.attributes.get("lang")).toBe("uk")
    })
  })

  describe("given children it lets go of", () => {
    function buildChildren(count: number): {
      children: WebPlatformComponent<FakeNode>[]
      document: FakeWebDocument
      jobs: SchedulerJob[]
      create: () => WebPlatformComponent<FakeNode>
    } {
      const jobs: SchedulerJob[] = []
      const context = {
        scheduler: { ...immediate, scheduleCommit: (job: SchedulerJob) => void jobs.push(job) },
        state: { emitEvent: () => {}, isInterested: () => false },
        components: { findStaticTemplate: () => undefined },
      } as unknown as IComponentContext
      const document = new FakeWebDocument()
      const root = WebPlatformComponent.adopt(
        context,
        document,
        new WebEventDispatcher(document, createImmediateScheduler()),
        document.root,
      )
      const create = (): WebPlatformComponent<FakeNode> => {
        const child = new WebPlatformComponent<FakeNode>(context)

        void child.build(`App.${jobs.length}`, { tag: "tr", dimension: {} }, { tag: "tr" }, root, undefined, root)
        child.mount()

        return child
      }
      const children = Array.from({ length: count }, create)

      jobs.splice(0).forEach((job) => void job())

      return { children, document, jobs, create }
    }

    it("then removes them all at once, in one job, when they are all it holds", () => {
      const { children, document, jobs } = buildChildren(3)

      children.forEach((child) => child.unmount())

      expect(jobs.length).toBe(1)

      void jobs[0]()

      expect(document.root.children).toEqual([])
      expect(document.clears).toBe(1)
    })

    it("then removes what left before a child placed after it, and what left after it after it", () => {
      const { children, document, jobs, create } = buildChildren(3)
      const [first, second, third] = children.map((child) => child.roots[0])

      children[0].unmount()

      const added = create()

      added.mount(children[1])
      children[1].unmount()
      jobs.splice(0).forEach((job) => void job())

      expect(document.root.children).toEqual([added.roots[0], third])
      expect(document.clears).toBe(0)
      expect(first.parent).toBeUndefined()
      expect(second.parent).toBeUndefined()
    })
  })

  describe("given static content with a named node", () => {
    const template: IStaticTemplate = {
      nodes: [{ tag: "a", name: "label", properties: [], text: "x", textHole: undefined, children: [] }],
      names: ["label"],
      text: undefined,
      textHole: undefined,
      holes: [],
    }

    function buildHost(): { host: WebPlatformComponent<FakeNode>; node: FakeNode; raiseStaticEvent: jasmine.Spy } {
      const raiseStaticEvent = jasmine.createSpy("raiseStaticEvent")
      const context = {
        scheduler: immediate,
        components: { findStaticTemplate: () => template, raiseStaticEvent, raiseEvent: () => {}, isHeard: () => true },
      } as unknown as IComponentContext
      const document = new FakeWebDocument()
      const events = new WebEventDispatcher(document, createImmediateScheduler())
      const root = WebPlatformComponent.adopt(context, document, events, document.root)
      const host = new WebPlatformComponent<FakeNode>(context)
      const scope = { fqName: "App.row" } as unknown as Component

      events.attach(document.root)
      void host.build("App.row.0", { tag: "td", dimension: {} }, { tag: "td" }, root, scope, root)
      host.mount()

      return { host, node: host.roots[0].children[0], raiseStaticEvent }
    }

    it("then raises the node's events as the node of its element", () => {
      const { host, node, raiseStaticEvent } = buildHost()

      node.dispatch("click", { type: "click" })

      expect(raiseStaticEvent).toHaveBeenCalledOnceWith(host, template.nodes[0], "click", jasmine.any(Function))
      expect(readPayload(raiseStaticEvent)).toEqual(jasmine.objectContaining({ type: "click", currentTarget: node }))
    })

    it("then raises none of them once the element is destroyed", () => {
      const { host, node, raiseStaticEvent } = buildHost()

      host.destroy()
      node.dispatch("click", { type: "click" })

      expect(raiseStaticEvent).not.toHaveBeenCalled()
    })
  })

  describe("given static content several elements render", () => {
    const template: IStaticTemplate = {
      nodes: [
        {
          tag: "td",
          name: undefined,
          properties: [
            { name: "class", value: "cell", hole: undefined },
            { name: "value", value: "v", hole: undefined },
          ],
          text: undefined,
          textHole: undefined,
          children: [{ tag: "a", name: "label", properties: [], text: "x", textHole: undefined, children: [] }],
        },
      ],
      names: ["label"],
      text: undefined,
      textHole: undefined,
      holes: [],
    }

    function buildHosts(
      count: number,
      usage: IComponentUsage = { tag: "tr" },
    ): {
      hosts: WebPlatformComponent<FakeNode>[]
      document: FakeWebDocument
      raiseStaticEvent: jasmine.Spy
    } {
      const raiseStaticEvent = jasmine.createSpy("raiseStaticEvent")
      const context = {
        scheduler: immediate,
        components: { findStaticTemplate: () => template, raiseStaticEvent, raiseEvent: () => {}, isHeard: () => true },
      } as unknown as IComponentContext
      const document = new FakeWebDocument()
      const events = new WebEventDispatcher(document, createImmediateScheduler())
      const root = WebPlatformComponent.adopt(context, document, events, document.root)
      const hosts: WebPlatformComponent<FakeNode>[] = []

      events.attach(document.root)

      for (let i = 0; i < count; i++) {
        const host = new WebPlatformComponent<FakeNode>(context)
        const scope = { fqName: `App.row${i}` } as unknown as Component

        void host.build(`App.row${i}.0`, { tag: "tr", dimension: {} }, usage, root, scope, root)
        host.mount()
        hosts.push(host)
      }

      return { hosts, document, raiseStaticEvent }
    }

    it("then each element is one clone holding its own clone of the nodes, with their attributes, properties and texts", () => {
      const { hosts, document } = buildHosts(3)
      const cells = hosts.map((host) => host.roots[0].children[0])

      expect(new Set(cells).size).toBe(3)
      expect(document.clones).toBe(9)
      expect(hosts.every((host) => host.roots[0].tag === "tr" && host.roots[0].children.length === 1)).toBeTrue()

      for (const cell of cells) {
        expect(cell.attributes.get("class")).toBe("cell")
        expect(cell.properties.get("value")).toBe("v")
        expect(cell.children[0].properties.get("textContent")).toBe("x")
      }
    })

    it("then each element's own literals come with its clone, a property set on each clone again", () => {
      const usage: IComponentUsage = {
        tag: "tr",
        properties: [
          { name: "title", type: "literal", value: JSON.stringify("row") },
          { name: "value", type: "literal", value: JSON.stringify("selected") },
        ],
      }
      const { hosts } = buildHosts(2, usage)

      for (const host of hosts) {
        expect(host.roots[0].attributes.get("title")).toBe("row")
        expect(host.roots[0].properties.get("value")).toBe("selected")
        expect(host.roots[0].children[0].attributes.get("class")).toBe("cell")
      }
    })

    it("then a named node of each clone raises its own element's events", () => {
      const { hosts, raiseStaticEvent } = buildHosts(2)
      const label = hosts[1].roots[0].children[0].children[0]

      label.dispatch("click", { type: "click" })

      expect(raiseStaticEvent).toHaveBeenCalledOnceWith(
        hosts[1],
        template.nodes[0].children[0],
        "click",
        jasmine.any(Function),
      )
      expect(readPayload(raiseStaticEvent)).toEqual(jasmine.objectContaining({ type: "click", currentTarget: label }))
    })
  })

  it("then refuses to build outside a web root, where it has no document to render into", () => {
    const component = new WebPlatformComponent({} as IComponentContext)

    expect(() =>
      component.build("App.el", { tag: "el", dimension: {} }, { tag: "el" }, undefined, undefined, undefined),
    ).toThrowMatching((error) => (error as HeleonixError).code === WebErrors.noWebParent.code)
  })
})
