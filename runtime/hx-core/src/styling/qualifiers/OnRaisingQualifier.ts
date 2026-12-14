import { EVENT_ATTRIBUTE, EVENT_PATH_PATTERN } from "@heleonix/hx-language"
import type { EventPath, IQualifierUsage } from "@heleonix/hx-language"
import { PulseQualifier } from "./PulseQualifier"
import type { IBindingScope } from "./IBindingScope"
import { HeleonixError } from "../../errors/HeleonixError"
import { Errors } from "../../errors/Errors"

const EVENT_PATH = new RegExp(`^${EVENT_PATH_PATTERN}$`)

/**
 * Applies its rules for a pulse each time an event is raised - until the animations and transitions they start have
 * ended - the way `<OnRaising>` handles it in a template: `@hx-on-raising(event: add:click) { animation: pop 200ms; }`.
 * `event` names the event as a binding in the styled component's template reads it: `saved` for the template's own,
 * `add:click` for a control's. Raises within one frame make one pulse; one during a pulse restarts its animations.
 */
export class OnRaisingQualifier extends PulseQualifier<{
  /** The event, as a binding in the template reads it: `saved`, `add:click`, `table:rowSaved`. */
  event: EventPath
}> {
  public static readonly hxName = "OnRaising"

  protected observe(usage: IQualifierUsage, scope: IBindingScope, pulse: () => void): () => void {
    const event = usage.args[EVENT_ATTRIBUTE] ?? ""

    if (!EVENT_PATH.test(event)) {
      throw new HeleonixError(Errors.invalidQualifierEvent, usage.name, event)
    }

    return scope.listen(event, pulse)
  }
}
