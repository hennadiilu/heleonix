import type { IComponentUsage } from "@heleonix/hx-language"
import type { Handler } from "./Handler"

// What a handler of events handles, from the template it stands in: one built,
// or one its template plans until an event it handles comes.
export interface IEventHandling {
  readonly controls: readonly string[]

  readonly event: string

  // The most levels below its template it reaches, and the segment a control
  // must match to end its path - none when that is a wildcard or there are no
  // controls.
  readonly depth: number

  readonly end: string | undefined

  readonly usage: IComponentUsage

  readonly handler: Handler | undefined
}
