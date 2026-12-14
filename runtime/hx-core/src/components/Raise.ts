import { Statement } from "./Statement"
import type { EventName } from "@heleonix/hx-language"
import { EVENT_ATTRIBUTE, IDENTIFIER_PATTERN, isPayloadProperty } from "@heleonix/hx-language"
import { HeleonixError } from "../errors/HeleonixError"
import { Errors } from "../errors/Errors"

const EVENT_NAME = new RegExp(`^${IDENTIFIER_PATTERN}$`)

/**
 * Raises an event once, when it is built, on the component whose template it stands in: `event` names the event,
 * every other property is a field of its payload. That is how a template raises the events its `events:` header
 * declares: read inside it as `{event.field}`, captured where the component is used as `event.field={...}`. A name
 * only addresses the Raise itself, as for any control: `{name:field}` reads one of its properties, and an override of
 * the name silences or replaces it. It renders nothing, so inside an `<If>` it raises each time the condition starts
 * to hold.
 * @example <Raise name="saver" event="saved" id={rowId} source="toolbar" />
 */
export class Raise extends Statement<{
  /** A field of the payload, named by the property: `id={rowId}` raises `{ id: <rowId> }`. */
  [field: string]: unknown

  /** The name of the raised event: `{saved.id}` reads a field of the event `saved` in the template raising it. */
  event: EventName
}> {
  public static readonly hxName = "Raise"

  protected act(): void {
    const event = this.readProperty(EVENT_ATTRIBUTE)

    if (typeof event !== "string" || !EVENT_NAME.test(event)) {
      throw new HeleonixError(Errors.invalidEventName, this.fqName, String(event))
    }

    const payload: Record<string, unknown> = {}

    for (const property of this.usage.properties ?? []) {
      if (isPayloadProperty(property.name)) {
        payload[property.name] = this.readProperty(property.name)
      }
    }

    const template = this.scopedParent

    if (template) {
      this.context.components.raiseEvent(template, event, () => payload, template)
    } else {
      this.context.state.emitEvent(this.resolvePath(event), payload)
    }
  }
}
