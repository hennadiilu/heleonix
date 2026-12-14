import type { IQualifierUsage } from "@heleonix/hx-language"
import { StyleQualifier } from "./StyleQualifier"
import type { IBindingScope } from "./IBindingScope"
import { createGateId } from "./createGateId"
import type { IStyleEffect } from "../../platform/IStyleEffect"
import type { StyleCondition } from "../StyleCondition"
import type { IDisposable } from "../../common/IDisposable"
import type { MaybePromise } from "../../common/MaybePromise"
import { thenMaybe } from "../../common/thenMaybe"

/**
 * A qualifier whose rules apply for a pulse each time something happens - an event, a change - and drop again once the
 * animations and transitions they start have ended, so the component settles back to the styling its state gives it:
 * `@hx-on-raising`, `@hx-on-updating`. Occurrences within one frame make one pulse; one arriving while a pulse still
 * plays restarts its animations; rules starting no animation show for a single frame. A lasting change belongs in
 * state - handle the event in the template and style the state with `@hx-if`.
 * @example
 * export class OnTickQualifier extends PulseQualifier<{ interval: number }> {
 *   public static readonly hxName = "OnTick"
 *
 *   protected observe(usage: IQualifierUsage, scope: IBindingScope, pulse: () => void): () => void {
 *     const timer = setInterval(pulse, Number(usage.args["interval"]))
 *
 *     return () => clearInterval(timer)
 *   }
 * }
 */
export abstract class PulseQualifier<TArgs = object> extends StyleQualifier<TArgs> {
  public override build(usage: IQualifierUsage): StyleCondition {
    return { gate: createGateId(usage) }
  }

  // A pulse playing as the style is re-applied - a template restyling as its
  // children change - plays on to its end: disposing only stops observing.
  public override attach(
    usage: IQualifierUsage,
    scope: IBindingScope,
    effect: IStyleEffect,
  ): MaybePromise<IDisposable> {
    const gate = createGateId(usage)

    return thenMaybe(
      this.observe(usage, scope, () => effect.pulseGate(gate)),
      (stop): IDisposable => ({ dispose: stop }),
    )
  }

  /** Starts observing what the rules pulse on, calling `pulse` for each occurrence; returns how to stop. */
  protected abstract observe(usage: IQualifierUsage, scope: IBindingScope, pulse: () => void): MaybePromise<() => void>
}
