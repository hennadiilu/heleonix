import type { WebPlatformComponent } from "../../src/components/WebPlatformComponent"
import { EVENT_PAYLOAD_CREATORS } from "../../src/events/EVENT_PAYLOAD_CREATORS"
import { WebEventDispatcher } from "../../src/events/WebEventDispatcher"
import { createImmediateScheduler, FakeNode, FakeWebDocument } from "../webDocumentFakes"

function createTree(): { document: FakeWebDocument; form: FakeNode; button: FakeNode; label: FakeNode } {
  const document = new FakeWebDocument()
  const form = new FakeNode("form")
  const button = new FakeNode("button")
  const label = new FakeNode("span")

  document.insertChild(document.root, form, undefined)
  document.insertChild(form, button, undefined)
  document.insertChild(button, label, undefined)

  return { document, form, button, label }
}

function createElement(name: string, raised: string[], heard?: ReadonlySet<string>): WebPlatformComponent<FakeNode> {
  return {
    raiseEvent: (eventName: string) => raised.push(`${name}:${eventName}`),
    isHeard: (eventName: string) => heard === undefined || heard.has(eventName),
  } as unknown as WebPlatformComponent<FakeNode>
}

function countListeners(node: FakeNode): number {
  return [...node.listeners.values()].reduce((count, listeners) => count + listeners.size, 0)
}

describe("WebEventDispatcher", () => {
  it("then hears every event an element can raise once, at the root it is attached to", () => {
    const { document, form } = createTree()

    new WebEventDispatcher(document, createImmediateScheduler()).attach(document.root)

    expect(document.root.listeners.size).toBe(EVENT_PAYLOAD_CREATORS.size)
    expect(countListeners(document.root)).toBe(EVENT_PAYLOAD_CREATORS.size)
    expect(countListeners(form)).toBe(0)
  })

  it("then has each element an event reaches on its way up raise it, from its target out", () => {
    const { document, form, button, label } = createTree()
    const dispatcher = new WebEventDispatcher(document, createImmediateScheduler())
    const raised: string[] = []
    const buttonElement = createElement("button", raised)
    const raiseEvent = spyOn(buttonElement, "raiseEvent").and.callThrough()
    const event = { clientX: 3 }

    dispatcher.attach(document.root)
    dispatcher.register(form, createElement("form", raised))
    dispatcher.register(button, buttonElement)
    label.dispatch("click", event)

    expect(raised).toEqual(["button:click", "form:click"])
    expect(raiseEvent).toHaveBeenCalledOnceWith("click", event, EVENT_PAYLOAD_CREATORS.get("click")!)
  })

  it("then has only its target raise an event that does not bubble", () => {
    const { document, form, button } = createTree()
    const dispatcher = new WebEventDispatcher(document, createImmediateScheduler())
    const raised: string[] = []

    dispatcher.attach(document.root)
    dispatcher.register(form, createElement("form", raised))
    dispatcher.register(button, createElement("button", raised))
    button.dispatch("focus", {}, false)

    expect(raised).toEqual(["button:focus"])
  })

  it("then answers a user's event that reaches an element within its task, and leaves the rest to frames", () => {
    const { document, button } = createTree()
    const scheduler = createImmediateScheduler()
    const answerEvent = spyOn(scheduler, "answerEvent")
    const dispatcher = new WebEventDispatcher(document, scheduler)

    dispatcher.attach(document.root)
    document.root.dispatch("click", {})
    expect(answerEvent).not.toHaveBeenCalled()

    dispatcher.register(button, createElement("button", []))
    button.dispatch("mousemove", {})
    button.dispatch("scroll", {})
    expect(answerEvent).not.toHaveBeenCalled()

    button.dispatch("click", {})
    button.dispatch("keydown", {})
    expect(answerEvent).toHaveBeenCalledTimes(2)
  })

  it("then raises nothing of an event nothing in the application could hear, and answers none", () => {
    const { document, form, button, label } = createTree()
    const scheduler = createImmediateScheduler()
    const answerEvent = spyOn(scheduler, "answerEvent")
    const dispatcher = new WebEventDispatcher(document, scheduler)
    const raised: string[] = []
    const heard = new Set(["click"])

    dispatcher.attach(document.root)
    dispatcher.register(form, createElement("form", raised, heard))
    dispatcher.register(button, createElement("button", raised, heard))
    label.dispatch("mousedown", {})
    label.dispatch("click", {})

    expect(raised).toEqual(["button:click", "form:click"])
    expect(answerEvent).toHaveBeenCalledTimes(1)
  })

  it("then no longer reaches an element unregistered", () => {
    const { document, button } = createTree()
    const dispatcher = new WebEventDispatcher(document, createImmediateScheduler())
    const raised: string[] = []

    dispatcher.attach(document.root)
    dispatcher.register(button, createElement("button", raised))
    dispatcher.unregister(button)
    button.dispatch("click", {})

    expect(raised).toEqual([])
  })

  it("then hears only at the latest root attached, and nothing once cleared", () => {
    const { document, form } = createTree()
    const dispatcher = new WebEventDispatcher(document, createImmediateScheduler())

    dispatcher.attach(document.root)
    dispatcher.attach(form)

    expect(countListeners(document.root)).toBe(0)
    expect(countListeners(form)).toBe(EVENT_PAYLOAD_CREATORS.size)

    dispatcher.clear()

    expect(countListeners(form)).toBe(0)
  })
})
