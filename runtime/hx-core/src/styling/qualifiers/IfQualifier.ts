import { isLiteralSource, parseBindingExpression } from "@heleonix/hx-language"
import type { BindingSource, IBindingExpression, IQualifierUsage } from "@heleonix/hx-language"
import { StyleQualifier } from "./StyleQualifier"
import type { IBindingScope } from "./IBindingScope"
import { createGateId } from "./createGateId"
import type { IDisposable } from "../../common/IDisposable"
import type { MaybePromise } from "../../common/MaybePromise"
import { thenMaybe } from "../../common/thenMaybe"
import { matchesOperand } from "../../common/matchesOperand"
import type { IStyleEffect } from "../../platform/IStyleEffect"
import type { StyleCondition } from "../StyleCondition"

const TRUTHY: IBindingExpression = { type: "literal", value: "true" }

export class IfQualifier extends StyleQualifier<{
  /**
   * The condition subject: a binding source - `{prop}`, `{ctrl.path:prop}`, `{@Dict.key}`, `{#Config.path}`,
   * `{$Theme.token}` - or literal text. Alone it applies while the subject is truthy.
   */
  value: BindingSource

  /** Applies while the subject equals this operand; a boolean operand tests truthiness (`{false}` negates). */
  is?: BindingSource

  /** Applies while the subject differs from this operand; a boolean operand tests truthiness. */
  isNot?: BindingSource
}> {
  public static readonly hxName = "If"

  public override build(usage: IQualifierUsage): StyleCondition {
    return { gate: createGateId(usage) }
  }

  public override async attach(
    usage: IQualifierUsage,
    scope: IBindingScope,
    effect: IStyleEffect,
  ): Promise<IDisposable> {
    const gate = createGateId(usage)
    const subject = this.parseSource(usage.args["value"] ?? "")
    const negated = usage.args["is"] === undefined && usage.args["isNot"] !== undefined
    const comparand = usage.args["is"] ?? usage.args["isNot"]
    const operand = comparand === undefined ? TRUTHY : this.parseSource(comparand)

    let disposed = false
    let latest = 0

    // Each run is numbered so a slow resolve that settles after a newer one
    // cannot overwrite the newer outcome, and nothing writes once disposed.
    const evaluate = (): MaybePromise<void> => {
      const run = ++latest

      return thenMaybe(this.holds(scope, subject, operand, negated), (holds) => {
        if (!disposed && run === latest) {
          effect.setGate(gate, holds)
        }
      })
    }

    const unsubscribes = await Promise.all(
      [subject, operand].map((source) => Promise.resolve(scope.subscribe(source, () => void evaluate()))),
    )

    await evaluate()

    return {
      dispose: () => {
        disposed = true

        unsubscribes.forEach((unsubscribe) => unsubscribe())
      },
    }
  }

  // Braces mark a binding source - a property, `{'member'}`, `{@Dict.key}`,
  // `{#Config.path}` or `{$Theme.token}`. Bare argument text is a literal: a
  // number or boolean as typed, anything else the raw text itself (`12px`).
  private parseSource(raw: string): IBindingExpression {
    if (raw.length >= 2 && raw.charAt(0) === "{" && raw.charAt(raw.length - 1) === "}") {
      return parseBindingExpression(raw.slice(1, -1))
    }

    return { type: "literal", value: isLiteralSource(raw) ? raw : JSON.stringify(raw) }
  }

  private holds(
    scope: IBindingScope,
    subject: IBindingExpression,
    operand: IBindingExpression,
    negated: boolean,
  ): MaybePromise<boolean> {
    return thenMaybe(scope.resolve(subject), (actual) =>
      thenMaybe(scope.resolve(operand), (expected) => matchesOperand(actual, expected) !== negated),
    )
  }
}
