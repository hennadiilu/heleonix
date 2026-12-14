import { EVENT_PAYLOAD_CREATORS } from "../../src/events/EVENT_PAYLOAD_CREATORS"

function collectFields(eventName: string): string[] {
  return Object.keys(EVENT_PAYLOAD_CREATORS.get(eventName)!({}, undefined))
}

describe("EVENT_PAYLOAD_CREATORS", () => {
  it("then copies each event by the fields of its interface, inherited ones included", () => {
    expect(collectFields("click")).toEqual(
      jasmine.arrayContaining(["type", "target", "timeStamp", "view", "clientX", "button", "altKey", "pointerId"]),
    )
    expect(collectFields("keydown")).toEqual(jasmine.arrayContaining(["key", "code", "repeat", "shiftKey"]))
    expect(collectFields("input")).toEqual(jasmine.arrayContaining(["data", "inputType"]))
    expect(collectFields("focus")).toEqual(jasmine.arrayContaining(["relatedTarget"]))
    expect(collectFields("submit")).toEqual(jasmine.arrayContaining(["submitter"]))
    expect(collectFields("change")).toEqual([
      "native",
      "bubbles",
      "cancelable",
      "composed",
      "currentTarget",
      "isTrusted",
      "target",
      "timeStamp",
      "type",
    ])
  })

  it("then keeps the event as native and the element raising it as its current target", () => {
    const event = { clientX: 4, currentTarget: "root" }
    const payload = EVENT_PAYLOAD_CREATORS.get("click")!(event, "button") as Record<string, unknown>

    expect(payload["native"]).toBe(event)
    expect(payload["currentTarget"]).toBe("button")
    expect(payload["clientX"]).toBe(4)
  })

  it("then leaves to native what forces a layout, describes only the dispatch, or is deprecated", () => {
    const fields = collectFields("click")

    for (const field of [
      "offsetX",
      "offsetY",
      "layerX",
      "layerY",
      "eventPhase",
      "defaultPrevented",
      "srcElement",
      "which",
    ]) {
      expect(fields).withContext(field).not.toContain(field)
    }
  })

  it("then leaves out the events of a window, which never reach an element", () => {
    for (const eventName of ["hashchange", "popstate", "storage", "beforeunload", "online"]) {
      expect(EVENT_PAYLOAD_CREATORS.has(eventName)).withContext(eventName).toBeFalse()
    }
  })
})
