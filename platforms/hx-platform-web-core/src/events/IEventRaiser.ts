import type { EventPayloadCreator } from "./EventPayloadCreator"

// What raises the events of a node the dispatcher hears them on: the element
// component, or the named node of static content standing in for one.
export interface IEventRaiser {
  raiseEvent(eventName: string, event: unknown, createPayload: EventPayloadCreator): void

  // Whether raising the event could reach anything in the application.
  isHeard(eventName: string): boolean
}
