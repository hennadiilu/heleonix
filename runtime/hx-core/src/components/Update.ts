import { Statement } from "./Statement"
import type { StateTarget } from "@heleonix/hx-language"
import { PROPERTY_ATTRIBUTE, PROPERTY_PATH_PATTERN } from "@heleonix/hx-language"
import { HeleonixError } from "../errors/HeleonixError"
import { Errors } from "../errors/Errors"

const VALUE_PROPERTY = "value"

const PROPERTY_PATH = new RegExp(`^${PROPERTY_PATH_PATTERN}$`)

/**
 * Writes `value` into `property` once, when it is built: inside a handler on each handled event or change, inside an
 * `<If>` each time the condition starts to hold, directly in a template once. `property` names the path as a binding
 * in the template reads it, and the write flows through two-way bindings like any other, so writing `card:title`
 * reaches whatever the card's usage bound `title` to. A value that resolves to `undefined` clears the path. It renders
 * nothing.
 * @example <Update property="count" value={count | Increment} />
 */
export class Update extends Statement<{
  /** The written path, as a binding in the template reads it: `count`, `user.name`, `card:title`. */
  property: StateTarget

  /** The written value: any binding source - `{draft}`, `{@Labels.saved}`, `{count | Increment}`, `""`. */
  value: unknown
}> {
  public static readonly hxName = "Update"

  protected act(): void {
    const property = this.readProperty(PROPERTY_ATTRIBUTE)

    if (typeof property !== "string" || !PROPERTY_PATH.test(property)) {
      throw new HeleonixError(Errors.invalidPropertyPath, this.fqName, Update.hxName, String(property))
    }

    this.context.state.setValue(this.resolvePath(property), this.readProperty(VALUE_PROPERTY))
  }
}
