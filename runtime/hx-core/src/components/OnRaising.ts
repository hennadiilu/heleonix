import { Handler } from "./Handler"
import type { EventPattern, HandledValue } from "@heleonix/hx-language"
import { EVENT_ATTRIBUTE } from "@heleonix/hx-language"
import type { IHandledSource } from "./IHandledSource"
import { HeleonixError } from "../errors/HeleonixError"
import { Errors } from "../errors/Errors"
import type { MaybePromise } from "../common/MaybePromise"
import { isHandledEvent } from "./isHandledEvent"

/**
 * Handles events: each time one is raised, builds its children one after another - statements such as `<Raise>`,
 * `<If>`, each acting as it is built - then destroys them. `event` names the events as a binding in the template reads
 * an event: `saved` for the template's own, `add:click` for a control's, and with tags and wildcards among the
 * controls those of many - `form.Field:changed`, `form.*:submit`, `**.button:click`, `**` reaching any number of levels,
 * none included. The children read the latest payload of an event the way a binding names it, `{add:click.clientX}`;
 * a named handler also writes the payload of the event it handles as `payload` and where it comes from as `source`,
 * whose `state` is the state of the template the event comes from. An event raised again while they still run is
 * handled once they are done. Events are matched as they are raised, by the handlers of the raising control's own
 * template first, then of each template enclosing it; a handler given only a literal `event` is built only once an
 * event it handles comes. It renders nothing and adds no name level of its own.
 * @example <OnRaising event="add:click"><Raise event="added" x={add:click.clientX} /></OnRaising>
 * @example <OnRaising name="log" event="**.button:click"><Execute action="Log" source={log:source} /></OnRaising>
 */
export class OnRaising extends Handler<{
  /** The handled events, as a binding in the template reads an event: `saved`, `add:click`, `**.button:click`. */
  event: EventPattern
  /** The payload of the event being handled, written as its handling starts. */
  payload?: HandledValue
  /** Where the event being handled comes from, written as its handling starts. */
  source?: IHandledSource
}> {
  public static readonly hxName = "OnRaising"

  protected listen(): MaybePromise<void> {
    const event = this.readProperty(EVENT_ATTRIBUTE)

    if (!isHandledEvent(event)) {
      throw new HeleonixError(Errors.invalidHandledEvent, this.fqName, String(event))
    }

    return this.listenToEvents(event)
  }

  protected stopListening(): void {
    this.stopListeningToPattern()
  }
}
