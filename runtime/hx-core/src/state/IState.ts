import type { FQPropertyName } from "@heleonix/hx-language"
import type { IKeyedEventEmitter } from "../common/IKeyedEventEmitter"
import type { StateChangedHandler } from "./StateChangedHandler"
import type { StateEmittedHandler } from "./StateEmittedHandler"

export interface IState {
  readonly changed: IKeyedEventEmitter<FQPropertyName, StateChangedHandler>

  // Fires once per emit of an event, after the write carrying its payload has
  // settled. Each emit is a new occurrence, so `changed` fires during that write
  // for the event and every field of it something reads, equal to the last or not.
  readonly emitted: IKeyedEventEmitter<FQPropertyName, StateEmittedHandler>

  getValue(fqPropertyName: FQPropertyName): unknown

  setValue(fqPropertyName: FQPropertyName, value: unknown): void

  emitEvent(fqEventName: FQPropertyName, payload: object): void

  // Whether anything reads the path or a path inside it: a binding, a `changed`
  // or `emitted` listener, a retained value. A platform raises only the events
  // something is interested in.
  isInterested(fqPropertyName: FQPropertyName): boolean

  // Whether anything is interested in a property of that name of any component:
  // when nothing is, no path of it needs to be asked about.
  isInterestedInAny(propertyName: string): boolean
}
