import { Handler } from "./Handler"
import type { HandledValue, StatePattern } from "@heleonix/hx-language"
import { HANDLED_PROPERTY_PATTERN, PROPERTY_ATTRIBUTE } from "@heleonix/hx-language"
import type { IHandledSource } from "./IHandledSource"
import { HeleonixError } from "../errors/HeleonixError"
import { Errors } from "../errors/Errors"
import type { MaybePromise } from "../common/MaybePromise"

const HANDLED_PROPERTY = new RegExp(`^${HANDLED_PROPERTY_PATTERN}$`)

/**
 * Handles changes of properties: each time a value changes - a change of anything inside it included - builds its
 * children one after another, statements such as `<Update>`, `<Raise>`, `<If>`, each acting as it is built, then
 * destroys them. `property` names the paths as a binding in the template reads a path: `count`, `user.name`,
 * `card:title`, and with tags and wildcards among the controls those of many - `form.*:value`, `**.input:value`, `**`
 * reaching any number of levels, none included. The children read the new value the way a binding names it; a named
 * handler also writes the value as `value` and where it comes from as `source`. The changes of each path made while
 * the children still run are handled once more when they are done, with the value current then. The initial value is
 * not a change. It renders nothing and adds no name level.
 * @example <OnUpdating property="draft"><Update property="isDirty" value={true} /></OnUpdating>
 * @example <OnUpdating name="edits" property="form.*:value"><Execute action="Track" field={edits:source} /></OnUpdating>
 */
export class OnUpdating extends Handler<{
  /** The handled paths, as a binding in the template reads a path: `count`, `card:title`, `**.input:value`. */
  property: StatePattern
  /** The value of the path whose change is being handled, written as its handling starts. */
  value?: HandledValue
  /** Where the changed path is, written as its handling starts. */
  source?: IHandledSource
}> {
  public static readonly hxName = "OnUpdating"

  protected listen(): MaybePromise<void> {
    const property = this.readProperty(PROPERTY_ATTRIBUTE)

    if (typeof property !== "string" || !HANDLED_PROPERTY.test(property)) {
      throw new HeleonixError(Errors.invalidPropertyPath, this.fqName, OnUpdating.hxName, String(property))
    }

    return this.listenToChanges(property)
  }

  protected stopListening(): void {
    this.stopListeningToPattern()
  }
}
