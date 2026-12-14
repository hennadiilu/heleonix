import { PROPERTY_ATTRIBUTE, PROPERTY_PATH_PATTERN } from "@heleonix/hx-language"
import type { IQualifierUsage, StatePath } from "@heleonix/hx-language"
import { PulseQualifier } from "./PulseQualifier"
import type { IBindingScope } from "./IBindingScope"
import type { MaybePromise } from "../../common/MaybePromise"
import { HeleonixError } from "../../errors/HeleonixError"
import { Errors } from "../../errors/Errors"

const PROPERTY_PATH = new RegExp(`^${PROPERTY_PATH_PATTERN}$`)

/**
 * Applies its rules for a pulse each time a property changes - a change of anything inside it included - until the
 * animations and transitions they start have ended, the way `<OnUpdating>` handles it in a template:
 * `@hx-on-updating(property: count) { animation: bump 200ms; }`. `property` names the path as a binding in the styled
 * component's template reads it: `count`, `user.name`, `card:title`. The initial value is not a change. Changes within
 * one frame make one pulse; one during a pulse restarts its animations.
 */
export class OnUpdatingQualifier extends PulseQualifier<{
  /** The property, as a binding in the template reads it: `count`, `user.name`, `card:title`. */
  property: StatePath
}> {
  public static readonly hxName = "OnUpdating"

  protected observe(usage: IQualifierUsage, scope: IBindingScope, pulse: () => void): MaybePromise<() => void> {
    const property = usage.args[PROPERTY_ATTRIBUTE] ?? ""

    if (!PROPERTY_PATH.test(property)) {
      throw new HeleonixError(Errors.invalidQualifierProperty, usage.name, property)
    }

    return scope.subscribe({ type: "state", value: property }, pulse)
  }
}
